import { Channel } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { call, preview } from "./api";
import { duration, locale, tr } from "./i18n";

export type DiskSample = {
  phase: "review" | "updating" | "checking" | "deleting" | "refreshing";
  done: number;
  total: number;
};

export function diskChannel(receive: (sample: DiskSample) => void) {
  return preview ? { onmessage: receive } : new Channel<DiskSample>(receive);
}

// Reserve a native read before dispatch. Cleanup also covers Escape,
// replacing a selection and closing the dialog before the reservation arrives.
export function diskRead<T>(
  start: (request: number, active: () => boolean) => Promise<T>,
  receive: (result: T) => void,
  fail: (message: string) => void,
) {
  let active = true;
  let request: number | undefined;
  function cancel() {
    active = false;
    if (request !== undefined) {
      void call("disk_cancel_read", { request }).catch(() => {});
      request = undefined;
    }
  }
  void call<number>("disk_begin_read")
    .then(async (id) => {
      request = id;
      if (!active) return cancel();
      const result = await start(id, () => active);
      if (active) receive(result);
    })
    .catch((e) => {
      if (active) fail(String(e));
    });
  return cancel;
}

export function DiskProgress({ sample }: { sample: DiskSample }) {
  const { phase, done, total } = sample;
  const [started] = useState(() => performance.now());
  const [now, tick] = useState(started);
  const [last, update] = useState(started);
  useEffect(() => {
    const id = window.setInterval(() => tick(performance.now()), 500);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    update(performance.now());
  }, [done]);
  const elapsed = now - started;
  const measured = total > 0 && phase !== "refreshing";
  const label = {
    review: tr("Проверяем содержимое…"),
    updating: tr("Обновляем выбранные объекты…"),
    checking: tr("Сверяем с картой диска…"),
    deleting: tr("Удаляем…"),
    refreshing: tr("Обновляем карту диска…"),
  }[phase];
  // Estimate the current phase only. Drop the estimate if I/O stalls.
  const remaining =
    measured &&
    done >= 4 &&
    done < total &&
    last - started >= 1500 &&
    now - last < 1800
      ? ((last - started) * (total - done)) / done
      : 0;
  const counts = measured
    ? done.toLocaleString(locale()) +
      tr(" из ") +
      total.toLocaleString(locale())
    : phase === "updating" && done
      ? done.toLocaleString(locale())
      : undefined;
  return (
    <div className="diskProgress" data-phase={phase}>
      <div>
        <span role="status">{label}</span>
        {counts && <b>{counts}</b>}
      </div>
      <div
        className="bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={measured ? total : undefined}
        aria-valuenow={measured ? done : undefined}
        aria-valuetext={counts}
      >
        <i
          style={measured ? { width: (100 * done) / total + "%" } : undefined}
        />
      </div>
      <small>
        {elapsed >= 1000 && (
          <span>
            {tr("Прошло")} {duration(elapsed)}
          </span>
        )}
        {remaining >= 1000 && (
          <span>
            {tr("Осталось около")} {duration(remaining)}
          </span>
        )}
      </small>
    </div>
  );
}
