import type { Source } from "./Storage";
import type { Options, Sample } from "./monitoring";
import type { Hardware } from "./Monitor";
export type Signal = {
  key: string;
  kind:
    | "space"
    | "memory"
    | "disk"
    | "capacity"
    | "power"
    | "recycle"
    | "cpu"
    | "temperature";
  target: string;
  value: number;
  name?: string;
  when: number;
};
export type Assessment = {
  state: "unknown" | "attention" | "ok";
  primary?: Signal;
  signals: Signal[];
  incomplete: boolean;
  coreTime?: number;
};
type State = {
  sample?: Sample;
  volumes?: Source[];
  hardware?: Hardware;
  recycle?: number | null;
  analyzed?: number;
  options: Options;
  now: number;
  issue?: string;
  values: Sample[];
};
const fresh = (t: number | undefined, window: number, now: number) =>
  t != null && now >= t && now - t <= window;
export function assess({
  sample,
  volumes,
  options: p,
  hardware,
  recycle,
  analyzed,
  now,
  issue,
  values,
}: State): Assessment {
  const signals: Signal[] = [];
  const current = fresh(sample?.timestamp, 30000, now) && !issue;
  const complete = !!(
    current &&
    sample?.total &&
    sample.available != null &&
    sample.available <= sample.total &&
    volumes?.some((d) => d.system && d.total > 0 && d.free <= d.total)
  );
  if (hardware && fresh(hardware.checked, 1800000, now)) {
    hardware.disks
      .filter((d) => /^(warning|unhealthy)$/i.test(d.health))
      .forEach((d) =>
        signals.push({
          kind: "disk",
          key: "disk/" + (d.key || d.name),
          target: "health",
          name: d.name,
          value: d.health.toLowerCase() === "unhealthy" ? 2 : 1,
          when: hardware.checked!,
        }),
      );
    for (const drive of hardware.disks) {
      if (
        drive.key &&
        drive.temp != null &&
        p.thresholds[drive.key] &&
        drive.temp >= p.thresholds[drive.key]
      ) {
        signals.push({
          kind: "temperature",
          key: "sensor/" + drive.key,
          target: "health",
          name: drive.name,
          value: drive.temp,
          when: hardware.checked!,
        });
      }
    }
    hardware.temperatures.forEach((s) => {
      if (s.key && p.thresholds[s.key] && s.value >= p.thresholds[s.key])
        signals.push({
          kind: "temperature",
          key: "sensor/" + s.key,
          target: "health",
          name: s.name,
          value: s.value,
          when: hardware.checked!,
        });
    });
    hardware.batteries?.forEach((b) => {
      if (b.health != null && b.health < 80)
        signals.push({
          kind: "capacity",
          key: "capacity/" + (b.key || b.name),
          target: "health",
          name: b.name,
          value: b.health,
          when: hardware.checked!,
        });
    });
  }
  if (current && sample) {
    for (const d of volumes ?? []) {
      if (
        !d.folder &&
        d.total > 0 &&
        d.free >= 0 &&
        d.free < d.total &&
        d.free < p.freeGb * 1024 ** 3
      )
        signals.push({
          kind: "space",
          key: "space/" + d.id,
          target: "volume/" + d.id,
          name: d.drive.slice(0, 2),
          value: d.free,
          when: sample.timestamp,
        });
    }
    const b = sample.battery;
    if (b?.ac === false && !b.charging && b.percent != null && b.percent <= 15)
      signals.push({
        kind: "power",
        key: "power",
        target: "power",
        value: b.percent,
        when: sample.timestamp,
      });
    if (sample.total && sample.available != null) {
      const used = (1 - sample.available / sample.total) * 100;
      if (used >= p.memoryPercent || sample.pressure === "high")
        signals.push({
          kind: "memory",
          key: "memory",
          target: "tasks",
          value: Math.round(used),
          when: sample.timestamp,
        });
    }
    const window = values.slice(-3);
    if (
      window.length === 3 &&
      window.every((v) => fresh(v.timestamp, 30000, now) && (v.cpu ?? 0) >= 90)
    )
      signals.push({
        kind: "cpu",
        key: "cpu",
        target: "tasks",
        value: Math.round(sample.cpu ?? 0),
        when: sample.timestamp,
      });
  }
  if (
    analyzed &&
    fresh(analyzed, 86400000, now) &&
    recycle != null &&
    recycle >= p.binGb * 1024 ** 3
  )
    signals.push({
      kind: "recycle",
      key: "recycle",
      target: "bins",
      value: recycle,
      when: analyzed,
    });
  return {
    state: signals.length ? "attention" : complete ? "ok" : "unknown",
    primary: signals[0],
    signals,
    incomplete: !complete,
    coreTime: current ? sample?.timestamp : undefined,
  };
}
