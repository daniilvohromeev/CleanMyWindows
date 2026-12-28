export type Observation = {
  first: number;
  last: number;
  days: number;
  sample: number;
  coveredSince?: number;
  version: string;
  name: string;
  publisher: string;
  absent?: number;
};
export type Usage = Record<string, Observation>;

const day = 86400000;
export function isUnused(e?: Observation, now = Date.now()) {
  return (
    !!e &&
    !e.absent &&
    e.last > 0 &&
    e.first > 0 &&
    e.first <= e.last &&
    e.sample <= now &&
    now - e.sample < day &&
    !!e.coveredSince &&
    e.coveredSince >= e.first &&
    now - Math.max(e.last, e.coveredSince) >= 90 * day
  );
}
export function collectUsage(
  previous: Usage,
  apps: readonly {
    id: string;
    name: string;
    publisher: string;
    version: string;
  }[],
  running: ReadonlySet<string>,
  now: number,
): Usage {
  const state: Usage = {};
  for (const app of apps) {
    const prior = previous[app.id];
    const same =
      prior &&
      !prior.absent &&
      prior.version === app.version &&
      prior.publisher === app.publisher &&
      prior.name === app.name &&
      prior.sample <= now;
    const live = running.has(app.id);
    const last = same ? prior.last : 0;
    state[app.id] = {
      first: same ? prior.first : now,
      last: live ? now : last,
      sample: now,
      // Long gaps and pre-upgrade records cannot prove continuous observation.
      coveredSince:
        same && now - prior.sample <= day
          ? (prior.coveredSince ?? prior.sample)
          : now,
      days:
        (same ? prior.days : 0) +
        Number(live && Math.floor(last / day) !== Math.floor(now / day)),
      version: app.version,
      name: app.name,
      publisher: app.publisher,
    };
  }
  for (const [id, p] of Object.entries(previous)) {
    if (
      state[id] ||
      apps.some((a) => a.name === p.name && a.publisher === p.publisher)
    )
      continue;
    if (!p.absent || now - p.absent < 30 * day)
      state[id] = { ...p, absent: p.absent ?? now };
  }
  return state;
}
// Presentation only. Never use a formatted vendor name as proof of ownership.
export function publisherName(raw: string) {
  return raw
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/,? (Inc|Ltd|Corp|LLC|GmbH)\.?$/i, " $1");
}
