import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronRight,
  ChevronLeft,
  Folder,
  FolderOpen,
  File,
  LockKeyhole,
  Search,
  RefreshCw,
  Trash2,
  X,
  Monitor,
  Layers,
  Cpu,
  Check,
  HardDrive,
  ScanSearch,
} from "lucide-react";
import { call, size, sum, type Outcome, type Info } from "./api";
import { Select, ScrollBox } from "./Controls";
import { Gem } from "./Scene";
import "./workspace.css";

type Row = {
  id: number;
  name: string;
  files: number;
  bytes: number;
  skipped: number;
  folder: boolean;
};
export type DiskPage = {
  token: string;
  path: string;
  trail: Row[];
  current: Row;
  top: Row[];
  rows: Row[];
  matches: number;
};
type Lost = {
  id: string;
  app: string;
  path: string;
  size: number;
  modified: number;
  reason: string;
};
type Found = { files: Lost[]; skipped: number; limited: boolean };
type Login = {
  id: string;
  name: string;
  location: string;
  source: string;
  editable: boolean;
  enabled: boolean | null;
};
type Task = {
  id: string;
  pid: number;
  name: string;
  path: string;
  size: number | null;
  cpu: number | null;
  closable: boolean;
};
type Progress = [number, string];
type Common = {
  notify: (msg: unknown) => void;
  record: (
    title: string,
    detail: string,
    bytes?: number,
    files?: number,
  ) => void;
};
const colors = [
  "#4cb1ff",
  "#a38bff",
  "#39d7bd",
  "#ffac5c",
  "#ed83bf",
  "#f8d26c",
  "#7992b8",
];
const num = (n: number) => n.toLocaleString("ru");
function Find({
  query,
  change,
  hint,
}: {
  query: string;
  change: (q: string) => void;
  hint: string;
}) {
  return (
    <label className="search">
      <Search size={16} />
      <input
        aria-label={hint}
        placeholder={hint}
        value={query}
        onChange={(e) => change(e.target.value)}
      />
      {query && (
        <button aria-label="Очистить поиск" onClick={() => change("")}>
          <X size={16} />
        </button>
      )}
    </label>
  );
}
function Confirm({
  title,
  action,
  accept,
  cancel,
  children,
}: {
  title: string;
  action: string;
  accept: () => void;
  cancel: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog aria-label={title} ref={ref} onCancel={cancel}>
      <h2>{title}</h2>
      {children}
      <div className="buttons">
        <button autoFocus className="soft" onClick={cancel}>
          Отмена
        </button>
        <button className="soft danger" onClick={accept}>
          {action}
        </button>
      </div>
    </dialog>
  );
}
function Working({ progress, title }: { progress: Progress; title: string }) {
  return (
    <div className="empty analysisProgress" role="status">
      <ScanSearch />
      <h3>{title}</h3>
      <span>Проверено файлов · {num(progress[0])}</span>
      <small>{progress[1] || "Подготовка…"}</small>
      <div className="sweep" />
      <button className="soft" onClick={() => call("stop")}>
        Остановить
      </button>
    </div>
  );
}

export function DiskView({
  sys,
  snapshot,
  save,
  progress,
  lock,
  notify,
  record,
  clearProgress,
  openFiles,
}: Common & {
  sys?: Info;
  snapshot?: DiskPage;
  save: (v: DiskPage) => void;
  lock: (v: boolean) => void;
  progress: Progress;
  clearProgress: () => void;
  openFiles: () => void;
}) {
  const [page, setPage] = useState(snapshot);
  const [query, search] = useState("");
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const seq = useRef(0);
  const targetFolder = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const mounted = useRef(false);
  async function scan() {
    clearTimeout(searchTimer.current);
    seq.current++;
    setLoading(false);
    clearProgress();
    lock(true);
    setScanning(true);
    setError("");
    search("");
    try {
      const data = await call<DiskPage>("analyze_disk");
      targetFolder.current = data.current.id;
      setPage(data);
      save(data);
      record(
        "Анализ диска",
        data.path + " · " + num(data.current.files) + " файлов",
      );
    } catch (e) {
      if (page) notify(e);
      else setError(String(e));
    } finally {
      setScanning(false);
      lock(false);
    }
  }
  useEffect(() => {
    if (!mounted.current && !snapshot) void scan();
    mounted.current = true;
  }, []);
  async function browse(id: number, q = "", append = false) {
    if (!page) return;
    const serial = ++seq.current;
    setLoading(true);
    try {
      const data = await call<DiskPage>("disk_page", {
        token: page.token,
        id,
        query: q,
        offset: append ? page.rows.length : 0,
      });
      if (serial !== seq.current) return;
      targetFolder.current = data.current.id;
      setPage(append ? { ...data, rows: page.rows.concat(data.rows) } : data);
    } catch (e) {
      if (serial === seq.current) {
        targetFolder.current = page.current.id;
        notify(e);
      }
    } finally {
      if (serial === seq.current) setLoading(false);
    }
  }
  useEffect(
    () => () => {
      clearTimeout(searchTimer.current);
      seq.current++;
    },
    [],
  );
  function changeQuery(value: string) {
    search(value);
    clearTimeout(searchTimer.current);
    seq.current++;
    if (page)
      searchTimer.current = setTimeout(
        () => void browse(targetFolder.current, value),
        160,
      );
  }
  const open = (id: number) => {
    clearTimeout(searchTimer.current);
    targetFolder.current = id;
    search("");
    void browse(id);
  };
  const drive = sys?.disk?.slice(0, 2) || "Windows";
  const title = (
    <header>
      <Gem name="space" />
      <div className="headingText">
        <h2>Анализ диска</h2>
        <p>
          Системный том {drive}
          {sys?.total
            ? " · Свободно " + size(sys.free) + " из " + size(sys.total)
            : ""}
        </p>
      </div>
      {!scanning && (
        <button className="soft" onClick={scan}>
          <RefreshCw size={16} />
          Проверить снова
        </button>
      )}
    </header>
  );
  if (scanning || !page)
    return (
      <>
        {title}
        {error ? (
          <div className="empty">{error}</div>
        ) : (
          <Working title="Анализируем весь том" progress={progress} />
        )}
      </>
    );
  const { current, trail, top, rows } = page;
  const more = rows.length < page.matches;
  const other = current.bytes - top.reduce((n, r) => n + r.bytes, 0);
  const chart =
    other > 0
      ? [...top, { id: -1, name: "Остальное", bytes: other, folder: false }]
      : top;
  let offset = 0;
  const show = (id: number) =>
    call("disk_show", { token: page.token, id }).catch(notify);
  return (
    <>
      {title}
      <div className="driveView">
        <div className="donut">
          <svg viewBox="0 0 220 220">
            <circle
              r={90}
              cx={110}
              cy={110}
              fill="none"
              stroke="var(--rule)"
              strokeWidth={26}
            />
            {chart.map((r, j) => {
              const fraction = current.bytes
                  ? (100 * r.bytes) / current.bytes
                  : 0,
                at = offset;
              offset += fraction;
              return fraction > 0 ? (
                <circle
                  key={r.id}
                  r={90}
                  cx={110}
                  cy={110}
                  fill="none"
                  pathLength={100}
                  stroke={colors[j]}
                  strokeWidth={27}
                  strokeDasharray={Math.max(0.05, fraction - 0.38) + " 100"}
                  strokeDashoffset={-at}
                  onClick={() => r.folder && open(r.id)}
                  style={{ cursor: r.folder ? "pointer" : "default" }}
                >
                  <title>
                    {r.name} · {size(r.bytes)}
                  </title>
                </circle>
              ) : null;
            })}
          </svg>
          <div>
            <strong>{size(current.bytes)}</strong>
            <small>{num(current.files)} файлов</small>
          </div>
        </div>
        <div className="driveLegend">
          {chart.map((r, i) => (
            <button
              key={r.id}
              className="keyRow"
              disabled={!r.folder}
              onClick={() => open(r.id)}
            >
              <i style={{ background: colors[i] }} />
              <span>{r.name}</span>
              <b>{size(r.bytes)}</b>
              {r.folder && <ChevronRight size={14} />}
            </button>
          ))}
        </div>
      </div>
      <div className="tools pathTools">
        <button
          className="plain"
          aria-label="На уровень выше"
          disabled={trail.length === 1}
          onClick={() => open(trail[trail.length - 2].id)}
        >
          <ChevronLeft size={19} />
        </button>
        <div className="crumbs" title={page.path}>
          {trail
            .filter((_, i) => !i || i >= trail.length - 2)
            .map((part, i) => (
              <button key={part.id} onClick={() => open(part.id)}>
                {i === 1 && trail.length > 3 ? "… / " : ""}
                {part.name}
              </button>
            ))}
        </div>
        <button
          className="plain"
          title="Открыть в Проводнике"
          aria-label="Открыть в Проводнике"
          onClick={() => show(current.id)}
        >
          <FolderOpen size={18} />
        </button>
        <Find query={query} change={changeQuery} hint="Поиск в папке" />
      </div>
      <ScrollBox label="Содержимое папки" key={page.path + query}>
        {rows.map((r) => (
          <button
            key={r.id}
            className="line driveRow"
            title={r.name}
            onClick={() => (r.folder ? open(r.id) : show(r.id))}
          >
            {r.folder ? <Folder size={19} /> : <File size={19} />}
            <span>{r.name}</span>
            {r.skipped > 0 && <small>Пропущено: {num(r.skipped)}</small>}
            <div className="bar">
              <i
                style={{ width: (100 * r.bytes) / (current.bytes || 1) + "%" }}
              />
            </div>
            <b>{size(r.bytes)}</b>
            {r.folder ? <ChevronRight size={16} /> : <FolderOpen size={16} />}
          </button>
        ))}
        {!rows.length && (
          <div className="empty">
            {loading
              ? "Поиск…"
              : query
                ? "Нет совпадений"
                : "Нет доступных файлов"}
          </div>
        )}
        {more && (
          <button
            className="soft"
            disabled={loading}
            onClick={() => browse(current.id, query, true)}
          >
            Ещё · {rows.length} из {num(page.matches)}
          </button>
        )}
      </ScrollBox>
      <div className="diskNotice">
        <small>
          Размер по файлам · Пропущено объектов: {num(current.skipped)}.
          Системные папки только для просмотра.
        </small>
        <button className="link" onClick={openFiles}>
          Мои файлы
          <ChevronRight size={16} />
        </button>
      </div>
    </>
  );
}

export function Remnants({
  lock,
  clearProgress,
  progress,
  record,
  notify,
  refresh,
}: Common & {
  lock: (v: boolean) => void;
  progress: Progress;
  clearProgress: () => void;
  refresh: () => void;
}) {
  const [data, setData] = useState<Found>();
  const [selected, select] = useState(new Set<string>());
  const [query, setQuery] = useState("");
  const [waiting, setWaiting] = useState("");
  const [confirm, ask] = useState(false);
  const [limit, setLimit] = useState(80);
  const files = data?.files || [];
  const picked = files.filter((i) => selected.has(i.id));
  const matches = files.filter((f) =>
    (f.app + " " + f.path).toLowerCase().includes(query.toLowerCase()),
  );
  async function check(remove = false) {
    ask(false);
    lock(true);
    clearProgress();
    setWaiting(
      remove
        ? "Повторно проверяем связи перед удалением"
        : "Ищем следы удалённых программ",
    );
    try {
      if (!remove) {
        const result = await call<Found>("find_remnants");
        setData(result);
        record("Потеряшки", "Найдено файлов: " + num(result.files.length));
      } else {
        const result = await call<Outcome>("delete_remnants", {
          ids: [...selected],
        });
        const done = new Set(result.success);
        const bytes = sum(picked.filter((f) => done.has(f.id)));
        const detail =
          "Удалено: " +
          done.size +
          " · " +
          size(bytes) +
          (result.failed ? " · Пропущено: " + result.failed : "");
        setData({ ...data!, files: files.filter((f) => !done.has(f.id)) });
        record("Удаление потеряшек", detail, bytes, done.size);
        notify(detail);
        refresh();
      }
      select(new Set());
      setLimit(80);
    } catch (e) {
      notify(e);
    } finally {
      lock(false);
      setWaiting("");
    }
  }
  if (waiting) return <Working title={waiting} progress={progress} />;
  return (
    <>
      <div className="tools">
        <b>Потеряшки{data ? " · " + num(files.length) : ""}</b>
        {data && <Find query={query} change={setQuery} hint="Поиск по пути" />}
        <button className="soft accent" onClick={() => check()}>
          <ScanSearch size={16} />
          {data ? "Проверить снова" : "Начать поиск"}
        </button>
      </div>
      <small>
        Кэши, журналы и дампы старше 30 дней. Связь с программой определяется по
        косвенным признакам. Сверьте пути.
      </small>
      {data && (data.skipped > 0 || data.limited) && (
        <small className="warn">
          {data.limited ? "Достигнут лимит. " : ""}Пропущено: {data.skipped}
        </small>
      )}
      <ScrollBox label="Потеряшки">
        {!matches.length && (
          <div className="empty">
            <ScanSearch />
            {!data
              ? "Запустите поиск остатков удалённых программ"
              : query
                ? "Нет совпадений"
                : "Подходящих файлов не найдено"}
          </div>
        )}
        {matches.slice(0, limit).map((f) => (
          <label key={f.id} className="line orphan">
            <input
              type="checkbox"
              checked={selected.has(f.id)}
              onChange={() => {
                const s = new Set(selected);
                if (s.has(f.id)) s.delete(f.id);
                else s.add(f.id);
                select(s);
              }}
            />
            <span className="text">
              <b>
                {f.app} · {new Date(f.modified / 1e6).toLocaleDateString("ru")}
              </b>
              <small>{f.path}</small>
              <small>{f.reason}</small>
            </span>
            <b>{size(f.size)}</b>
          </label>
        ))}
        {matches.length > limit && (
          <button className="soft" onClick={() => setLimit(limit + 80)}>
            Показать ещё
          </button>
        )}
      </ScrollBox>
      {files.length > 0 && (
        <footer>
          <b>
            Выбрано: {picked.length} · {size(sum(picked))}
          </b>
          <button
            disabled={!picked.length}
            className="soft danger"
            onClick={() => ask(true)}
          >
            <Trash2 size={16} />
            Удалить
          </button>
        </footer>
      )}
      {confirm && (
        <Confirm
          title="Удалить потеряшки?"
          action="Удалить навсегда"
          cancel={() => ask(false)}
          accept={() => check(true)}
        >
          <p>
            После повторной проверки выбранные файлы будут удалены без корзины.
            Отменить удаление нельзя.
          </p>
          <div className="review">
            {picked.map((f) => (
              <small key={f.id}>{f.path}</small>
            ))}
          </div>
        </Confirm>
      )}
    </>
  );
}

export type Mode = "overview" | "startup" | "task";
export function Performance({
  mode,
  open,
  record,
  notify,
  refresh,
}: Common & { mode: Mode; open: (m: Mode) => void; refresh: () => void }) {
  const [tasks, setTasks] = useState<Task[]>([]),
    [entries, setEntries] = useState<Login[]>([]);
  const [query, search] = useState(""),
    [sort, order] = useState("ram");
  const [pending, ask] = useState<{
    title: string;
    caption: string;
    info: string;
    act: () => Promise<void>;
  }>();
  const [working, lock] = useState(false),
    [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const loading = useRef(false);
  async function read() {
    if (loading.current) return;
    loading.current = true;
    try {
      if (mode === "startup") setEntries(await call<Login[]>("startup_list"));
      else setTasks(await call<Task[]>("task_list"));
      setError("");
      setReady(true);
    } catch (e) {
      setError(String(e));
    } finally {
      loading.current = false;
    }
  }
  useEffect(() => {
    read();
    if (mode === "task") {
      const i = setInterval(() => {
        if (!document.hidden) void read();
      }, 3000);
      return () => clearInterval(i);
    }
  }, [mode]);
  const found = (text: string) =>
    text.toLowerCase().includes(query.trim().toLowerCase());
  const matching = tasks
    .filter((t) => found(t.name + " " + t.pid + " " + t.path))
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "cpu"
          ? (b.cpu ?? -1) - (a.cpu ?? -1)
          : (b.size ?? -1) - (a.size ?? -1),
    );
  function login(e: Login, action: string) {
    const remove = action === "remove",
      verb = remove ? "Убрать" : action === "enable" ? "Включить" : "Отключить";
    ask({
      title: verb + " «" + e.name + "»?",
      caption: remove ? "Убрать из автозагрузки" : verb,
      info: remove
        ? "Будет удалена только запись запуска или ярлык. Сама программа останется на компьютере. Отменить удаление записи нельзя."
        : "Изменение вступит в силу при следующем входе в Windows.",
      act: async () => {
        await call("startup_change", { id: e.id, action });
        record("Автозагрузка", e.name + " · " + verb);
        refresh();
        await read();
      },
    });
  }
  function closeTask(t: Task) {
    ask({
      title: "Закрыть " + t.name + "?",
      caption: "Закрыть приложение",
      info:
        "PID " +
        t.pid +
        " · Окна программы получат запрос на закрытие. Сохраните изменения перед продолжением.",
      act: async () => {
        await call("task_close", { id: t.id });
        notify("Запрос на закрытие отправлен");
        await read();
      },
    });
  }
  const visible = entries.filter((e) =>
    found(e.name + " " + e.source + " " + e.location),
  );
  return (
    <>
      <div className="tabs">
        {(
          [
            ["overview", "Обзор"],
            ["startup", "Автозагрузка"],
            ["task", "Диспетчер задач"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            className={mode === m ? "on" : ""}
            onClick={() => open(m)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="tools">
        <b>
          {mode === "startup"
            ? "Записи входа · " + visible.length
            : "Процессы · " + matching.length}
        </b>
        <Find
          query={query}
          change={search}
          hint={mode === "task" ? "Имя или PID" : "Найти запись"}
        />
        {mode === "task" && (
          <Select
            label="Сортировка"
            value={sort}
            change={order}
            options={{
              ram: "По памяти",
              cpu: "По процессору",
              name: "По имени",
            }}
          />
        )}
        <button className="plain" aria-label="Обновить список" onClick={read}>
          <RefreshCw size={17} />
        </button>
      </div>
      {error && <p className="warn">{error}</p>}
      <ScrollBox label={mode === "startup" ? "Записи входа" : "Процессы"}>
        {!ready && !error && (
          <div className="empty">Читаем данные Windows…</div>
        )}
        {ready && !(mode === "startup" ? visible.length : matching.length) && (
          <div className="empty">Нет записей</div>
        )}
        {mode === "startup"
          ? visible.map((e) => (
              <div key={e.id} className="line loginRow">
                <Layers size={20} />
                <div className="text">
                  <b>{e.name}</b>
                  <small title={e.location}>
                    {e.source} · {e.location}
                  </small>
                </div>
                <small>
                  {e.enabled === null
                    ? "Неизвестно"
                    : e.enabled
                      ? "Включено"
                      : "Отключено"}
                </small>
                {e.editable ? (
                  <>
                    <button
                      disabled={working}
                      className="soft"
                      onClick={() => login(e, e.enabled ? "disable" : "enable")}
                    >
                      {e.enabled ? "Отключить" : "Включить"}
                    </button>
                    <button
                      className="plain"
                      disabled={working}
                      aria-label={"Убрать " + e.name}
                      title="Убрать из автозагрузки"
                      onClick={() => login(e, "remove")}
                    >
                      <Trash2 size={17} />
                    </button>
                  </>
                ) : (
                  <span className="readonly">
                    <LockKeyhole size={15} />
                    Только чтение
                  </span>
                )}
              </div>
            ))
          : matching.map((t) => (
              <div key={t.id} className="line taskRow">
                <Monitor size={18} />
                <div className="text">
                  <b title={t.path}>{t.name}</b>
                  <small>PID {t.pid}</small>
                </div>
                <small>
                  <Cpu size={15} />
                  {t.cpu === null
                    ? "—"
                    : t.cpu.toLocaleString("ru", { maximumFractionDigits: 1 }) +
                      "%"}
                </small>
                <b>{t.size === null ? "—" : size(t.size)}</b>
                {t.closable ? (
                  <button className="soft" onClick={() => closeTask(t)}>
                    Закрыть
                  </button>
                ) : (
                  <span
                    className="readonly"
                    title="Системный процесс или нет доступного окна"
                  >
                    <LockKeyhole size={16} />
                  </span>
                )}
              </div>
            ))}
      </ScrollBox>
      <small>
        {mode === "startup"
          ? "Личные записи Run и ярлыки. Общие и защищённые записи доступны только для просмотра."
          : "Обновление каждые 3 секунды. Закрыть можно свои приложения с окнами."}
      </small>
      {pending && (
        <Confirm
          title={pending.title}
          cancel={() => ask(undefined)}
          action={pending.caption}
          accept={async () => {
            ask(undefined);
            lock(true);
            try {
              await pending.act();
            } catch (e) {
              notify(e);
              await read();
            } finally {
              lock(false);
            }
          }}
        >
          <p>{pending.info}</p>
        </Confirm>
      )}
    </>
  );
}
