import assert from "node:assert/strict";
import {
  initial,
  include,
  month,
  monthKey,
  prune,
  dayKey,
} from "../src/ledger.ts";
const jan = new Date(2026, 0, 31, 23, 59, 59).getTime(),
  feb = jan + 1000;
assert.equal(monthKey(jan), "2026-01");
assert.equal(monthKey(feb), "2026-02");
assert.equal(monthKey(feb, -1), "2026-01");
assert.equal(dayKey(feb), "2026-02-01");
let d = initial(jan - 2000);
for (let i = 0; i < 101; i++)
  d = include(d, {
    t: jan,
    code: "cleanup",
    title: i % 2 ? "Cleanup" : "Очистка",
    detail: "private filename",
    bytes: 100,
    files: 1,
    elapsed: 100,
  });
assert.equal(month(d, "2026-01", feb).total.bytes, 10100);
assert.equal(month(d, "2026-01", feb).total.duration, 10100);
assert.equal(month(d, "2026-01", feb).total.count, 101);
assert.equal(month(d, "2026-01", feb).partial, true);
assert.equal(month(d, "2025-12", feb).known, false);
d = include(d, {
  t: feb,
  code: "personal",
  bytes: 25,
  files: 1,
  volumes: [
    { drive: "C:", before: 100, after: 103 },
    { drive: "E:", before: 22, after: 20 },
  ],
});
const open = {
  t: feb,
  source: { action: "local", id: "private id", provider: "OneDrive" },
  code: "release",
  requested: 2500,
  rows: [{ status: "pending" }],
};
d = include(d, open);
assert.equal(month(d, "2026-02", feb).total.pending, 1);
d = include(d, open, -1);
d = include(d, { ...open, rows: [{ status: "ok" }], confirmed: 2500 });
const values = month(d, "2026-02", feb).total;
assert.deepEqual(
  [
    values.bytes,
    values.files,
    values.driveChange,
    values.measured,
    values.pending,
    values.removedOnline,
    values.confirmed,
  ],
  [25, 1, 1, 1, 0, 0, 2500],
);
d = include(d, {
  ...open,
  code: "remote",
  source: { ...open.source, action: "remote" },
  rows: [{ status: "ok" }],
  bytes: 99999,
});
d = include(d, { t: feb, code: "update", rows: [{ status: "unconfirmed" }] });
const totals = month(d, "2026-02", feb);
assert.equal(totals.total.removedOnline, 1);
assert.equal(totals.total.bytes, 25);
assert.equal(totals.groups.update.failed, 1);
assert.ok(!JSON.stringify(d).includes("private"));
assert.equal(month(prune(d, 7, feb + 8 * 86400000), "2026-02").total.count, 0);
console.log(
  "PASS independent monthly totals, calendar boundaries, drive deltas and cloud confirmations",
);
