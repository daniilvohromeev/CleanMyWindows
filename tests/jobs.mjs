import assert from "node:assert/strict";
import { commandResult, commandSection, createJobs } from "../src/jobs.ts";

const jobs = createJobs();
const mark = (k) => jobs.snapshot()[k];
let ticks = 0;
const stop = jobs.subscribe(() => ticks++);
const old = jobs.begin(["clean", "privacy", "clean"]);
const initial = jobs.snapshot();
old.progress(1, 4, "privacy");
assert.deepEqual(mark("privacy"), { phase: "working", fraction: 0.25 });
assert.equal(mark("clean").fraction, undefined);
assert.equal(initial.privacy.fraction, undefined);
const steady = ticks;
for (const n of [0, 1, -1, NaN, Infinity]) old.progress(n, 4, "privacy");
old.progress(1, 0);
old.progress(1, Infinity);
assert.equal(ticks, steady);
const newer = jobs.begin(["privacy"]);
old.progress(16, 4);
assert.equal(mark("privacy").fraction, undefined);
assert.equal(mark("clean").fraction, 1);
old.finish((k) => (k === "clean" ? "done" : "ready"));
old.finish("clear");
assert.equal(mark("clean").phase, "done");
assert.equal(mark("privacy").phase, "working");
jobs.clearReviews();
newer.finish("ready");
jobs.set(["space", "cloud"], "ready");
const stale = jobs.receipt("cloud");
jobs.begin(["cloud"]).finish("ready");
stale("done");
assert.equal(mark("cloud").phase, "ready");
jobs.receipt("cloud")("done");
assert.equal(mark("cloud").phase, "done");
jobs.clearReviews();
assert.equal(mark("privacy"), undefined);
assert.equal(mark("space").phase, "ready");
assert.equal(mark("clean").phase, "done");
stop();
const before = ticks;
jobs.begin(["files"]).finish("clear");
assert.equal(ticks, before);
assert.equal(mark("files"), undefined);
for (const [cmd, value, expected] of [
  ["analyze_disk", {}, "ready"],
  ["uninstall", { pending: true }, "ready"],
  ["uninstall", { restart: true }, "ready"],
  ["uninstall", { lines: [{ status: "busy", selected: true }] }, "ready"],
  ["uninstall", { lines: [{ status: "new", selected: false }] }, "ready"],
  [
    "uninstall",
    {
      lines: [
        { status: "native", selected: true },
        { status: "cleaned", selected: true },
      ],
    },
    "done",
  ],
  ["find_remnants", { files: [{}] }, "ready"],
  ["find_remnants", { files: [] }, "done"],
  ["background_change", { a: "ok", b: "refused" }, "ready"],
  ["background_change", { a: "ok" }, "done"],
  ["update_apply", "pending", "ready"],
  ["upgrade_package", "updated", "done"],
  ["clean_assets", { failed: 1 }, "ready"],
  ["disk_delete", { failed: 0 }, "done"],
  ["disk_delete", { files: 1, folders: 0, error: "busy" }, "ready"],
  ["empty_bin", { count: 1 }, "ready"],
  ["mail_apply", [{ error: "busy" }], "ready"],
  ["mail_apply", [{ error: null }], "done"],
])
  assert.equal(commandResult(cmd, value), expected, cmd);
for (const cmd of [
  "monitor_sample",
  "system_info",
  "uninstall",
  "stored",
  "constructor",
  "__proto__",
])
  assert.equal(commandSection(cmd, {}), undefined, cmd);
assert.equal(commandSection("apply", { action: "photo_delete" }), "files");
assert.equal(commandSection("analyze_disk", {}), "space");
assert.equal(commandSection("startup_change", {}), "speed");
console.log(
  "PASS isolated section progress, stale jobs, receipts, failed and pending work",
);
