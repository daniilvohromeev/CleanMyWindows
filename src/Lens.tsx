import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  ChevronRight,
  ChevronLeft,
  ArrowUp,
  HardDrive,
  Search,
  Folder,
  FolderOpen,
  Copy,
  File,
  FileArchive,
  FileVideo,
  FileImage,
  Music,
  Ellipsis,
  Check,
  X,
  Trash2,
} from "lucide-react";
import { size, type Info, type Item, type Report } from "./api";
import { ScrollBox } from "./Controls";
import {
  pack,
  personalTree,
  type Row,
  type DiskPage,
  type ReadPage,
} from "./lensModel";
import "./lens.css";

const count = (n: number) => n.toLocaleString("ru");
type Location = { id: number; offset: number; omitted: number; query: string };
type Props = {
  root: DiskPage;
  read: ReadPage;
  sys?: Info;
  notify: (msg: unknown) => void;
  reveal: (row: Row) => void;
  motion: boolean;
  footer: ReactNode;
  selection?: {
    selected: Set<string>;
    toggle: (item: Item) => void;
    protectedCopy: (item: Item) => boolean;
    busy: boolean;
  };
};
const limit = 14;

function Glyph({ row }: { row: Row }) {
  if (row.id === -1) return <Ellipsis />;
  if (!row.folder) {
    const ext = row.name.split(".").at(-1)?.toLowerCase();
    const I = ext?.match(/^(zip|rar|7z|gz)$/)
      ? FileArchive
      : ext?.match(/^(mov|avi|mkv|mp4)$/)
        ? FileVideo
        : ext?.match(/^(jpg|png|heic|gif|webp|raw|psd)$/)
          ? FileImage
          : ext?.match(/^(mp3|wav|flac)$/)
            ? Music
            : File;
    return <I className="lensFile" />;
  }
  return (
    <svg viewBox="0 0 48 40" className="lensFolder" aria-hidden="true">
      <path
        fill="#4a8ee7"
        d="M2 8a5 5 0 0 1 5-5h11l5 4h18a5 5 0 0 1 5 5v21a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5Z"
      />
      <path
        fill="#87eaff"
        d="M2 8a5 5 0 0 1 5-5h11l5 4h18a5 5 0 0 1 5 5v3H2Z"
      />
      <path fill="#2096e6" d="M2 9h15l5 4h24v7H2Z" />
      <rect
        x="2"
        y="13"
        width="44"
        height="24"
        rx="4"
        fill="url(#lens-folder-blue)"
        stroke="#82e2ff"
        strokeWidth=".7"
      />
    </svg>
  );
}

function useMeasure() {
  const field = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = field.current!;
    let frame = 0;
    function measure() {
      const { clientWidth: width, clientHeight: height } = el;
      setBox((b) =>
        b.width === width && b.height === height ? b : { width, height },
      );
    }
    measure();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return { field, box };
}

export function Lens({
  root,
  read,
  notify,
  reveal,
  selection,
  sys,
  motion,
  footer,
}: Props) {
  const [page, setPage] = useState(root);
  const [query, search] = useState("");
  const [loading, setLoading] = useState(false);
  const [active, highlight] = useState<number>();
  const [focus, pin] = useState<number>();
  const [menu, setMenu] = useState<{ row: Row; x: number; y: number }>();
  const [history, setHistory] = useState<{ entries: Location[]; at: number }>({
    entries: [{ id: root.current.id, offset: 0, omitted: 0, query: "" }],
    at: 0,
  });
  const pos = history.entries[history.at];
  const seq = useRef(0);
  const target = useRef(history);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { field, box } = useMeasure();
  const origin = useRef<{ x: number; y: number; reverse: boolean } | undefined>(
    undefined,
  );
  const plane = useRef<HTMLDivElement>(null);
  const transition = useRef<Animation | undefined>(undefined);
  function enterBubble(row: Row) {
    highlight(row.id);
    const line = field.current
      ?.closest(".lens")
      ?.querySelector<HTMLElement>('.driveRow[data-entry="' + row.id + '"]');
    line?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }
  const popup = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const { current, trail } = page;
  const rows = useMemo(() => {
    const visible = page.rows.slice(0, limit);
    const rest = page.matches - pos.offset - visible.length;
    if (rest > 0)
      visible.push({
        name: "Остальные",
        id: -1,
        folder: false,
        files: rest,
        skipped: 0,
        bytes: Math.max(
          0,
          page.matched_bytes -
            pos.omitted -
            visible.reduce((s, n) => s + n.bytes, 0),
        ),
      });
    return visible;
  }, [page, pos]);
  const layout = useMemo(() => pack(rows, box.width, box.height), [rows, box]);
  const selected = (r: Row) => !!r.file && selection?.selected.has(r.file.id);
  const picked = rows.find((r) => r.id === (active ?? focus));
  const items = page.matches - pos.offset;
  const total = page.matched_bytes - pos.omitted;
  const context = selection
    ? "Личные папки"
    : sys?.disk?.slice(0, 2) || page.trail[0].name;
  const used = sys?.total && !selection ? sys.total - sys.free : total;
  const capacity = sys?.total && !selection ? sys.total : root.current.bytes;
  const navigationLabel = pos.offset ? "Остальные" : current.name;

  useEffect(
    () => () => {
      seq.current++;
      clearTimeout(timer.current);
      transition.current?.cancel();
    },
    [],
  );

  // One common coordinate system for the entire cluster. A similarity
  // transform preserves all pairwise distances relative to the radii.
  // Never tween a circle's own x, y or diameter between unrelated layouts.
  function zoom(
    from: number,
    to: number,
    alpha: number,
    targetAlpha: number,
    duration: number,
  ) {
    const el = plane.current;
    if (!el || !motion) return;
    transition.current?.cancel();
    const anchor = origin.current;
    const x = anchor?.x ?? el.clientWidth / 2;
    const y = anchor?.y ?? el.clientHeight / 2;
    el.style.transformOrigin = x + "px " + y + "px";
    const animation = el.animate(
      [
        { transform: "scale(" + from + ")", opacity: alpha },
        { transform: "scale(" + to + ")", opacity: targetAlpha },
      ],
      {
        duration,
        easing: targetAlpha
          ? "cubic-bezier(.16,.88,.25,1)"
          : "cubic-bezier(.45,0,.8,.55)",
        fill: "both",
      },
    );
    transition.current = animation;
    return animation;
  }
  useLayoutEffect(() => {
    const reverse = origin.current?.reverse;
    const anim = zoom(
      reverse ? 1.32 : origin.current?.x !== undefined ? 0.5 : 0.84,
      1,
      0,
      1,
      335,
    );
    origin.current = undefined;
    return () => anim?.cancel();
  }, [page, !!box.width, motion]);
  async function depart() {
    if (!motion || !origin.current) return;
    const anim = zoom(1, origin.current.reverse ? 0.58 : 1.75, 1, 0, 185);
    if (!anim) return;
    // Scrubbable animations and backgrounded windows need a bounded wait.
    await Promise.race([
      anim.finished.catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 200)),
    ]);
  }
  async function fetchLevel(next: typeof history, q: string) {
    const serial = ++seq.current;
    setLoading(true);
    const dest = next.entries[next.at];
    try {
      const result = await read(dest.id, q, dest.offset);
      if (serial !== seq.current) return;
      await depart();
      if (serial !== seq.current) return;
      transition.current?.cancel();
      setPage(result);
      setHistory(next);
      target.current = next;
      highlight(undefined);
      pin(undefined);
    } catch (e) {
      if (serial === seq.current) {
        origin.current = undefined;
        target.current = history;
        notify(e);
      }
    } finally {
      if (serial === seq.current) setLoading(false);
    }
  }
  function change(value: string) {
    clearTimeout(timer.current);
    origin.current = undefined;
    transition.current?.cancel();
    search(value);
    seq.current++;
    const h = target.current;
    const base = { entries: h.entries.slice(0, h.at + 1), at: h.at };
    base.entries[base.at] = {
      id: h.entries[h.at].id,
      offset: 0,
      omitted: 0,
      query: value,
    };
    target.current = base;
    timer.current = setTimeout(() => void fetchLevel(base, value), 140);
  }
  function go(id: number, fromId?: number, at?: number, rest = false) {
    clearTimeout(timer.current);
    setMenu(undefined);
    const start = layout[rows.findIndex((r) => r.id === fromId)];
    const rev =
      at !== undefined
        ? at < history.at
        : trail.some((t) => t.id === id) && !rest;
    origin.current = {
      x: start?.x ?? box.width * 0.5,
      y: start?.y ?? box.height * 0.5,
      reverse: rev,
    };
    const item: Location = {
      id,
      query: rest ? query : "",
      offset: rest ? pos.offset + limit : 0,
      omitted: rest ? page.matched_bytes - (rows.at(-1)?.bytes || 0) : 0,
    };
    const next =
      at !== undefined
        ? { ...history, at }
        : {
            entries: [...history.entries.slice(0, history.at + 1), item],
            at: history.at + 1,
          };
    const dest = next.entries[next.at];
    const q = dest.query;
    target.current = next;
    search(q);
    void fetchLevel(next, q);
  }
  function parent() {
    if (pos.offset) {
      go(current.id, undefined, Math.max(0, history.at - 1));
      return;
    }
    if (trail.length > 1) go(trail[trail.length - 2].id);
  }
  function hit(r: Row) {
    setMenu(undefined);
    if (r.id === -1) {
      go(current.id, -1, undefined, true);
      return;
    }
    if (r.folder) {
      go(r.id, r.id);
      return;
    }
    if (r.file && selection) {
      if (selection.protectedCopy(r.file))
        notify("В группе должна остаться одна копия");
      else if (!selection.busy) selection.toggle(r.file);
    }
    pin(r.id);
  }
  function contextMenu(r: Row, x: number, y: number) {
    if (r.id === -1) return;
    setMenu({
      row: r,
      x: Math.min(innerWidth - 248, Math.max(8, x)),
      y: Math.min(innerHeight - 155, Math.max(8, y)),
    });
  }
  useEffect(() => {
    if (!menu) return;
    const dismiss = (e: Event) => {
      if (!popup.current?.contains(e.target as Node)) setMenu(undefined);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(undefined);
    };
    popup.current?.querySelector("button")?.focus();
    window.addEventListener("keydown", escape);
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("focusin", dismiss);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("focusin", dismiss);
    };
  }, [menu]);
  const events = (r: Row) => ({
    onMouseEnter: () => highlight(r.id),
    onMouseLeave: () => highlight(undefined),
    onFocus: () => highlight(r.id),
    onBlur: () => highlight(undefined),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      contextMenu(r, e.clientX, e.clientY);
    },
    onClick: () => hit(r),
  });
  function describe(r: Row) {
    return r.name + " · " + size(r.bytes);
  }
  const path = (r: Row) =>
    r.file?.path ?? page.path.replace(/\\$/, "") + "\\" + r.name;
  const percent = (n: number) =>
    current.bytes
      ? ((100 * n) / current.bytes).toLocaleString("ru", {
          maximumFractionDigits: 1,
        }) + "%"
      : "—";
  return (
    <div
      className="lens"
      onKeyDown={(e) => {
        if (menu || e.target === input.current) return;
        if (e.key === "Backspace") {
          e.preventDefault();
          parent();
        }
        if (e.altKey && e.key === "ArrowLeft" && history.at > 0) {
          e.preventDefault();
          go(0, undefined, history.at - 1);
        }
        if (
          e.altKey &&
          e.key === "ArrowRight" &&
          history.at + 1 < history.entries.length
        ) {
          e.preventDefault();
          go(0, undefined, history.at + 1);
        }
      }}
    >
      <svg aria-hidden className="lensDefs">
        <defs>
          <linearGradient id="lens-folder-blue" x2="0" y2="1">
            <stop stopColor="#67deff" />
            <stop offset="1" stopColor="#1998ec" />
          </linearGradient>
        </defs>
      </svg>
      <div className="lensSplit">
        <div className="lensSide">
          <div className="lensCapacity">
            <div>
              <HardDrive size={17} />
              <b>{context}</b>
              <small>
                {selection
                  ? size(root.current.bytes)
                  : sys?.total
                    ? size(used) + " из " + size(capacity)
                    : size(root.current.bytes)}
              </small>
            </div>
            <div className="bar">
              <i
                style={{
                  width: Math.min(100, (100 * used) / (capacity || 1)) + "%",
                }}
              />
            </div>
          </div>
          <div className="lensList">
            <div className="lensHeading">
              <Glyph row={current} />
              <span>
                <b title={navigationLabel}>{navigationLabel}</b>
                <small>
                  {size(current.bytes)} · Файлов: {count(current.files)}
                </small>
              </span>
            </div>
            <label className="search">
              <Search size={16} />
              <input
                ref={input}
                value={query}
                onChange={(e) => change(e.target.value)}
                aria-label="Поиск в папке"
                placeholder="Поиск в папке"
              />
              {query && (
                <button aria-label="Очистить поиск" onClick={() => change("")}>
                  <X size={15} />
                </button>
              )}
            </label>
            <ScrollBox
              label="Содержимое папки"
              key={page.path + pos.offset + query}
            >
              {rows.map((r) => (
                <button
                  key={r.id}
                  className={
                    "driveRow " +
                    (picked === r ? "lit " : "") +
                    (selected(r) ? "marked" : "")
                  }
                  {...events(r)}
                  title={describe(r)}
                  data-entry={r.id}
                  aria-label={describe(r)}
                >
                  <Glyph row={r} />
                  <span>
                    {r.name}
                    {r.id === -1 ? " (" + count(r.files) + ")" : ""}
                  </span>
                  <b>{size(r.bytes)}</b>
                  {selected(r) ? (
                    <Check size={15} />
                  ) : r.folder || r.id === -1 ? (
                    <ChevronRight size={14} />
                  ) : r.file ? (
                    <span className="checkDot" />
                  ) : (
                    <span />
                  )}
                </button>
              ))}
              {!rows.length && (
                <div className="empty">
                  {loading
                    ? "Поиск…"
                    : query
                      ? "Нет совпадений"
                      : "Папка пуста"}
                </div>
              )}
            </ScrollBox>
            <small className="lensTotals">
              Объектов: {count(items)} · {size(total)}
              {current.skipped ? " · Пропущено: " + count(current.skipped) : ""}
            </small>
          </div>
        </div>
        <div className="lensStage">
          <div className="lensNav">
            <button
              className="plain"
              aria-label="Назад по истории"
              title="Назад"
              disabled={history.at === 0}
              onClick={() => go(0, undefined, history.at - 1)}
            >
              <ChevronLeft size={17} />
            </button>
            <button
              className="plain"
              aria-label="Вперёд по истории"
              title="Вперёд"
              disabled={history.at + 1 === history.entries.length}
              onClick={() => go(0, undefined, history.at + 1)}
            >
              <ChevronRight size={17} />
            </button>
            <button
              className="plain"
              aria-label="На уровень выше"
              title="На уровень выше"
              disabled={trail.length === 1 && !pos.offset}
              onClick={parent}
            >
              <ArrowUp size={16} />
            </button>
            <div className="lensTrail" title={page.path}>
              {trail
                .filter((_, i) => !i || i >= trail.length - 3)
                .map((part, i) => (
                  <button
                    key={part.id}
                    onClick={() => go(part.id)}
                    title={part.name}
                  >
                    {i > 0 && <ChevronRight size={14} />}
                    <span>
                      {i === 1 && trail.length > 4 ? "… / " : ""}
                      {part.name}
                    </span>
                  </button>
                ))}
            </div>
            {!selection && (
              <button
                className="plain"
                aria-label="Открыть в Проводнике"
                title="Открыть в Проводнике"
                onClick={() => reveal(current)}
              >
                <FolderOpen size={17} />
              </button>
            )}
          </div>
          <div
            className="bubbleField"
            ref={field}
            onDoubleClick={(e) => {
              if (e.target === field.current || e.target === plane.current)
                parent();
            }}
            aria-label="Карта размеров"
          >
            <div className="lensPlane" ref={plane}>
              {layout.map(({ x, y, r: radius }, i) => {
                const row = rows[i],
                  d = radius * 2;
                const kind =
                  row.id === -1 ? "rest" : row.folder ? "folder" : "file";
                const hue =
                  kind === "rest"
                    ? 215
                    : kind === "file"
                      ? 268 + ((i * 19) % 53)
                      : [209, 251, 181, 227, 283, 192, 241, 172][i % 8];
                const verbose = d >= 116;
                const showName =
                  d >= 98 && row.name.length <= Math.floor(d * 0.114);
                return (
                  <button
                    key={row.id}
                    className={
                      "volumeBubble " +
                      kind +
                      (picked === row ? " lit" : "") +
                      (selected(row) ? " marked" : "")
                    }
                    data-entry={row.id}
                    data-x={x}
                    data-y={y}
                    aria-label={describe(row)}
                    aria-describedby={
                      picked === row ? "lens-details" : undefined
                    }
                    aria-pressed={row.file ? !!selected(row) : undefined}
                    style={
                      {
                        left: x - radius,
                        top: y - radius,
                        width: d,
                        height: d,
                        "--hue": hue,
                        "--iconSize":
                          Math.min(64, d * (showName ? 0.29 : 0.42)) + "px",
                        "--nameSize":
                          Math.max(10, Math.min(16, d * 0.101)) + "px",
                      } as CSSProperties
                    }
                    {...events(row)}
                    onMouseEnter={() => enterBubble(row)}
                    onMouseLeave={() => {
                      highlight(undefined);
                    }}
                  >
                    <span className="bubbleFace">
                      <Glyph row={row} />
                      {showName && <b>{row.name}</b>}
                      {verbose && <small>{size(row.bytes)}</small>}
                    </span>
                  </button>
                );
              })}
            </div>
            {!rows.length && (
              <div className="empty">
                <FolderOpen />
                {query ? "Нет совпадений" : "Нет доступных файлов"}
              </div>
            )}
          </div>
          <div className="lensStatus" role="status">
            {picked ? (
              <>
                <Glyph row={picked} />
                <div className="lensDetails" role="tooltip" id="lens-details">
                  <b title={picked.name}>{picked.name}</b>
                  <small>
                    {size(picked.bytes)} · {percent(picked.bytes)}
                    {picked.folder ? " · Файлов: " + count(picked.files) : ""}
                    {picked.id === -1
                      ? " · Объектов: " + count(picked.files)
                      : ""}
                    {picked.skipped
                      ? " · Пропущено: " + count(picked.skipped)
                      : ""}
                    {picked.file && selection?.protectedCopy(picked.file)
                      ? " · Последняя копия"
                      : ""}
                  </small>
                </div>
                {picked.id !== -1 && (
                  <button
                    className="plain"
                    title="Действия"
                    aria-label="Действия"
                    onClick={(e) => contextMenu(picked, e.clientX, e.clientY)}
                  >
                    <Ellipsis size={18} />
                  </button>
                )}
              </>
            ) : (
              <small>
                {loading
                  ? "Открываем…"
                  : selection
                    ? "Папка открывается по щелчку, файл отмечается для проверки."
                    : "Нажмите на папку, чтобы увидеть её содержимое."}
              </small>
            )}
          </div>
        </div>
      </div>
      {footer}
      {menu && (
        <div
          className="lensMenu"
          ref={popup}
          style={{ left: menu.x, top: menu.y }}
        >
          {menu.row.folder && (
            <button onClick={() => hit(menu.row)}>
              <Folder size={16} />
              Открыть папку
            </button>
          )}
          {(!selection || menu.row.file) && (
            <button
              onClick={() => {
                reveal(menu.row);
                setMenu(undefined);
              }}
            >
              <FolderOpen size={16} />В Проводнике
            </button>
          )}
          {(!selection || menu.row.file) && (
            <button
              onClick={() => {
                navigator.clipboard
                  .writeText(path(menu.row))
                  .then(() => notify("Путь скопирован"))
                  .catch(() => notify("Не удалось скопировать путь"));
                setMenu(undefined);
              }}
            >
              <Copy size={16} />
              Скопировать путь
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function PersonalLens({
  report,
  selection,
  notify,
  show,
  motion,
  clear,
  remove,
  total,
}: {
  report: Report;
  selection: NonNullable<Props["selection"]>;
  notify: Props["notify"];
  show: (id: string) => void;
  motion: boolean;
  clear: () => void;
  remove: () => void;
  total: number;
}) {
  const tree = useMemo(() => personalTree(report), [report]);
  return (
    <Lens
      key={String(report.files[0]?.id) + ":" + report.files.length}
      root={tree.root}
      read={tree.read}
      motion={motion}
      notify={notify}
      selection={selection}
      reveal={(row) => row.file && show(row.file.id)}
      footer={
        <footer>
          <div>
            <b>
              Выбрано: {selection.selected.size} · {size(total)}
            </b>
            {selection.selected.size > 0 && (
              <button className="link" onClick={clear}>
                Снять выбор
              </button>
            )}
          </div>
          <button
            className="soft danger"
            disabled={!selection.selected.size || selection.busy}
            onClick={remove}
          >
            <Trash2 size={16} />
            Удалить
          </button>
        </footer>
      }
    />
  );
}
