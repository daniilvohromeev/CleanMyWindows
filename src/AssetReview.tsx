import { HelpLink } from "./Help";
import { useContext, useEffect, useState } from "react";
import { ScrollBox, Select } from "./Controls";
import { call, date, size, type Outcome } from "./api";
import { tr } from "./i18n";
import { Eye, Search, RefreshCw, FolderOpen, ChevronRight } from "./Glyphs";
import { Sheet } from "./Safety";
import { Look } from "./Media";
import type { Source } from "./Storage";
import type { ToolProps } from "./Resources";

export type Asset = {
  id: string;
  name: string;
  owner: string;
  path: string;
  time: number | null;
  status: string;
  bytes: number;
  count: number;
  locked: boolean;
};
type Data = {
  rows: Asset[];
  skipped: number;
  limited: boolean;
  unavailable: string[];
};
type Profiles = {
  admin: boolean;
  profiles: { path: string; status: string }[];
};
export function assetNames(): Record<string, string> {
  return {
    thumbnails: tr("Миниатюры Windows"),
    settings: tr("Проверка настроек"),
    versions: tr("Локальная история документов"),
    backups: tr("Резервные копии устройств"),
    mail: tr("Вложения почты"),
    build: tr("Кэш проекта"),
    profiles: tr("Профили Windows"),
  };
}
const hints = (): Record<string, string> => ({
  thumbnails: tr(
    "Файлы миниатюр контролирует Проводник. Освободить их можно через временные файлы в параметрах хранилища Windows.",
  ),
  settings: tr(
    "Проверяем JSON и настройки редакторов с комментариями. Содержимое файлов не сохраняется.",
  ),
  versions: tr(
    "Редакции из локальной истории редакторов. Восстановление доступно в редакторе. Эти копии не участвуют в поиске дубликатов.",
  ),
  backups: tr(
    "Последняя завершённая копия определяется для каждого устройства отдельно. Откройте «Устройства Apple» и выберите «Управлять резервными копиями».",
  ),
  mail: tr(
    "Вложения сгруппированы по временной папке Outlook. Она не доказывает принадлежность к ящику. Копии защищены от удаления, почтовые базы не открываются.",
  ),
  build: tr(
    "Выберите корневую папку проекта. Ищем результаты промежуточной сборки Cargo, кэш Node.js и байт-код Python. При следующей сборке они будут созданы заново.",
  ),
  profiles: tr(
    "Проверяем регистрацию профилей Windows. Отсутствие активного сеанса не означает, что данные можно удалять.",
  ),
});
function statuses(): Record<string, string> {
  return {
    loaded: tr("Профиль используется"),
    registered: tr("Зарегистрирован"),
    roaming: tr("Перемещаемый профиль"),
    offline: tr("Источник недоступен"),
    unregistered: tr("Нет в списке профилей, владелец не подтверждён"),
    latest: tr("Последняя версия"),
    version: tr("Предыдущая версия"),
    backup: tr("Завершённая копия"),
    incomplete: tr("Завершение не подтверждено"),
    valid: tr("Структура распознана"),
    damaged: tr("Синтаксическая ошибка JSON"),
    foreign: tr("Неизвестный формат"),
    thumbnails: tr("Управляет Windows"),
    build: tr("Промежуточный файл"),
    mail: tr("Только локальная копия"),
  };
}
const bytes = (rows: Asset[]) => rows.reduce((s, r) => s + r.bytes, 0);
export function AssetReview({ tool, lock, done, notify }: ToolProps) {
  const [group, pick] = useState(
    tool === "mail" ? "mail" : tool === "build" ? "build" : "thumbnails",
  );
  const [diagnosis, checkFile] = useState<Asset>();
  const [project, selectProject] = useState<Source>();
  const [data, set] = useState<Data>();
  const [busy, work] = useState(false),
    [error, warn] = useState("");
  const [query, search] = useState("");
  const [selected, select] = useState(new Set<string>());
  const [pending, ask] = useState(false);
  const [owner, choose] = useState("all");
  const [limit, more] = useState(60);
  const look = useContext(Look);
  const states = statuses();
  async function scan(source = project) {
    if (busy) return;
    warn("");
    select(new Set());
    set(undefined);
    more(60);
    search("");
    choose("all");
    if (group === "build" && !source) return;
    work(true);
    lock(true);
    try {
      if (group === "profiles") {
        const result = await call<Profiles>("local_profiles");
        set({
          limited: false,
          skipped: 0,
          unavailable: result.admin ? [] : ["admin"],
          rows: result.profiles.map((p, i) => ({
            ...p,
            name: p.path.split(/[\\/]/).at(-1) ?? "",
            time: null,
            id: String(i),
            owner: "Windows",
            bytes: 0,
            count: 0,
            locked: true,
          })),
        });
      } else
        set(
          await call<Data>("asset_list", {
            kind: group,
            project: group === "build" ? source?.id : null,
          }),
        );
    } catch (e) {
      warn(String(e));
    } finally {
      work(false);
      lock(false);
    }
  }
  useEffect(() => {
    void scan();
  }, [group]);
  async function browse() {
    try {
      const s = await call<Source | null>("pick_folder");
      if (s) {
        selectProject(s);
        await scan(s);
      }
    } catch (e) {
      warn(String(e));
    }
  }
  const owners = [...new Set((data?.rows ?? []).map((r) => r.owner))];
  const shown = (data?.rows ?? []).filter(
    (f) =>
      (owner === "all" || owner === f.owner) &&
      [f.name, f.owner, f.path]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const chosen = shown.filter((f) => !f.locked && selected.has(f.id));
  async function remove() {
    if (!chosen.length || busy) return;
    work(true);
    lock(true);
    const started = performance.now();
    try {
      const result = await call<Outcome>("clean_build", {
        ids: chosen.map((f) => f.id),
      });
      const success = new Set(result.success);
      const detail = [
        tr("Удалено ") + success.size,
        size(bytes(chosen.filter((r) => success.has(r.id)))),
        tr("Пропущено ") + result.failed,
      ].join(", ");
      done(assetNames().build, detail, result.volumes, {
        code: "build",
        elapsed: performance.now() - started,
        bytes: bytes(chosen.filter((r) => success.has(r.id))),
        files: success.size,
        rows: chosen.map((f) => ({
          kind: "build",
          bytes: f.bytes,
          status: success.has(f.id)
            ? "ok"
            : (result.errors?.[f.id] ?? "unconfirmed"),
        })),
      });
      notify(detail);
      select(
        new Set(chosen.filter((r) => !success.has(r.id)).map((f) => f.id)),
      );
      set(
        (prev) =>
          prev && {
            ...prev,
            rows: prev.rows.filter((f) => !success.has(f.id)),
          },
      );
    } catch (e) {
      warn(String(e));
    } finally {
      work(false);
      lock(false);
      ask(false);
    }
  }
  return (
    <>
      <div className="tools assetTools">
        <Select
          label={tr("Что проверить")}
          value={group}
          options={assetNames()}
          change={(k) => {
            if (!busy) pick(k);
          }}
        />
        {group === "build" && (
          <button className="soft" onClick={browse} disabled={busy}>
            <FolderOpen size={17} />
            {tr("Выбрать папку")}
          </button>
        )}
        <label className="search">
          <Search size={16} />
          <input
            aria-label={tr("Поиск по пути")}
            placeholder={tr("Поиск по пути")}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              more(60);
            }}
          />
        </label>
        <button
          className="soft iconKey"
          aria-label={tr("Обновить")}
          disabled={busy || (group === "build" && !project)}
          onClick={() => scan()}
        >
          <RefreshCw size={17} className={busy ? "spin" : ""} />
        </button>
      </div>
      <small className="assetHint">{hints()[group]}</small>
      {group === "mail" && owners.length > 1 && (
        <div className="tools">
          <Select
            label={tr("Почтовый источник")}
            value={owner}
            change={choose}
            options={{
              all: tr("Все источники"),
              ...Object.fromEntries(owners.map((o) => [o, o])),
            }}
          />
        </div>
      )}
      {data?.unavailable.includes("admin") && (
        <small>{tr("Прочие профили доступны администратору.")}</small>
      )}
      {data?.unavailable.includes("Thunderbird") && (
        <small>
          {tr(
            "Thunderbird хранит вложения в почтовой базе. Отдельные копии не подтверждены.",
          )}
        </small>
      )}
      {(data?.limited || !!data?.skipped) && (
        <small className="warn">
          {tr("Проверено частично")} {tr("Пропущено ")}
          {data?.skipped}
        </small>
      )}
      <ScrollBox label={assetNames()[group]} key={group}>
        {error ? (
          <div className="empty">
            <p role="alert">{error}</p>
            <HelpLink />
          </div>
        ) : busy || (!data && (group !== "build" || project)) ? (
          <div className="empty" role="status">
            {tr("Получаем сведения…")}
            <button className="soft" onClick={() => call("stop").catch(notify)}>
              {tr("Остановить")}
            </button>
          </div>
        ) : !shown.length ? (
          <div className="empty">
            {group === "build" && !project ? (
              <button className="soft accent" onClick={browse}>
                {tr("Выберите папку проекта")}
              </button>
            ) : (
              tr("Нет записей")
            )}
          </div>
        ) : null}
        {shown.slice(0, limit).map((f, i) => (
          <div key={f.id}>
            {group !== "profiles" &&
              group !== "settings" &&
              group !== "thumbnails" &&
              f.owner !== shown[i - 1]?.owner && (
                <h3 className="assetOwner" title={f.owner}>
                  {f.owner || tr("Нет данных")}
                </h3>
              )}
            <div className="line bulkRow">
              {group === "build" && (
                <input
                  type="checkbox"
                  aria-label={f.path}
                  disabled={busy || f.locked}
                  checked={selected.has(f.id)}
                  onChange={() => {
                    const s = new Set(selected);
                    if (s.has(f.id)) s.delete(f.id);
                    else s.add(f.id);
                    select(s);
                  }}
                />
              )}
              <span className="text">
                <b title={f.path}>
                  {group === "settings" ? f.owner : f.name || f.path}
                </b>
                <small>
                  {group === "build" && f.locked
                    ? tr("Завершите сборку и проверьте доступ")
                    : group === "backups" && f.status === "latest"
                      ? tr("Последняя успешная копия")
                      : states[f.status]}
                </small>
                {group !== "versions" && <small title={f.path}>{f.path}</small>}
              </span>
              {!!f.time && <small>{date(f.time)}</small>}
              {group !== "profiles" && <b>{size(f.bytes)}</b>}
              {group === "settings" && (
                <button
                  className="link"
                  aria-label={tr("Сведения") + " " + f.owner}
                  onClick={() => checkFile(f)}
                >
                  {tr("Сведения")}
                  <ChevronRight size={16} />
                </button>
              )}
              {(group === "backups" || group === "versions") && (
                <button
                  className="plain"
                  title={tr("Открыть папку")}
                  aria-label={tr("Открыть папку") + " " + f.name}
                  onClick={() =>
                    call("asset_folder", { id: f.id, kind: group }).catch(
                      notify,
                    )
                  }
                >
                  <FolderOpen size={18} />
                </button>
              )}
              {group === "mail" && (
                <button
                  className="plain"
                  aria-label={tr("Быстрый просмотр") + " " + f.name}
                  onClick={() =>
                    look({ id: f.id, path: f.path, attachment: true })
                  }
                >
                  <Eye size={18} />
                </button>
              )}
            </div>
          </div>
        ))}
        {shown.length > limit && (
          <button className="soft" onClick={() => more(limit + 60)}>
            {tr("Показать ещё")}
          </button>
        )}
      </ScrollBox>
      <footer>
        <b>
          {assetNames()[group]} <span className="readout">{shown.length}</span>
        </b>
        {group !== "profiles" && <b>{size(bytes(shown))}</b>}
        {group === "thumbnails" && (
          <button
            className="soft"
            onClick={() =>
              call("launch", { target: "temporary" }).catch(notify)
            }
          >
            {tr("Параметры хранилища")}
          </button>
        )}
        {group === "build" && (
          <button
            className="soft danger"
            disabled={!chosen.length || busy}
            onClick={() => ask(true)}
          >
            {tr("Удалить")} {size(bytes(chosen))}
          </button>
        )}
      </footer>
      {diagnosis && (
        <ConfigDetail item={diagnosis} close={() => checkFile(undefined)} />
      )}
      {pending && (
        <Sheet
          title={tr("Удалить выбранные файлы?")}
          close={() => ask(false)}
          busy={busy}
          actions={
            <>
              <button
                className="soft"
                onClick={() => ask(false)}
                disabled={busy}
              >
                {tr("Отмена")}
              </button>
              <button
                className="soft danger"
                disabled={!chosen.length || busy}
                onClick={remove}
              >
                {tr("Удалить навсегда")}
              </button>
            </>
          }
        >
          <p>
            {tr(
              "Файлы будут удалены сразу, без корзины. Отменить удаление нельзя.",
            )}
          </p>
          {chosen.map((f) => (
            <div key={f.id} className="line">
              <small className="pathLine">{f.path}</small>
              <b>{size(f.bytes)}</b>
            </div>
          ))}
        </Sheet>
      )}
    </>
  );
}

type Diagnosis = {
  line?: number;
  column?: number;
  partial: boolean;
  editor: boolean;
  versions: { time: number; bytes: number }[];
};
function ConfigDetail({ item, close }: { item: Asset; close: () => void }) {
  const [details, show] = useState<Diagnosis>();
  const [problem, warn] = useState("");
  useEffect(() => {
    let live = true;
    void call<Diagnosis>("settings_diagnosis", { id: item.id }).then(
      (result) => {
        if (live) show(result);
      },
      (e) => {
        if (live) warn(String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [item.id]);
  return (
    <Sheet
      title={item.owner}
      close={close}
      wide
      actions={
        <>
          <button
            className="soft"
            disabled={!details}
            onClick={() =>
              call("asset_folder", { kind: "settings", id: item.id }).catch(
                (e) => warn(String(e)),
              )
            }
          >
            <FolderOpen size={16} />
            {tr("Открыть папку")}
          </button>
          <button className="soft accent" onClick={close}>
            {tr("Готово")}
          </button>
        </>
      }
    >
      <p className="accountText selectable">{item.path}</p>
      {!details && !problem && <p role="status">{tr("Получаем сведения…")}</p>}
      {details && (
        <>
          <div className="helpLine">
            <b>{statuses()[item.status]}</b>
            {!!details.line && (
              <span>
                {tr("Строка")} {details.line}{" "}
                <span className="readout">
                  {tr("Позиция")} {details.column}
                </span>
              </span>
            )}
          </div>
          {details.editor ? (
            <>
              <h3>{tr("Локальная история документов")}</h3>
              {details.versions.map(({ time, bytes }, i) => (
                <div className="helpLine configRevision" key={i}>
                  <span>{date(time)}</span>
                  <b>{size(bytes)}</b>
                </div>
              ))}
              {details.versions.length ? (
                <p>
                  {tr(
                    "Откройте settings.json и панель Timeline в редакторе. Сравните версии по датам и выберите нужную для восстановления.",
                  )}
                </p>
              ) : (
                <p>
                  {tr(
                    "Подходящих версий не найдено. Проверьте файл в редакторе. Автоматический сброс недоступен.",
                  )}
                </p>
              )}
              {details.partial && <small>{tr("Проверено частично")}</small>}
            </>
          ) : (
            <p>
              {tr(
                "Проверьте параметры в самой программе. Без подтверждённой копии сброс недоступен.",
              )}
            </p>
          )}
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </Sheet>
  );
}
