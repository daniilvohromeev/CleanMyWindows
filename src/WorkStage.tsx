import { useMemo } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  call,
  category,
  groupFor,
  kinds,
  preview,
  size,
  type Item,
  type Outcome,
} from "./api";
import { tr, locale } from "./i18n";
import { jobs } from "./jobs";
import { Gem } from "./Scene";
import { Sheet } from "./Safety";
import { JobMark } from "./Navigation";
import {
  FileText,
  BrushCleaning,
  FolderOpen,
  Layers,
  LockKeyhole,
  CheckCircle2,
} from "./Glyphs";

export type WorkSample = [number, number, string, Record<string, number>];
export type BatchView = {
  items: Item[];
  sample?: WorkSample;
  removed?: number;
  files?: number;
  tasks?: number;
};

// The native worker owns deletion. A missing progress channel must not
// change either the reviewed selection or whether an item counts as gone.
export async function runBatch(
  items: Item[],
  action: string,
  onProgress?: (sample: WorkSample) => void,
) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = category(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const work = jobs.begin([...counts.keys()]);
  let live = true;
  const receive = (sample: WorkSample) => {
    if (!live || sample[1] !== items.length) return;
    const completed = new Map<string, number>();
    for (const [kind, n] of Object.entries(sample[3])) {
      const key = groupFor(kind);
      completed.set(key, (completed.get(key) ?? 0) + n);
    }
    for (const [key, total] of counts)
      work.progress(completed.get(key) ?? 0, total, key);
    onProgress?.(sample);
  };
  const sample = (e: Event) => receive((e as CustomEvent<WorkSample>).detail);
  let unsubscribe: (() => void) | undefined;
  try {
    if (action === "delete") {
      if (preview) window.addEventListener("apply-progress", sample);
      else
        unsubscribe = await listen<WorkSample>("apply-progress", (event) =>
          receive(event.payload),
        ).catch(() => undefined);
    }
    const result = await call<Outcome>("apply", {
      action,
      ids: items.map((i) => i.id),
    });
    const success = new Set(result.success);
    work.finish((k) =>
      items.some((i) => category(i) === k && !success.has(i.id))
        ? "ready"
        : "done",
    );
    return result;
  } catch (e) {
    work.finish("ready");
    throw e;
  } finally {
    live = false;
    unsubscribe?.();
    window.removeEventListener("apply-progress", sample);
  }
}

export function WorkStage({
  items,
  sample,
  removed,
  files,
  finished,
  tasks,
  task,
  title,
}: BatchView & {
  finished: boolean;
  task?: string;
  title: string;
}) {
  const groups = useMemo(() => {
    const map = new Map<
      string,
      { name: string; kind: string; count: number; bytes: number }
    >();
    for (const f of items) {
      const row = map.get(f.kind) ?? {
        kind: f.kind,
        name: kinds[f.kind] ?? f.kind,
        count: 0,
        bytes: 0,
      };
      row.count++;
      row.bytes += f.size;
      map.set(f.kind, row);
    }
    return [...map.values()];
  }, [items]);
  const active = sample?.[2] ?? groups[0]?.kind;
  const name = groups.length ? groupFor(groups[0].kind) : "speed";
  const values = sample?.[3] ?? {};
  const index = Math.max(
    0,
    groups.findIndex((row) => row.kind === active),
  );
  const first = Math.max(0, Math.min(index - 1, groups.length - 3));
  return (
    <div
      className={"workStage " + (finished ? "workDone" : "workRunning")}
      role="status"
    >
      <div className="workArt">
        <Gem name={name} hero />
      </div>
      <div className="workContent">
        <h2>{title}</h2>
        {finished ? (
          <div className="workReceipt">
            <CheckCircle2 size={30} />
            <span className="text">
              {!!files && (
                <>
                  <b>{size(removed ?? 0)}</b>
                  <span>
                    {tr("Удалено файлов ")}
                    {files.toLocaleString(locale())}
                  </span>
                </>
              )}
              {!!tasks && (
                <span>
                  {tr("Выполнено задач")} {tasks.toLocaleString(locale())}
                </span>
              )}
            </span>
          </div>
        ) : task ? (
          <div className="workLine">
            <span className="text">
              <b>{task}</b>
            </span>
            <JobMark mark={{ phase: "working" }} />
          </div>
        ) : (
          <>
            {groups.slice(first, first + 3).map((row) => {
              const count = values[row.kind] ?? 0;
              const Icon =
                row.kind === "logs" || row.kind === "reports"
                  ? FileText
                  : groupFor(row.kind) === "privacy"
                    ? LockKeyhole
                    : groupFor(row.kind) === "files"
                      ? FolderOpen
                      : row.kind === "temp"
                        ? BrushCleaning
                        : Layers;
              const current = row.kind === active;
              return (
                <div className="workLine" key={row.kind}>
                  <Icon size={28} />
                  <span className="text">
                    <b>{row.name}</b>
                  </span>
                  <span className="readout">{size(row.bytes)}</span>
                  {count === row.count ? (
                    <JobMark mark={{ phase: "done" }} />
                  ) : current ? (
                    <JobMark
                      mark={{
                        phase: "working",
                        fraction: count ? count / row.count : undefined,
                      }}
                    />
                  ) : null}
                </div>
              );
            })}
            <small>
              {tr("Обработано ")}
              {(sample?.[0] ?? 0).toLocaleString(locale())}
              {tr(" из ")}
              {items.length.toLocaleString(locale())}
            </small>
          </>
        )}
      </div>
    </div>
  );
}
// Wait only for this receipt's exit. Skipping motion or navigating away
// must never block closing, repeat an operation or affect other dialogs.
export function dismissReceipt(close: () => void) {
  const panel = document.querySelector<HTMLDialogElement>(
    "dialog[open]:has(.workDone)",
  );
  if (!panel || document.hidden || panel.closest(".still")) {
    close();
    return;
  }
  if (panel.hasAttribute("data-leaving")) return;
  panel.dataset.leaving = "";
  const exit = panel
    .getAnimations()
    .find((a) => a instanceof CSSAnimation && a.animationName === "taskLeave");
  const finish = () => {
    if (panel.open) close();
  };
  if (exit) void exit.finished.then(finish, finish);
  else finish();
}

export function CleanupStage({
  batch,
  close,
  history,
}: {
  batch: BatchView;
  close: () => void;
  history: () => void;
}) {
  const done = batch.files !== undefined;
  const title = done ? tr("Очистка завершена") : tr("Удаляем выбранные файлы");
  return (
    <Sheet
      title={title}
      heading={false}
      busy={!done}
      close={() => dismissReceipt(close)}
      wide
      actions={
        done ? (
          <>
            <button className="link" onClick={() => dismissReceipt(history)}>
              {tr("Посмотреть в истории")}
            </button>
            <button
              className="soft accent"
              onClick={() => dismissReceipt(close)}
            >
              {tr("Готово")}
            </button>
          </>
        ) : (
          <small>{tr("Дождитесь завершения")}</small>
        )
      }
    >
      <WorkStage {...batch} finished={done} title={title} />
    </Sheet>
  );
}
