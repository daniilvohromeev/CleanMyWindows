import assert from "node:assert/strict";
import { collectUsage, isUnused, publisherName } from "../src/appUsage.ts";
const item = {
  id: "stable",
  name: "Editor",
  version: "1",
  publisher: "One, Inc.",
};
const day = 86400000,
  start = 1_780_000_000_000;
const apply = (previous, i, active = false, a = item) =>
  collectUsage(previous, [a], new Set(active ? [a.id] : []), start + i * day);
let data = apply({}, 0, true);
assert.equal(data.stable.days, 1);
assert.ok(!isUnused(data.stable, start));
const stale = apply(data, 91, false);
assert.ok(!isUnused(stale.stable, start + 91 * day));
for (let i = 1; i <= 90; i++) data = apply(data, i);
assert.ok(isUnused(data.stable, start + 90 * day));
for (const [key, value] of [
  ["version", "2"],
  ["publisher", "Other"],
  ["name", "Editor+"],
  ["id", "replacement"],
]) {
  const a = { ...item, [key]: value };
  const next = apply(data, 91, false, a);
  assert.ok(!isUnused(next[a.id], start + 91 * day));
}
const active = apply(data, 91, true);
assert.ok(!isUnused(active.stable, start + 91 * day));
assert.equal(active.stable.days, 2);
assert.ok(!isUnused({ ...data.stable, last: 0 }, start + 90 * day));
assert.ok(
  !isUnused({ ...data.stable, coveredSince: undefined }, start + 90 * day),
);
assert.equal(publisherName("  Studio,   Inc.  "), publisherName("Studio Inc"));
assert.notEqual(publisherName("Studio LLC"), publisherName("Studio Ltd"));
console.log(
  "PASS observed use, missing days, unknown launches, updates and independent publishers",
);
