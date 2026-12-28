import assert from "node:assert/strict";
import { assess } from "../src/assessment.ts";
const now = 8640000000;
const options = { binGb: 2, freeGb: 3, memoryPercent: 90, thresholds: {} };
const source = {
  system: true,
  folder: false,
  id: "system",
  drive: "C:",
  total: 100 * 1024 ** 3,
  free: 40 * 1024 ** 3,
};
const sample = { timestamp: now, total: 12, available: 4, cpu: 95 };
const base = { now, options, values: [sample], sample, volumes: [source] };
assert.equal(assess(base).state, "ok");
for (const update of [
  { issue: "failed" },
  { sample: { ...sample, timestamp: now - 60000 } },
  { volumes: [] },
  { sample: { ...sample, available: null } },
]) {
  assert.equal(assess({ ...base, ...update }).state, "unknown");
}
assert.equal(
  assess({ ...base, values: [sample, sample, sample] }).primary.kind,
  "cpu",
);
const low = { ...source, system: false, free: 7, id: "selected", drive: "D:" };
const primary = assess({ ...base, volumes: [source, low] }).primary;
assert.deepEqual([primary.kind, primary.target], ["space", "volume/selected"]);
const issue = assess({
  ...base,
  analyzed: now,
  recycle: 5 * 1024 ** 3,
  hardware: {
    checked: now,
    batteries: [{ health: 75, name: "B" }],
    disks: [],
    temperatures: [],
  },
});
assert.deepEqual(
  issue.signals.map((r) => r.kind),
  ["capacity", "recycle"],
);
assert.equal(
  assess({ ...base, analyzed: now - 86400001, recycle: 5 * 1024 ** 3 }).state,
  "ok",
);
console.log(
  "PASS missing readings, freshness, volume targets, battery and recycle signals",
);
const thermal = {
  ...base,
  options: { ...options, thresholds: { disk: 55 } },
  hardware: {
    checked: now,
    disks: [{ key: "disk", name: "NVMe", temp: 56, health: "Healthy" }],
    temperatures: [],
  },
};
assert.equal(assess(thermal).primary.kind, "temperature");
thermal.hardware.disks[0].health = "Unhealthy";
assert.equal(assess(thermal).primary.kind, "disk");
thermal.hardware.disks[0].temp = null;
assert.equal(assess(thermal).signals.length, 1);
console.log("PASS independent thermal thresholds and storage health priority");
