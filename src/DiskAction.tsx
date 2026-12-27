import { tr, locale } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { call, size } from "./api";
import type { Row, DiskPage } from "./lensModel";

type Preview = {
  entries?: { item: Row; path: string }[];
  allocated?: number | null;
  ticket: string;
  path: string;
  item: Row;
  folders: number;
};
export type Deleted = {
  before?: number | null;
  after?: number | null;
  root: DiskPage;
  parent: DiskPage;
  files: number;
  folders: number;
  bytes: number;
  error?: string;
};

export function DiskAction({
  item,
  batch,
  view,
  unmark,
  path,
  token,
  remove,
  close,
  changed,
}: {
  item: Row;
  batch?: number[];
  view: number;
  unmark: (id: number) => void;
  path: string;
  token: string;
  remove: boolean;
  close: () => void;
  changed: (v: Deleted) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<Preview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitted = useRef(false);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    let mounted = true;
    if (remove)
      void call<Preview>(
        batch ? "review_disk_selection" : "disk_prepare_delete",
        batch ? { token, ids: batch, view } : { token, id: item.id },
      )
        .then((data) => {
          if (mounted) setReview(data);
        })
        .catch((e) => {
          if (mounted) setError(String(e));
        });
    return () => {
      mounted = false;
      d.close();
    };
  }, []);
  async function accept() {
    if (!review || submitted.current) return;
    submitted.current = true;
    setBusy(true);
    try {
      const result = await call<Deleted>("disk_delete", {
        token,
        ticket: review.ticket,
      });
      changed(result);
      close();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  }
  const title = batch
    ? tr("Проверить выбор")
    : remove
      ? item.folder
        ? tr("Удалить папку со всем содержимым?")
        : tr("Удалить файл?")
      : tr("Сведения");
  const row = review?.item ?? item;
  return (
    <dialog
      ref={ref}
      className="diskAction"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <h2>{title}</h2>
      {batch ? (
        <div className="review batchReview">
          {review?.entries?.map((entry) => (
            <div key={entry.item.id} className="line">
              <div className="text">
                <b>{entry.path}</b>
                <small>
                  {size(entry.item.bytes)}
                  {tr(" · Файлов: ")}
                  {entry.item.files}
                </small>
              </div>
              <button
                className="link"
                disabled={busy}
                aria-label={tr("Снять выбор") + " · " + entry.path}
                onClick={() => unmark(entry.item.id)}
              >
                {tr("Снять выбор")}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="diskPath">{review?.path ?? path}</div>
      )}
      <b>
        {size(row.bytes)}
        {row.folder && (
          <>
            {tr(" · Файлов: ")}
            {row.files.toLocaleString(locale())}
            {review && (
              <>
                {tr(" · Папок: ")}
                {review.folders.toLocaleString(locale())}
              </>
            )}
          </>
        )}
      </b>
      {review?.allocated != null && (
        <p>
          {tr("Оценка на диске без общих жёстких ссылок")} ·{" "}
          {size(review.allocated)}
        </p>
      )}
      {remove ? (
        <p role="status">
          {error ||
            (busy
              ? tr("Удаляем…")
              : review
                ? batch
                  ? tr(
                      "Выбранные объекты и содержимое папок будут удалены навсегда, без корзины.",
                    )
                  : tr(
                      "Объект будет удалён навсегда, без корзины. Отменить удаление нельзя.",
                    )
                : tr("Проверяем содержимое…"))}
        </p>
      ) : (
        item.blocked && <p>{tr(item.blocked)}</p>
      )}
      <div className="buttons">
        <button className="soft" autoFocus disabled={busy} onClick={close}>
          {remove && !error ? tr("Отмена") : tr("Закрыть")}
        </button>
        {remove && !error && (
          <button
            className="soft danger"
            disabled={!review || busy}
            onClick={accept}
          >
            {tr("Удалить навсегда")}
          </button>
        )}
      </div>
    </dialog>
  );
}
