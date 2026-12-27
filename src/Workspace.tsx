import { Protections, covers } from "./Safety";
import { FileTree, ReviewTree, type Leftover as Lost } from "./FileTree";
import { tr, locale } from "./i18n";
import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ChevronRight,
  Copy,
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

import { Lens } from "./Lens";
import type { DiskPage } from "./lensModel";
export type { DiskPage } from "./lensModel";
type Found = {
  files: Lost[];
  excluded: { path: string; reason: string }[];
  skipped: number;
  limited: boolean;
};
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
const num = (n: number) => n.toLocaleString(locale());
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
        <button aria-label={tr("Очистить поиск")} onClick={() => change("")}>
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
          {tr("Отмена")}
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
      <span>
        {tr("Проверено файлов · ")}
        {num(progress[0])}
      </span>
      <small>{progress[1] || tr("Подготовка…")}</small>
      <div className="sweep" />
      <button className="soft" onClick={() => call("stop")}>
        {tr("Остановить")}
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
  onDiskChanged,
  motion,
}: Common & {
  sys?: Info;
  snapshot?: DiskPage;
  save: (v: DiskPage) => void;
  lock: (v: boolean) => void;
  progress: Progress;
  clearProgress: () => void;
  openFiles: () => void;
  onDiskChanged: () => void;
  motion: boolean;
}) {
  const [page, setPage] = useState(snapshot);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  async function scan() {
    clearProgress();
    lock(true);
    setScanning(true);
    setError("");
    try {
      const data = await call<DiskPage>("analyze_disk");
      setPage(data);
      save(data);
      record(
        tr("Анализ диска"),
        data.path + " · " + num(data.current.files) + tr(" файлов"),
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
  const drive = sys?.disk?.slice(0, 2) || "Windows";
  const title = (
    <header>
      <Gem name="space" />
      <div className="headingText">
        <h2>{tr("Анализ диска")}</h2>
        <p>
          {tr("Системный том ")}
          {drive}
          {sys?.total
            ? tr(" · Свободно ") + size(sys.free) + tr(" из ") + size(sys.total)
            : ""}
        </p>
      </div>
      {!scanning && (
        <button className="soft" onClick={scan}>
          <RefreshCw size={16} />
          {tr("Проверить снова")}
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
          <Working title={tr("Анализируем весь том")} progress={progress} />
        )}
      </>
    );
  return (
    <>
      {title}
      <Lens
        key={page.token}
        root={page}
        sys={sys}
        notify={notify}
        motion={motion}
        read={(id, query, offset) =>
          call<DiskPage>("disk_page", { token: page.token, id, query, offset })
        }
        reveal={(row) =>
          call("disk_show", { token: page.token, id: row.id }).catch(notify)
        }
        onDeleted={(result) => {
          setPage(result.root);
          save(result.root);
          const detail =
            tr("Удалено файлов: ") +
            num(result.files) +
            tr(" · Папок: ") +
            num(result.folders) +
            " · " +
            size(result.bytes);
          if (result.files || result.folders) {
            onDiskChanged();
            record(tr("Удаление с диска"), detail, result.bytes, result.files);
          }
          notify(result.error ? detail + " · " + tr(result.error) : detail);
        }}
        footer={
          <div className="diskNotice">
            <small>
              {tr(
                "ПКМ или ⋯ — действия с объектом. Delete — перейти к удалению.",
              )}
            </small>
            <button className="link" onClick={openFiles}>
              {tr("Мои файлы")}
              <ChevronRight size={16} />
            </button>
          </div>
        }
      />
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
  const [age, setAge] = useState(30);
  const [excluded, showExcluded] = useState(false);
  const [selected, select] = useState(new Set<string>());
  const [query, setQuery] = useState("");
  const [waiting, setWaiting] = useState("");
  const [confirm, ask] = useState(false);
  const [limit, setLimit] = useState(80);
  const { rules } = useContext(Protections);
  const files = useMemo(
    () => (data?.files || []).filter((f) => !covers(rules, f.path)),
    [data, rules],
  );
  const allPicked = files.filter((i) => selected.has(i.id));
  const [onlySelected, viewSelected] = useState(false);
  const terms = query.trim().toLowerCase().split(/\s+/);
  const includes = (path: string) =>
    terms.every((word) => path.toLowerCase().includes(word));
  const matches = useMemo(
    () =>
      files.filter(
        (f) =>
          (!onlySelected || selected.has(f.id)) &&
          includes(f.app + " " + f.path),
      ),
    [files, query, onlySelected, onlySelected ? selected : null],
  );
  const picked = matches.filter((i) => selected.has(i.id));
  const hidden = (data?.excluded ?? []).filter((f) =>
    includes(f.path + " " + tr(f.reason)),
  );
  const showingExcluded =
    data &&
    (excluded || (!matches.length && hidden.length > 0 && !!query.trim()));
  const count = showingExcluded ? hidden.length : matches.length;
  async function check(remove = false) {
    ask(false);
    lock(true);
    clearProgress();
    setWaiting(
      remove
        ? tr("Повторно проверяем связи перед удалением")
        : tr("Ищем следы удалённых программ"),
    );
    try {
      if (!remove) {
        const result = await call<Found>("find_remnants", { days: age });
        showExcluded(false);
        setData(result);
        record(
          tr("Потеряшки"),
          tr("Найдено файлов: ") + num(result.files.length),
        );
      } else {
        const result = await call<Outcome & { folders: number }>(
          "delete_remnants",
          {
            ids: picked.map((f) => f.id),
          },
        );
        const done = new Set(result.success);
        const bytes = sum(picked.filter((f) => done.has(f.id)));
        const detail =
          tr("Удалено: ") +
          done.size +
          " · " +
          size(bytes) +
          (result.folders ? tr(" · Папок: ") + num(result.folders) : "") +
          (result.failed ? tr(" · Пропущено: ") + result.failed : "");
        setData({ ...data!, files: files.filter((f) => !done.has(f.id)) });
        record(tr("Удаление потеряшек"), detail, bytes, done.size);
        notify(detail);
        select(
          new Set(allPicked.filter((i) => !done.has(i.id)).map((i) => i.id)),
        );
        refresh();
      }
      viewSelected(false);
      if (!remove) select(new Set());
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
      <div className="tools lostTools">
        <Select
          label={tr("Возраст потеряшек")}
          value={String(age)}
          change={(value) => {
            if (+value === age) return;
            viewSelected(false);
            setAge(+value);
            setData(undefined);
            select(new Set());
            setLimit(80);
            showExcluded(false);
          }}
          options={{
            1: tr("От 1 дня"),
            7: tr("От 7 дней"),
            30: tr("От 30 дней"),
            90: tr("От 90 дней"),
          }}
        />
        {data && (
          <Find
            query={query}
            change={(s) => {
              viewSelected(false);
              setQuery(s);
              setLimit(80);
              showExcluded(false);
            }}
            hint={tr("Программа или путь")}
          />
        )}
        <button className="soft accent" onClick={() => check()}>
          <ScanSearch size={16} />
          {data ? tr("Проверить снова") : tr("Начать поиск")}
        </button>
      </div>
      {data ? (
        <div className="lostViews">
          <button
            aria-pressed={!showingExcluded}
            onClick={() => {
              showExcluded(false);
              setLimit(80);
            }}
            disabled={!matches.length && !!hidden.length && !!query.trim()}
          >
            {tr("Файлы")} · {num(matches.length)}
          </button>
          <button
            aria-pressed={!!showingExcluded}
            onClick={() => {
              showExcluded(true);
              setLimit(80);
            }}
          >
            <LockKeyhole size={14} />
            {tr("Исключённые папки")} · {num(hidden.length)}
          </button>
          <small>
            {showingExcluded
              ? tr("Только для просмотра")
              : query.trim()
                ? tr("Выбор ветки только по совпадениям")
                : tr("Галочка выбирает всю ветку")}
          </small>
        </div>
      ) : (
        <small>
          {tr(
            "Ищем кэш, журналы и дампы в AppData. Сверяем EXE, процессы, установки, пакеты Windows, службы и автозагрузку. Сохранения и профили защищены.",
          )}
        </small>
      )}
      {data && (data.skipped > 0 || data.limited) && (
        <small className="warn">
          {data.limited ? tr("Достигнут лимит. ") : ""}
          {tr("Пропущено: ")}
          {data.skipped}
        </small>
      )}
      <ScrollBox label={tr("Потеряшки")} key={String(showingExcluded) + query}>
        {!count && (
          <div className="empty">
            <ScanSearch />
            {!data
              ? tr("Запустите поиск остатков удалённых программ")
              : query
                ? tr("Нет совпадений")
                : tr("Подходящих файлов не найдено")}
          </div>
        )}
        {showingExcluded ? (
          hidden.slice(0, limit).map((f) => (
            <div key={f.path} className="line excludedFolder">
              <LockKeyhole size={18} />
              <span className="text">
                <b>{f.path.split(/[\\/]/).at(-1)}</b>
                <small title={f.path}>{f.path}</small>
                <small>{tr(f.reason)}</small>
              </span>
              <button
                className="plain"
                title={tr("Скопировать путь")}
                aria-label={tr("Скопировать путь") + " · " + f.path}
                onClick={() =>
                  navigator.clipboard
                    .writeText(f.path)
                    .then(() => notify(tr("Путь скопирован")))
                    .catch(() => notify(tr("Не удалось скопировать путь")))
                }
              >
                <Copy size={17} />
              </button>
            </div>
          ))
        ) : (
          <FileTree
            files={matches}
            selected={selected}
            searching={!!query.trim()}
            mark={(items, value) => {
              select((prev) => {
                const next = new Set(prev);
                for (const file of items) {
                  if (value) next.add(file.id);
                  else next.delete(file.id);
                }
                return next;
              });
            }}
          />
        )}
        {showingExcluded && count > limit && (
          <button className="soft" onClick={() => setLimit(limit + 80)}>
            {tr("Показать ещё")}
          </button>
        )}
      </ScrollBox>
      {files.length > 0 && !showingExcluded && (
        <footer>
          <b>
            {tr("Выбрано: ")}
            {picked.length} · {size(sum(picked))}
          </b>
          {onlySelected ? (
            <button className="link" onClick={() => viewSelected(false)}>
              {tr("К списку")}
            </button>
          ) : (
            allPicked.length > 0 && (
              <button
                className="link"
                onClick={() => {
                  setQuery("");
                  viewSelected(true);
                }}
              >
                {tr("Все выбранные")} ({allPicked.length})
              </button>
            )
          )}
          {allPicked.length > 0 && (
            <button
              className="link"
              onClick={() => {
                viewSelected(false);
                select(new Set());
              }}
            >
              {tr("Снять выбор")}
            </button>
          )}
          <button
            disabled={!picked.length || !matches.length}
            className="soft danger"
            onClick={() => ask(true)}
          >
            <Trash2 size={16} />
            {tr("Удалить")}
          </button>
        </footer>
      )}
      {confirm && (
        <Confirm
          title={tr("Удалить потеряшки?")}
          action={tr("Удалить навсегда")}
          cancel={() => ask(false)}
          accept={() => check(true)}
        >
          <p>
            {tr(
              "После повторной проверки выбранные файлы будут удалены без корзины. Отменить удаление нельзя.",
            )}
          </p>
          <b>
            {tr("Выбрано: ")}
            {num(picked.length)} · {size(sum(picked))}
          </b>
          <p>
            {tr(
              "Опустевшие папки приложения тоже будут удалены. Сохранения и другие файлы вне списка останутся на месте.",
            )}
          </p>
          {picked.some((f) => f.keep_root) && (
            <small className="warn">
              {tr("Часть данных останется в папке")}
            </small>
          )}
          {picked.some((f) => !includes(f.app + " " + f.path)) && (
            <p className="warn">
              {tr("Есть выбранные файлы за пределами фильтра.")}
            </p>
          )}
          <ReviewTree files={picked} />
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
      verb = remove
        ? tr("Убрать")
        : action === "enable"
          ? tr("Включить")
          : tr("Отключить");
    ask({
      title: verb + " «" + e.name + "»?",
      caption: remove ? tr("Убрать из автозагрузки") : verb,
      info: remove
        ? tr(
            "Будет удалена только запись запуска или ярлык. Сама программа останется на компьютере. Отменить удаление записи нельзя.",
          )
        : tr("Изменение вступит в силу при следующем входе в Windows."),
      act: async () => {
        await call("startup_change", { id: e.id, action });
        record(tr("Автозагрузка"), e.name + " · " + verb);
        refresh();
        await read();
      },
    });
  }
  function closeTask(t: Task) {
    ask({
      title: tr("Закрыть ") + t.name + "?",
      caption: tr("Закрыть приложение"),
      info:
        "PID " +
        t.pid +
        tr(
          " · Окна программы получат запрос на закрытие. Сохраните изменения перед продолжением.",
        ),
      act: async () => {
        await call("task_close", { id: t.id });
        notify(tr("Запрос на закрытие отправлен"));
        await read();
      },
    });
  }
  const visible = entries.filter((e) =>
    found(e.name + " " + tr(e.source) + " " + e.location),
  );
  return (
    <>
      <div className="tabs">
        {(
          [
            ["overview", tr("Обзор")],
            ["startup", tr("Автозагрузка")],
            ["task", tr("Диспетчер задач")],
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
            ? tr("Записи входа · ") + visible.length
            : tr("Процессы · ") + matching.length}
        </b>
        <Find
          query={query}
          change={search}
          hint={mode === "task" ? tr("Имя или PID") : tr("Найти запись")}
        />
        {mode === "task" && (
          <Select
            label={tr("Сортировка")}
            value={sort}
            change={order}
            options={{
              ram: tr("По памяти"),
              cpu: tr("По процессору"),
              name: tr("По имени"),
            }}
          />
        )}
        <button
          className="plain"
          aria-label={tr("Обновить список")}
          onClick={read}
        >
          <RefreshCw size={17} />
        </button>
      </div>
      {error && <p className="warn">{error}</p>}
      <ScrollBox
        label={mode === "startup" ? tr("Записи входа") : tr("Процессы")}
      >
        {!ready && !error && (
          <div className="empty">{tr("Читаем данные Windows…")}</div>
        )}
        {ready && !(mode === "startup" ? visible.length : matching.length) && (
          <div className="empty">{tr("Нет записей")}</div>
        )}
        {mode === "startup"
          ? visible.map((e) => (
              <div key={e.id} className="line loginRow">
                <Layers size={20} />
                <div className="text">
                  <b>{e.name}</b>
                  <small title={tr(e.location)}>
                    {tr(e.source)} · {tr(e.location)}
                  </small>
                </div>
                <small>
                  {e.enabled === null
                    ? tr("Неизвестно")
                    : e.enabled
                      ? tr("Включено")
                      : tr("Отключено")}
                </small>
                {e.editable ? (
                  <>
                    <button
                      disabled={working}
                      className="soft"
                      onClick={() => login(e, e.enabled ? "disable" : "enable")}
                    >
                      {e.enabled ? tr("Отключить") : tr("Включить")}
                    </button>
                    <button
                      className="plain"
                      disabled={working}
                      aria-label={tr("Убрать ") + e.name}
                      title={tr("Убрать из автозагрузки")}
                      onClick={() => login(e, "remove")}
                    >
                      <Trash2 size={17} />
                    </button>
                  </>
                ) : (
                  <span className="readonly">
                    <LockKeyhole size={15} />
                    {tr("Только чтение")}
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
                    : t.cpu.toLocaleString(locale(), {
                        maximumFractionDigits: 1,
                      }) + "%"}
                </small>
                <b>{t.size === null ? "—" : size(t.size)}</b>
                {t.closable ? (
                  <button className="soft" onClick={() => closeTask(t)}>
                    {tr("Закрыть")}
                  </button>
                ) : (
                  <span
                    className="readonly"
                    title={tr("Системный процесс или нет доступного окна")}
                  >
                    <LockKeyhole size={16} />
                  </span>
                )}
              </div>
            ))}
      </ScrollBox>
      <small>
        {mode === "startup"
          ? tr(
              "Личные записи Run и ярлыки. Общие и защищённые записи доступны только для просмотра.",
            )
          : tr(
              "Обновление каждые 3 секунды. Закрыть можно свои приложения с окнами.",
            )}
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
