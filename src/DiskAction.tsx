import { showLocation } from "./Locations";
import { Cloud, RefreshCw } from "./Glyphs";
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
  retry,
  cloud,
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
  retry?: () => void;
  cloud?: (path: string) => void;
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
  const [space, measure] = useState<{ allocated: number; partial: boolean }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitted = useRef(false);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    d.querySelector<HTMLButtonElement>(".buttons button")?.focus({
      preventScroll: true,
    });
    let mounted = true;
    if (!remove && !item.cloud)
      void call<{ allocated: number; partial: boolean }>("disk_usage", {
        token,
        ids: [item.id],
      }).then(
        (v) => {
          if (mounted) measure(v);
        },
        (e) => {
          if (mounted) setError(String(e));
        },
      );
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
  async function reveal(id: number) {
    if (busy) return;
    try {
      await showLocation({ kind: "disk", token, id });
    } catch (e) {
      setError(String(e));
      setReview(undefined);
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
                <button
                  className="reviewPath"
                  disabled={busy}
                  onClick={() => reveal(entry.item.id)}
                  title={tr("Показать в папке")}
                >
                  <b>{entry.path}</b>
                </button>
                <small className="factLine">
                  <span>{size(entry.item.bytes)}</span>
                  {entry.item.folder && (
                    <span>
                      {tr("Файлов ")}
                      {entry.item.files.toLocaleString(locale())}
                    </span>
                  )}
                </small>
              </div>
              <button
                className="link"
                disabled={busy}
                aria-label={tr("Снять выбор") + " " + entry.path}
                onClick={() => unmark(entry.item.id)}
              >
                {tr("Снять выбор")}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <button
          className="diskPath reviewPath"
          disabled={busy || !!item.cloud}
          onClick={() => reveal(item.id)}
        >
          {review?.path ?? path}
        </button>
      )}
      <b className="factLine">
        <span>{size(row.bytes)}</span>
        {row.folder && (
          <span>
            {tr("Файлов ")}
            {row.files.toLocaleString(locale())}
          </span>
        )}
        {row.folder && review && (
          <span>
            {tr("Папок ")}
            {review.folders.toLocaleString(locale())}
          </span>
        )}
      </b>
      {!remove && (
        <div className="diskProperties">
          <small>
            {row.folder
              ? tr("Папка")
              : row.name.split(".").at(-1)?.toUpperCase() || tr("Файлы")}
          </small>
          {!!row.modified && (
            <small>
              {tr("Изменено")}{" "}
              {new Date(row.modified / 1e6).toLocaleString(locale())}
            </small>
          )}
          {space && (
            <small>
              {tr("Оценка на диске без общих жёстких ссылок")}{" "}
              {space.partial ? "≥ " : ""}
              {size(space.allocated)}
            </small>
          )}
          {!!row.cloud && (
            <small>
              {tr("Пропущены облачные объекты")} {row.cloud}.{" "}
              {tr("Содержимое не скачивалось.")}
            </small>
          )}
          {error && <small className="warn">{error}</small>}
        </div>
      )}
      {review?.allocated != null && (
        <p>
          {tr("Оценка на диске без общих жёстких ссылок")}{" "}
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
        {!!row.cloud && cloud && (
          <button
            className="soft"
            onClick={() => {
              close();
              cloud(path);
            }}
          >
            <Cloud size={15} />
            {tr("Открыть облако")}
          </button>
        )}
        {error && retry && (
          <button
            className="soft"
            onClick={() => {
              close();
              retry();
            }}
          >
            <RefreshCw size={15} />
            {tr("Проверить снова")}
          </button>
        )}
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
