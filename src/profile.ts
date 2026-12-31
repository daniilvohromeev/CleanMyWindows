// The storage keys from 0.7.x and 0.11.0 remain valid. Missing fields are
// added once. A more recent profile is never downgraded by this migration.
const schema = "cmw.profile.format";
export const currentFormat = 2;
const records = [
  "history",
  "cmw.ledger.v1",
  "cmw.notices.v1",
  "cmw.access.v1",
  "cmw.upgradeSeen",
  "cmw.upgradeLast",
  "cmw.appUse",
  "cmw.weekly.defer",
  "cmw.assistant.hidden",
];
const preferences = [
  "language",
  "theme",
  "cmw.palette",
  "cmw.palette.light",
  "cmw.palette.dark",
  "days",
  "quick",
  "motion",
  "favorites",
  "winget",
  "winget-quick",
  "winget-full",
  "blockedSources",
  "updates.mode",
  "updates.channel",
  "updates.interval",
  "updates.tray",
  "cmw.local-advice",
  "cmw.upgradeAlerts",
  "cmw.useOptIn",
  "cmw.models.ignored",
  "cmw.retention",
  "monitoring-v1",
  "cmw.ready",
  "cmw.sound",
  "cmw.demoRules",
  schema,
];
export function migrate(store: Storage) {
  const version = Number(store.getItem(schema));
  if (!Number.isInteger(version) || version >= currentFormat) return;
  // Do not show first-run UI over an existing user's working profile.
  if (
    !store.getItem("cmw.ready") &&
    [
      "language",
      "theme",
      "updates.mode",
      "updates.channel",
      "favorites",
      "days",
      "quick",
      "monitoring-v1",
      "history",
    ].some((k) => store.getItem(k) != null)
  )
    store.setItem("cmw.ready", "1");
  const shared = store.getItem("winget");
  if (shared === "true" || shared === "false")
    for (const key of ["winget-quick", "winget-full"])
      if (store.getItem(key) == null) store.setItem(key, shared);
  store.setItem(schema, String(currentFormat));
}
export function clearSettings(store: Storage, all: boolean) {
  for (const key of all ? [...records, ...preferences] : records)
    store.removeItem(key);
}
