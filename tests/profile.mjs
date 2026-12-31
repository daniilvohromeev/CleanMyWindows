import { migrate, currentFormat, clearSettings } from "../src/profile.ts";
import assert from "node:assert/strict";
for (const version of ["0.7.3", "0.11.0"]) {
  const state = new Map(
    Object.entries({
      language: "en",
      theme: "dark",
      "updates.channel": "preview",
      "updates.mode": "manual",
      motion: "false",
      days: "14",
      history: JSON.stringify([
        {
          title: "Умная проверка",
          files: 2,
          bytes: 1024,
          t: Date.now(),
          detail: "Sample",
        },
      ]),
      other: "preserve",
      ...(version === "0.11.0"
        ? {
            winget: "true",
            quick: "true",
            "winget-quick": "false",
            "monitoring-v1": JSON.stringify({ enabled: true, minimize: true }),
          }
        : {}),
    }),
  );
  const storage = {
    getItem: (k) => state.get(k) ?? null,
    setItem: (k, v) => state.set(k, v),
    removeItem: (k) => state.delete(k),
  };
  migrate(storage);
  const saved = Object.fromEntries(state);
  migrate(storage);
  assert.deepEqual(Object.fromEntries(state), saved);
  assert.equal(saved["cmw.profile.format"], String(currentFormat));
  assert.equal(saved.language, "en");
  assert.equal(saved.theme, "dark");
  assert.equal(saved["updates.channel"], "preview");
  if (version === "0.11.0") {
    assert.equal(state.get("winget-quick"), "false");
    assert.equal(state.get("winget-full"), "true");
    assert.ok(JSON.parse(state.get("monitoring-v1")).minimize);
  }
  storage.setItem("cmw.palette", "sunset");
  storage.setItem("cmw.palette.light", "nordic");
  storage.setItem("cmw.palette.dark", "aurora");
  clearSettings(storage, false);
  assert.equal(state.get("cmw.palette"), "sunset");
  assert.equal(state.get("cmw.palette.light"), "nordic");
  assert.equal(state.get("cmw.palette.dark"), "aurora");
  assert.ok(!state.has("history"));
  assert.equal(state.get("updates.mode"), "manual");
  clearSettings(storage, true);
  assert.deepEqual(Object.fromEntries(state), { other: "preserve" });
  console.log("PASS profile", version, "repeat migration and scoped reset");
}
