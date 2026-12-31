import { pickClient } from "./Locations";
import { fileGlyph } from "./fileGlyph";
import { HelpLink } from "./Help";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { call, date, size, preview } from "./api";
import { tr, locale } from "./i18n";
import { Sheet } from "./Safety";
import { ScrollBox, Select, ListEnd } from "./Controls";
import { Gem } from "./Scene";
import {
  Cloud,
  ChevronRight,
  RefreshCw,
  Search,
  ArrowUpRight,
  TrashRed,
  Info,
} from "./Glyphs";
import { FolderGlyph } from "./StorageArt";
import type { SourceLog, Detail } from "./activity";
import "./online.css";

export type Provider = "onedrive" | "google" | "dropbox" | "gmail";
export const services: Record<Provider, string> = {
  onedrive: "OneDrive",
  google: "Google Drive",
  dropbox: "Dropbox",
  gmail: "Gmail",
};
export type Profile = {
  id: string;
  provider: Provider;
  label: string;
  total?: number | null;
  used?: number | null;
  checked: number;
  expires: number;
  expired: boolean;
};
export type LogRemote = (
  source: SourceLog,
  title: string,
  detail: string,
  rows: Detail[],
  facts?: import("./ledger").Facts,
) => void;
type DriveFile = {
  key: string;
  name: string;
  folder: boolean;
  shared: boolean;
  size?: number;
  modified?: string;
  removable: boolean;
};
type Page = {
  account: string;
  folder: string;
  trail: [string, string][];
  files: DriveFile[];
  more: boolean;
  checked: number;
  count: number;
  skipped: number;
  partial: boolean;
};
type Approval = {
  ticket: string;
  account: string;
  file: DriveFile;
  until: number;
};
export function connectionError(e: unknown) {
  const messages: Record<string, string> = {
    cancelled: tr("Действие отменено."),
    timeout: tr("Время для входа истекло. Попробуйте снова."),
    setup: tr(
      "Проверьте ID приложения или конфигурацию Google для компьютера.",
    ),
    listener: tr("Не удалось открыть локальный адрес для ответа браузера."),
    unavailable: tr("Действие недоступно на этом компьютере."),
    network: tr(
      "Нет ответа сервиса. Проверьте подключение и повторите запрос.",
    ),
    invalid: tr("Сервис вернул неожиданные данные. Обновите список."),
    auth: tr(
      "Не удалось подтвердить вход. Проверьте настройки приложения у провайдера.",
    ),
    expired: tr("Срок доступа истёк или он отозван. Войдите заново."),
    changed: tr("Объект изменился. Обновите список и проверьте его заново."),
    forbidden: tr("Сервис не разрешил действие для этого аккаунта."),
    quota: tr("Достигнут лимит сервиса. Повторите позже."),
    limit: tr("Достигнут предел просмотра. Откройте отдельную папку."),
    account: tr("Аккаунт изменился или связь отключена. Проверьте профиль."),
    busy: tr("Дождитесь завершения текущего запроса."),
    unconfirmed: tr(
      "Изменение не подтверждено. Проверьте результат у провайдера перед повтором.",
    ),
    unsupported: tr("Для этого объекта действие недоступно."),
  };
  return messages[String(e)] ?? tr("Не удалось завершить запрос.");
}
function Connect({
  provider,
  close,
  success,
}: {
  provider: Provider;
  close: () => void;
  success: (p: Profile) => void;
}) {
  const google = provider === "google" || provider === "gmail";
  const [id, enter] = useState(""),
    [error, warn] = useState(""),
    [job, setJob] = useState(""),
    [cancelled, cancel] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  async function start(file: boolean) {
    if (job) return;
    const key = crypto.randomUUID();
    setJob(key);
    cancel(false);
    warn("");
    try {
      const selection = file ? await pickClient() : null;
      if (file && !selection) return;
      const p = await call<Profile>("online_connect", {
        provider,
        clientId: id.trim(),
        import: selection,
        job: key,
      });
      if (live.current) success(p);
      else await call("online_forget", { account: p.id });
    } catch (e) {
      if (live.current) warn(connectionError(e));
    } finally {
      if (live.current) setJob("");
    }
  }
  return (
    <Sheet
      title={tr("Подключить") + " " + services[provider]}
      busy={!!job}
      close={close}
      wide
      actions={
        job ? (
          <button
            className="soft"
            disabled={cancelled}
            onClick={() => {
              cancel(true);
              void call("online_cancel", { job }).catch(() => cancel(false));
            }}
          >
            {tr("Отмена")}
          </button>
        ) : (
          <>
            <button className="soft" onClick={close}>
              {tr("Отмена")}
            </button>
            {google && !preview && (
              <button className="soft" onClick={() => start(true)}>
                {tr("Выбрать JSON")}
              </button>
            )}
            <button
              className="soft accent"
              disabled={!preview && !id.trim()}
              onClick={() => start(false)}
            >
              {preview ? tr("Открыть пример") : tr("Продолжить в браузере")}
            </button>
          </>
        )
      }
    >
      {job ? (
        <p role="status">
          {tr(
            "Подтвердите доступ в системном браузере и вернитесь в приложение. Ожидание до трёх минут.",
          )}
        </p>
      ) : (
        <>
          <p>
            {provider === "gmail"
              ? tr(
                  "Для первой проверки нужны только заголовки и ярлыки писем. Текст письма, вложения и изменения потребуют отдельного решения.",
                )
              : provider === "onedrive"
                ? tr(
                    "Microsoft разрешит чтение файлов OneDrive. Для списка запрашиваются имена, размеры и сведения о папках. Изменения требуют отдельного входа.",
                  )
                : tr(
                    "Запрашиваем сведения о профиле, файлах и занятом месте. Изменения потребуют отдельного входа.",
                  )}
          </p>
          <p>
            {tr(
              "Сеанс действует до закрытия приложения или истечения доступа. Отключение в приложении удалит данные подключения на этом ПК.",
            )}
          </p>
          {preview ? (
            <p>
              {tr(
                "Деморежим использует вымышленные файлы и аккаунты. Вход не требуется.",
              )}
            </p>
          ) : (
            <>
              <label className="onlineClient">
                {provider === "dropbox"
                  ? tr("Ключ приложения Dropbox")
                  : tr("ID приложения OAuth")}
                <input
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={id}
                  onChange={(e) => enter(e.target.value)}
                  maxLength={256}
                />
              </label>
              <small>
                {google
                  ? tr(
                      "Используйте публичный ID настольного клиента Google либо выберите JSON этого клиента. Пароль от аккаунта не нужен.",
                    )
                  : provider === "dropbox"
                    ? tr(
                        "В настройках приложения Dropbox укажите адрес возврата http://localhost:53683/",
                      )
                    : tr(
                        "Для общедоступного настольного клиента Microsoft укажите адрес возврата http://localhost",
                      )}
              </small>
            </>
          )}
        </>
      )}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
export function Accounts({
  mail,
  open,
}: {
  mail: boolean;
  open: (p: Profile) => void;
}) {
  const [profiles, save] = useState<Profile[]>([]),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [provider, select] = useState<Provider>(),
    [remove, ask] = useState<Profile>();
  const available: Provider[] = mail
    ? ["gmail"]
    : ["onedrive", "google", "dropbox"];
  async function load() {
    wait(true);
    warn("");
    try {
      save(
        (await call<Profile[]>("online_profiles")).filter((p) =>
          available.includes(p.provider),
        ),
      );
    } catch (e) {
      warn(connectionError(e));
    } finally {
      wait(false);
    }
  }
  async function forget(p: Profile) {
    wait(true);
    warn("");
    try {
      await call("online_forget", { account: p.id });
      save((prev) => prev.filter((e) => e.id !== p.id));
      ask(undefined);
    } catch (e) {
      warn(connectionError(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void load();
  }, [mail]);
  return (
    <>
      <ScrollBox label={tr("Подключения")}>
        {profiles.length > 0 && (
          <>
            <h3>{tr("На этом компьютере")}</h3>
            {profiles.map((p) => (
              <div key={p.id} className="line connection">
                <span className="text">
                  <b>{p.label}</b>
                  <small>
                    {services[p.provider]}{" "}
                    {p.expired || p.expires <= Date.now()
                      ? tr("Нужен повторный вход")
                      : tr("Доступ до") + " " + date(p.expires)}
                  </small>
                </span>
                <button className="link" onClick={() => ask(p)}>
                  {tr("Отключить")}
                </button>
                <button
                  className="soft"
                  onClick={() =>
                    p.expired || p.expires <= Date.now()
                      ? select(p.provider)
                      : open(p)
                  }
                >
                  {p.expired || p.expires <= Date.now()
                    ? tr("Войти")
                    : tr("Открыть")}
                </button>
              </div>
            ))}
          </>
        )}
        <h3>
          {profiles.length ? tr("Ещё один аккаунт") : tr("Выберите аккаунт")}
        </h3>
        {available.map((key) => (
          <div className="line connection" key={key}>
            <span className="text">
              <b>{services[key]}</b>
              <small>
                {key === "gmail"
                  ? tr("Отправители, ярлыки и объём писем")
                  : key === "onedrive"
                    ? tr("Личный или рабочий диск Microsoft")
                    : key === "google"
                      ? tr("Файлы на «Моём диске»")
                      : tr("Личное пространство Dropbox")}
              </small>
            </span>
            <button
              className="soft"
              disabled={busy}
              onClick={() => select(key)}
              aria-label={tr("Подключить") + " " + services[key]}
            >
              {tr("Подключить")}
              <ChevronRight size={16} />
            </button>
          </div>
        ))}
        <p>
          {mail
            ? tr(
                "Проверка начнётся после согласия. Загрузки вложений и отправки писем нет.",
              )
            : tr(
                "Здесь видны и файлы, которых нет на компьютере. Место в облаке считается отдельно от локальных копий.",
              )}
        </p>
        {error && !remove && (
          <p className="warn" role="alert">
            {error}
          </p>
        )}
      </ScrollBox>
      {provider && (
        <Connect
          provider={provider}
          close={() => select(undefined)}
          success={(p) => {
            select(undefined);
            open(p);
          }}
        />
      )}
      {remove && (
        <Sheet
          title={tr("Отключить аккаунт?")}
          busy={busy}
          close={() => ask(undefined)}
          actions={
            <>
              <button
                className="soft"
                disabled={busy}
                onClick={() => ask(undefined)}
              >
                {tr("Отмена")}
              </button>
              <button
                className="soft accent"
                disabled={busy}
                onClick={() => forget(remove)}
              >
                {tr("Отключить")}
              </button>
            </>
          }
        >
          <p className="accountText">{remove.label}</p>
          <p>
            {tr(
              "Завершим только этот сеанс и очистим его список. Данные у провайдера сохранятся. Полностью отозвать разрешение можно в настройках аккаунта у провайдера.",
            )}
          </p>
          {!preview && (
            <button
              className="link"
              onClick={() =>
                call("online_permissions", { provider: remove.provider }).catch(
                  (e) => warn(connectionError(e)),
                )
              }
            >
              {tr("Управление доступом у провайдера")}
              <ArrowUpRight size={16} />
            </button>
          )}
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}
function TypeIcon({ row }: { row: DriveFile }) {
  if (row.folder) return <FolderGlyph size={23} />;
  const Icon = fileGlyph(row.name);
  return <Icon size={21} />;
}
function modified(row: DriveFile) {
  const n = Date.parse(row.modified ?? "");
  return Number.isFinite(n) ? date(n) : tr("Дата неизвестна");
}
function Drive({
  account: p,
  back,
  log,
}: {
  account: Profile;
  back: () => void;
  log: LogRemote;
}) {
  const [page, set] = useState<Page>(),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [query, search] = useState(""),
    [order, sort] = useState("name"),
    [details, show] = useState<DriveFile>(),
    [local, match] = useState<string | null>(),
    [review, ask] = useState<Approval>(),
    [agreed, agree] = useState(false),
    [job, authorize] = useState(""),
    [result, report] = useState(""),
    [notice, tell] = useState("");
  const generation = useRef(0);
  const reading = useRef(false);
  const [pageFailed, setPageFailed] = useState(false);
  async function read(folder = "", more = false) {
    if (
      busy ||
      reading.current ||
      (more && (!page?.more || page.folder !== folder || details || review))
    )
      return;
    reading.current = true;
    setPageFailed(false);
    const request = ++generation.current;
    wait(true);
    warn("");
    tell("");
    try {
      const next = await call<Page>("online_drive", {
        account: p.id,
        folder,
        more,
      });
      if (generation.current !== request) return;
      if (next.account !== p.id || next.folder !== folder) throw "account";
      if (more && page?.folder === next.folder) {
        const all = new Map(page.files.map((f) => [f.key, f]));
        next.files.forEach((f) => all.set(f.key, f));
        next.files = Array.from(all.values());
        if (next.more && next.files.length === page.files.length) {
          setPageFailed(true);
          warn(tr("Сервис не вернул новых файлов."));
        }
      }
      if (!more) search("");
      set(next);
    } catch (e) {
      if (generation.current === request) {
        setPageFailed(more);
        if (["expired", "account", "forbidden"].includes(String(e)))
          set(undefined);
        warn(connectionError(e));
      }
    } finally {
      if (generation.current === request) {
        reading.current = false;
        wait(false);
      }
    }
  }
  useEffect(() => {
    void read();
    return () => {
      reading.current = false;
      generation.current++;
    };
  }, [p.id]);
  useEffect(() => {
    match(undefined);
    if (!details || details.shared || p.provider !== "onedrive") return;
    let live = true;
    void call<string | null>("online_match", {
      account: p.id,
      key: details.key,
    })
      .then((v) => {
        if (live) match(v);
      })
      .catch(() => {
        if (live) match(null);
      });
    return () => {
      live = false;
    };
  }, [p.id, details]);
  async function prepare(file: DriveFile) {
    if (busy || !file.removable) return;
    wait(true);
    warn("");
    tell("");
    try {
      const request = await call<Approval>("online_review", {
        account: p.id,
        key: file.key,
      });
      if (request.account !== p.id || request.file.key !== file.key)
        throw "changed";
      agree(false);
      report("");
      ask(request);
    } catch (e) {
      warn(connectionError(e));
    } finally {
      wait(false);
    }
  }
  async function trash() {
    if (!review || !agreed || job) return;
    const token = crypto.randomUUID();
    authorize(token);
    const title = tr("Удаление в облаке");
    const scoped: SourceLog = {
      provider: services[p.provider],
      id: p.id,
      action: "remote",
    };
    try {
      await call("online_trash", {
        account: p.id,
        ticket: review.ticket,
        job: token,
      });
      const ok = tr("Провайдер подтвердил удаление файла.");
      tell(ok);
      log(scoped, title, ok, [{ kind: "cloud", status: "ok", bytes: 0 }]);
      set(
        (old) =>
          old && {
            ...old,
            files: old.files.filter((f) => f.key !== review.file.key),
            count: old.count - 1,
          },
      );
      ask(undefined);
    } catch (e) {
      if (
        ["expired", "account", "forbidden", "changed", "unconfirmed"].includes(
          String(e),
        )
      )
        set(undefined);
      report(connectionError(e));
      if (String(e) !== "cancelled")
        log(scoped, title, connectionError(e), [
          {
            kind: "cloud",
            status: String(e) === "changed" ? "changed" : "unconfirmed",
            bytes: 0,
          },
        ]);
    } finally {
      authorize("");
    }
  }
  const rows = (page?.files ?? [])
    .filter((f) => f.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => {
      const alpha = a.name.localeCompare(b.name, locale(), { numeric: true });
      return (
        Number(b.folder) - Number(a.folder) ||
        (order === "size"
          ? (b.size ?? -1) - (a.size ?? -1)
          : order === "date"
            ? (Date.parse(b.modified || "") || 0) -
              (Date.parse(a.modified || "") || 0)
            : 0) ||
        alpha
      );
    });
  const service = services[p.provider];
  const close = () => {
    if (!job) ask(undefined);
  };
  const quota =
    p.used == null
      ? tr("Квота неизвестна")
      : p.total == null
        ? tr("Занято в облаке") + " " + size(p.used)
        : size(p.used) + tr(" из ") + size(p.total);
  return (
    <>
      <div className="tools onlineTools">
        <button className="soft" onClick={back}>
          {tr("Аккаунты")}
        </button>
        <div
          title={
            tr("Квота у провайдера на момент входа") + " " + date(p.checked)
          }
          className="readout"
        >
          <Cloud size={18} />
          {quota}
        </div>
        <label className="search">
          <Search size={16} />
          <input
            aria-label={tr("Поиск по загруженным именам")}
            placeholder={tr("Поиск")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <Select
          label={tr("Сортировка")}
          options={{
            name: tr("По имени"),
            size: tr("По размеру"),
            date: tr("По дате"),
          }}
          value={order}
          change={sort}
        />
        <button
          className="soft iconKey"
          aria-label={tr("Обновить список")}
          disabled={busy}
          onClick={() => read(page?.folder)}
        >
          <RefreshCw size={17} className={busy ? "spin" : ""} />
        </button>
      </div>
      {page?.trail.length ? (
        <div className="remoteTrail" aria-label={tr("Папка")}>
          <button
            className="link"
            disabled={busy || !page.folder}
            onClick={() => read()}
          >
            {service}
          </button>
          {page.trail.map(([key, label]) => (
            <button
              key={key}
              className="link"
              title={label}
              disabled={busy || key === page.folder}
              onClick={() => read(key)}
            >
              <ChevronRight size={15} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      ) : null}
      {error && (
        <small role="alert" className="warn">
          {error} <HelpLink />
        </small>
      )}
      {notice && <small role="status">{notice}</small>}
      <ScrollBox
        label={tr("Файлы в интернете")}
        key={JSON.stringify([page?.folder, order, query])}
      >
        {rows.length === 0 && (
          <div className="empty">
            {busy
              ? tr("Получаем сведения…")
              : error
                ? tr("Обновите список")
                : tr("Совпадений нет")}
          </div>
        )}
        {rows.map((f) => (
          <div key={f.key} className="line onlineRow">
            <TypeIcon row={f} />
            <button
              className="text launchDetail"
              title={f.name}
              disabled={busy}
              onClick={() => (f.folder ? read(f.key) : show(f))}
            >
              <b>{f.name}</b>
              <small>{f.shared ? tr("Общий доступ") : modified(f)}</small>
            </button>
            <b>
              {f.size != null ? size(f.size) : f.folder ? tr("Папка") : "—"}
            </b>
            {f.folder ? (
              <button
                className="plain onlineOpen"
                disabled={busy}
                aria-label={tr("Открыть") + " " + f.name}
                onClick={() => read(f.key)}
              >
                <ChevronRight size={17} />
              </button>
            ) : (
              <>
                <button
                  className="plain onlineInfo"
                  onClick={() => show(f)}
                  title={tr("Сведения")}
                  aria-label={tr("Сведения") + " " + f.name}
                >
                  <Info size={17} />
                </button>
                {f.removable && (
                  <button
                    className="plain"
                    aria-label={tr("Удалить везде") + " " + f.name}
                    disabled={busy}
                    title={tr("Удалить везде")}
                    onClick={() => prepare(f)}
                  >
                    <TrashRed size={17} />
                  </button>
                )}
              </>
            )}
          </div>
        ))}
        {page?.more &&
          !busy &&
          !pageFailed &&
          !review &&
          !details &&
          !job &&
          !error && (
            <ListEnd
              cursor={page.files.length}
              distance={160}
              onScrollOnly={!!query.trim()}
              load={() => void read(page.folder, true)}
            />
          )}
      </ScrollBox>
      {page && (
        <footer>
          <div>
            <b>
              {tr("Показано")} <span className="quantity">{rows.length}</span>
            </b>
            {!!page.skipped && (
              <small>
                {tr("Пропущено ")}
                {page.skipped}
              </small>
            )}
            {page.partial && <small>{tr("Неполный результат")}</small>}
            <small>{date(page.checked)}</small>
          </div>
          {busy && reading.current && rows.length > 0 && (
            <small role="status">{tr("Получаем сведения…")}</small>
          )}
          {page.more && pageFailed && (
            <button
              className="soft"
              disabled={busy}
              onClick={() => read(page.folder, true)}
            >
              {tr("Повторить")}
            </button>
          )}
        </footer>
      )}
      {details && (
        <Sheet title={tr("Сведения")} close={() => show(undefined)}>
          <h3 className="accountText">{details.name}</h3>
          <p className="accountText">
            {service} {p.label}
          </p>
          <div className="line">
            <small>{tr("Изменено")}</small>
            <b>{modified(details)}</b>
          </div>
          <div className="line">
            <small>{tr("Размер")}</small>
            <b>
              {details.size == null ? tr("Нет данных") : size(details.size)}
            </b>
          </div>
          {p.provider === "onedrive" && !details.shared && (
            <div className="line">
              <small>{tr("Сопоставление на ПК")}</small>
              <b>
                {local === undefined
                  ? tr("Получаем сведения…")
                  : local === null
                    ? tr("Не удалось подтвердить")
                    : local === "local"
                      ? tr("На этом ПК")
                      : local === "pinned"
                        ? tr("Закреплено")
                        : local === "online"
                          ? tr("Онлайн")
                          : tr("Есть в локальном списке")}
              </b>
            </div>
          )}
          <p>
            {tr(
              "Показаны только сведения провайдера. Содержимое файла не скачивалось.",
            )}
          </p>
          {!details.removable && (
            <p>
              {tr(
                "Общие объекты и записи без подтверждения версии защищены от удаления.",
              )}
            </p>
          )}
        </Sheet>
      )}
      {review && (
        <Sheet
          title={tr("Удалить файл на всех устройствах?")}
          close={close}
          busy={!!job}
          wide
          actions={
            result ? undefined : job ? (
              <button
                className="soft"
                onClick={() =>
                  void call("online_cancel", { job }).catch(() => {})
                }
              >
                {tr("Отменить вход")}
              </button>
            ) : (
              <>
                <button className="soft" onClick={close}>
                  {tr("Отмена")}
                </button>
                <button
                  className="soft danger"
                  disabled={!agreed}
                  onClick={trash}
                >
                  {tr("Удалить везде")}
                </button>
              </>
            )
          }
        >
          <p className="accountText">
            {service} {p.label}
          </p>
          <h3 className="accountText">{review.file.name}</h3>
          {result ? (
            <p className="warn" role="alert">
              {result}
            </p>
          ) : job ? (
            <p role="status">
              {tr(
                "Подтвердите тот же аккаунт в браузере. После подтверждения запрос будет отправлен провайдеру.",
              )}
            </p>
          ) : (
            <>
              <p>
                {p.provider === "dropbox"
                  ? tr(
                      "Файл исчезнет из Dropbox и со всех синхронизированных устройств. Восстановление зависит от срока хранения удалённых файлов вашего тарифа.",
                    )
                  : tr(
                      "Оригинал попадёт в корзину провайдера. Изменение распространится на синхронизированные устройства. Возможность восстановления зависит от правил аккаунта.",
                    )}
              </p>
              <p>
                {p.provider === "google"
                  ? tr(
                      "Google запросит полный доступ к Диску. Одноразовый сеанс нужен для проверки и перемещения только этого файла в корзину.",
                    )
                  : tr(
                      "Потребуется отдельный вход с правами изменения файлов. Приложение использует их только для этой операции.",
                    )}
              </p>
              <label className="reviewConsent">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => agree(e.target.checked)}
                />
                {tr("Удалить облачный оригинал и синхронизированные копии")}
              </label>
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
export function AccountPage({
  mail,
  log,
  mailbox,
}: {
  mail: boolean;
  log: LogRemote;
  mailbox?: (p: Profile, back: () => void) => ReactNode;
}) {
  const [current, focus] = useState<Profile>();
  const back = () => focus(undefined);
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(back, Math.max(0, current.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [current]);
  return (
    <>
      <header>
        <Gem name={mail ? "mail" : "cloud"} />
        <div className="headingText">
          <h2>
            {current
              ? services[current.provider]
              : mail
                ? "Gmail"
                : tr("Облако через интернет")}
          </h2>
          <p title={current?.label}>
            {current ? current.label : tr("Доступ на время сеанса")}
          </p>
        </div>
      </header>
      {current ? (
        mail ? (
          mailbox?.(current, back)
        ) : (
          <Drive key={current.id} account={current} back={back} log={log} />
        )
      ) : (
        <Accounts mail={mail} open={focus} />
      )}
    </>
  );
}
export default AccountPage;
