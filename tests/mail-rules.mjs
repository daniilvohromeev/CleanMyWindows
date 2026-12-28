import assert from "node:assert/strict";
import {
  attachmentBucket,
  senders,
  reasons,
  monthCutoff,
  matches,
  reviewable,
  adjustable,
} from "../src/mailRules.ts";
const now = new Date(2026, 7, 31, 12).getTime();
const m = {
  subject: "Subject",
  key: "one",
  sender: "Studio",
  address: "list@example.test",
  labels: ["INBOX", "CATEGORY_PROMOTIONS", "UNREAD"],
  automated: true,
  date: monthCutoff(now, 6) - 1,
  verified: true,
};
const other = {
  ...m,
  key: "two",
  address: "other@example.test",
  date: m.date + 1,
};
const tags = reasons([m, other], now);
assert.equal(new Date(monthCutoff(now, 6)).getDate(), 28);
assert.deepEqual(tags.get(m.key), ["promo", "auto", "unread"]);
assert.deepEqual(tags.get(other.key), ["auto", "unread"]);
assert.equal(senders([m, other]).size, 2);
assert.equal(attachmentBucket(m), "unknown");
assert.equal(attachmentBucket({ ...m, attachment: 0 }), "none");
assert.equal(attachmentBucket({ ...m, attachment: 1024 ** 2 }), "medium");
assert.equal(attachmentBucket({ ...m, attachment: 10 * 1024 ** 2 }), "large");
const f = {
  year: "2025",
  attachment: "all",
  tab: "suggestions",
  group: "all",
  query: "",
};
assert.ok(
  matches(
    { ...m, date: new Date(2025, 11, 31, 23, 59, 59).getTime() },
    f,
    tags,
    now,
  ),
);
assert.ok(
  !matches({ ...m, date: new Date(2026, 0, 1).getTime() }, f, tags, now),
);
const keys = new Set(["one", "two"]);
assert.deepEqual(reviewable([m, m], keys, new Set(), "trash"), [m]);
assert.deepEqual(reviewable([m, other], keys, new Set([m.address]), "trash"), [
  other,
]);
for (const flag of ["DRAFT", "STARRED", "IMPORTANT", "SENT", "TRASH"]) {
  assert.equal(adjustable({ ...m, labels: ["INBOX", flag] }, "archive"), false);
  assert.equal(adjustable({ ...m, labels: ["INBOX", flag] }, "trash"), false);
}
assert.equal(adjustable({ ...m, labels: ["SPAM"] }, "trash"), false);
assert.equal(adjustable({ ...m, labels: ["SPAM", "INBOX"] }, "spam"), false);
assert.equal(adjustable({ ...m, labels: ["SPAM"] }, "spam"), true);
assert.equal(adjustable({ ...m, labels: [] }, "archive"), false);
console.log(
  "PASS overlapping reasons, month/year boundaries, sender identity, attachment sizes and scoped selection",
);
const binItem = { ...m, labels: ["TRASH", "SPAM"] };
for (const tab of [
  "letters",
  "spam",
  "drafts",
  "subscriptions",
  "senders",
  "suggestions",
  "trash",
]) {
  const match = matches(
    binItem,
    { tab, query: "", year: "all", attachment: "all", group: "all" },
    tags,
    now,
  );
  assert.equal(match, tab === "trash");
}
for (const act of ["spam", "trash", "archive"])
  assert.equal(adjustable(binItem, act), false);
console.log("PASS provider trash is isolated and read-only");
