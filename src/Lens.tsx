import { fileGlyph } from "./fileGlyph";
import { DiskUsage } from "./DiskUsage";
import { useActions } from "./Actions";
import { ListChecks, Cloud } from "./Glyphs";
import { FolderGlyph } from "./StorageArt";
import { GrowthButton } from "./Growth";
import { Look } from "./Media";
import { Eye } from "./Glyphs";
import { DiskSearch } from "./Storage";
import { Protections, covers } from "./Safety";
import { useContext } from "react";
import { ShieldPlus } from "./Glyphs";
import { tr, locale } from "./i18n";
import { createPortal } from "react-dom";
import { DiskAction, type Deleted } from "./DiskAction";
import { Info as InfoIcon } from "./Glyphs";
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
  Search,
  Copy,
  Ellipsis,
  Check,
  X,
  TrashRed,
} from "./Glyphs";
import { call, size, type Info, type Item, type Report } from "./api";
import { ScrollBox } from "./Controls";
import {
  pack,
  hintPosition,
  personalTree,
  type Row,
  type DiskPage,
  type ReadPage,
} from "./lensModel";
import "./lens.css";

const count = (n: number) => n.toLocaleString(locale());
type Location = { id: number; offset: number; omitted: number; query: string };
type Props = {
  root: DiskPage;
  cloud?: (path: string) => void;
  located?: (id: number) => void;
  refreshed?: (root: DiskPage) => void;
  read: ReadPage;
  sys?: Info;
  notify: (msg: unknown) => void;
  reveal: (row: Row) => void;
  motion: boolean;
  footer: ReactNode;
  onDeleted?: (v: Deleted) => void;
  onWriting?: (busy: boolean) => void;
  selection?: {
    selected: Set<string>;
    toggle: (item: Item) => void;
    protectedCopy: (item: Item) => boolean;
    busy: boolean;
    cloud?: boolean;
    branch?: (files: Item[], value: boolean) => void;
    children?: (id: number, query: string) => Item[];
  };
};
const limit = 14;

function Glyph({ row }: { row: Row }) {
  if (row.id === -1) return <Ellipsis />;
  if (!row.folder) {
    const I = fileGlyph(row.name);
    return <I className="lensFile" />;
  }
  return <FolderGlyph className="lensFolder" />;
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
  cloud,
  located,
  refreshed,
  read,
  notify,
  reveal,
  selection,
  sys,
  motion,
  footer,
  onDeleted,
  onWriting,
}: Props) {
  const [page, setPage] = useState(root.resume ?? root);
  useEffect(() => {
    located?.(page.current.id);
  }, [page.current.id, located]);
  const crumbs = useActions();
  const [selecting, waitForLevel] = useState(false);
  const guards = useContext(Protections);
  const [query, search] = useState("");
  const [loading, setLoading] = useState(false);
  const [active, highlight] = useState<number>();
  const [focus, pin] = useState<number>();
  const [action, setAction] = useState<{
    row: Row;
    remove: boolean;
    batch?: number[];
  }>();
  const preview = useContext(Look);
  const [marks, setMarks] = useState(
    new Map<number, { row: Row; path: string }>(),
  );
  const trigger = useRef<HTMLElement | null>(null);
  const [menu, setMenu] = useState<{ row: Row; x: number; y: number }>();
  const [history, setHistory] = useState<{ entries: Location[]; at: number }>(
    () => {
      const entries = page.trail.map(({ id }) => ({
        id,
        offset: 0,
        omitted: 0,
        query: "",
      }));
      return { entries, at: entries.length - 1 };
    },
  );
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
  const tip = useRef<HTMLDivElement>(null);
  const leaving = useRef<number | undefined>(undefined);
  function keepHighlight() {
    window.clearTimeout(leaving.current);
  }
  function leave() {
    keepHighlight();
    leaving.current = window.setTimeout(() => highlight(undefined), 150);
  }
  function enter(row: Row, bubble = false) {
    keepHighlight();
    highlight(row.id);
    if (!bubble) return;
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
        name: tr("Остальные"),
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
    return visible.map((r) =>
      !selection && r.id !== -1
        ? {
            ...r,
            blocked: covers(
              guards.rules,
              page.path.replace(/\\$/, "") + "\\" + r.name,
              true,
              "space",
            )
              ? "Защищено правилом исключения"
              : r.blocked === "Защищено правилом исключения"
                ? null
                : r.blocked,
          }
        : r,
    );
  }, [page, pos, locale(), guards.rules]);
  const layout = useMemo(() => pack(rows, box.width, box.height), [rows, box]);
  const inherited = !!onDeleted && trail.some((r) => marks.has(r.id));
  const selected = (r: Row) =>
    onDeleted
      ? r.id >= 0 && (marks.has(r.id) || inherited)
      : !!r.file && selection?.selected.has(r.file.id);
  function toggleMark(r: Row) {
    setMenu(undefined);
    if (
      !onDeleted ||
      r.blocked ||
      r.id < 0 ||
      inherited ||
      loading ||
      query !== pos.query
    )
      return;
    const full = path(r);
    const map = new Map(marks);
    if (map.has(r.id)) map.delete(r.id);
    else {
      if (r.folder)
        for (const [id, item] of map)
          if (item.path.startsWith(full + "\\")) map.delete(id);
      if (map.size >= 10000) {
        notify(tr("Выберите от 1 до 10 000 объектов"));
        return;
      }
      map.set(r.id, { row: r, path: full });
    }
    setMarks(map);
  }
  function cloudBranch(id: number, search: string) {
    if (!selection?.branch || !selection.children || selection.busy || loading)
      return;
    setMenu(undefined);
    const files = selection.children(id, search);
    const eligible = files.filter((f) => !selection.protectedCopy(f));
    if (eligible.length)
      selection.branch(
        eligible,
        !eligible.every((f) => selection.selected.has(f.id)),
      );
    if (files.length !== eligible.length)
      notify(
        tr("Защищённые файлы пропущены") +
          "  " +
          (files.length - eligible.length),
      );
  }
  async function selectLevel() {
    if (selection?.branch && pos.query === query) {
      cloudBranch(current.id, query);
      return;
    }
    if (!onDeleted || loading || inherited || selecting || pos.query !== query)
      return;
    const serial = seq.current;
    waitForLevel(true);
    try {
      const result = await call<{
        rows: Row[];
        skipped: number;
        limited: boolean;
      }>("disk_level", { token: page.token, id: current.id, query });
      if (serial !== seq.current) return;
      const eligible = result.rows.filter(
        (r) =>
          r.id !== current.id &&
          !r.blocked &&
          !covers(guards.rules, path(r), true, "space"),
      );
      if (!eligible.length) {
        notify(tr("На этом уровне нет доступных объектов"));
        return;
      }
      const map = new Map(marks);
      const clear = eligible.every((r) => marks.has(r.id));
      if (clear) for (const r of eligible) map.delete(r.id);
      else {
        const dirs = new Set(
          eligible.filter((r) => r.folder).map((r) => path(r).toLowerCase()),
        );
        for (const [id, item] of map) {
          let parent = item.path.toLowerCase();
          while (parent.lastIndexOf("\\") > 0) {
            parent = parent.slice(0, parent.lastIndexOf("\\"));
            if (dirs.has(parent)) {
              map.delete(id);
              break;
            }
          }
        }
        if (
          result.limited ||
          eligible.filter((r) => !map.has(r.id)).length + map.size > 10000
        ) {
          notify(tr("Больше 10 000 объектов. Уточните поиск в папке."));
          return;
        }
        for (const row of eligible) map.set(row.id, { row, path: path(row) });
      }
      setMarks(map);
      if (result.skipped) notify(tr("Пропущено ") + result.skipped);
    } catch (e) {
      notify(e);
    } finally {
      waitForLevel(false);
    }
  }
  function quick(r: Row) {
    if (r.id < 0 || r.folder || r.cloud) return;
    highlight(undefined);
    setMenu(undefined);
    preview(r.file || { token: root.token, id: String(r.id), path: path(r) });
  }
  const picked = menu?.row ?? rows.find((r) => r.id === (active ?? focus));
  const showTip =
    !!picked && picked.id === active && !menu && !action && !loading;
  useLayoutEffect(() => {
    const el = tip.current,
      map = field.current;
    if (!showTip || !el || !map) return;
    const point = hintPosition(
      layout,
      rows.indexOf(picked),
      box,
      el.offsetWidth,
      el.offsetHeight,
    );
    // The map and the list share a positioned parent. If the level is too
    // dense for the hint, use the list side, away from the focused row.
    if (point) {
      el.style.left = map.offsetLeft + point.x + "px";
      el.style.top = map.offsetTop + point.y + "px";
    } else {
      const split = el.parentElement!.getBoundingClientRect();
      const list = map.closest(".lensSplit")!.querySelector(".lensList")!;
      const area = list.getBoundingClientRect();
      const row = list.querySelector(".driveRow.lit")?.getBoundingClientRect();
      const top =
        row && row.top - area.top >= el.offsetHeight + 12
          ? row.top - el.offsetHeight - 6
          : (row?.bottom ?? area.top) + 6;
      el.style.left =
        area.left - split.left + (area.width - el.offsetWidth) / 2 + "px";
      el.style.top =
        Math.max(
          area.top + 6,
          Math.min(top, area.bottom - el.offsetHeight - 6),
        ) -
        split.top +
        "px";
    }
  }, [showTip, picked, box, layout, rows, locale()]);
  useEffect(() => {
    if (!showTip) return;
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") highlight(undefined);
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [showTip]);
  const items = page.matches - pos.offset;
  const total = page.matched_bytes - pos.omitted;
  const context = selection
    ? selection.cloud
      ? root.current.name
      : tr("Личные папки")
    : sys?.disk?.slice(0, 2) || page.trail[0].name;
  const used = sys?.total && !selection ? sys.total - sys.free : total;
  const capacity = sys?.total && !selection ? sys.total : root.current.bytes;
  const navigationLabel = pos.offset ? tr("Остальные") : current.name;

  useEffect(
    () => () => {
      seq.current++;
      clearTimeout(timer.current);
      window.clearTimeout(leaving.current);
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
  function go(
    id: number,
    fromId?: number,
    at?: number,
    rest = false,
    filter = "",
  ) {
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
      query: rest ? query : filter,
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
    highlight(undefined);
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
      if (selection.cloud && !selection.branch) {
        quick(r);
        return;
      }
      if (selection.protectedCopy(r.file))
        notify(
          selection.cloud
            ? tr("Доступны только синхронизированные локальные копии")
            : tr("В группе должна остаться одна копия"),
        );
      else if (!selection.busy) selection.toggle(r.file);
    }
    pin(r.id);
  }
  function inspect(row: Row, remove: boolean) {
    if (!onDeleted || row.id < 0 || loading || query !== pos.query || action)
      return;
    highlight(undefined);
    setMenu(undefined);
    if (remove && row.blocked) {
      notify(tr(row.blocked));
      return;
    }
    setAction({ row, remove });
  }
  function contextMenu(r: Row, x: number, y: number, el: HTMLElement) {
    if (r.id < 0 || loading || query !== pos.query) return;
    trigger.current = el;
    highlight(undefined);
    if (!x && !y) {
      const rect = el.getBoundingClientRect();
      x = rect.x + 10;
      y = rect.bottom;
    }
    setMenu({ row: r, x, y });
  }
  useLayoutEffect(() => {
    const box = popup.current;
    if (!menu || !box) return;
    const inset = 12;
    const clamp = (n: number, edge: number) =>
      Math.max(inset, Math.min(edge - inset, n));
    const { offsetWidth: w, offsetHeight: h } = box;
    const left = menu.x + w + inset + 5 > innerWidth;
    const above = menu.y + h + inset > innerHeight && menu.y > innerHeight / 2;
    box.style.left =
      clamp(left ? menu.x - w - 5 : menu.x + 5, innerWidth - w) + "px";
    // Keep the entire triggering row readable when there is space above/below.
    const row = trigger.current?.closest(".lensEntry")?.getBoundingClientRect();
    const targetY = above
      ? (row?.top ?? menu.y) - h - 4
      : (row?.bottom ?? menu.y) + 4;
    box.style.top = clamp(targetY, innerHeight - h) + "px";
    box.style.transformOrigin =
      (left ? "right " : "left ") + (above ? "bottom" : "top");
    const dismiss = (e: Event) => {
      if (!box.contains(e.target as Node)) setMenu(undefined);
    };
    const close = () => setMenu(undefined);
    const buttons = Array.from(
      box.querySelectorAll<HTMLButtonElement>("button:enabled"),
    );
    const keyboard = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        trigger.current?.focus({ preventScroll: true });
      }
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[
          (i + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) %
            buttons.length
        ]?.focus();
      }
    };
    buttons[0]?.focus({ preventScroll: true });
    window.addEventListener("keydown", keyboard);
    window.addEventListener("pointerdown", dismiss, true);
    window.addEventListener("focusin", dismiss);
    window.addEventListener("wheel", dismiss, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", keyboard);
      window.removeEventListener("pointerdown", dismiss, true);
      window.removeEventListener("focusin", dismiss);
      window.removeEventListener("wheel", dismiss, true);
      window.removeEventListener("resize", close);
    };
  }, [menu]);
  const events = (r: Row, bubble = false) => ({
    // Scrolling the matching row into view can move another row under
    // a stationary mouse. Do not let that steal the keyboard highlight.
    onMouseEnter: () => {
      if (bubble || !field.current?.contains(document.activeElement))
        enter(r, bubble);
    },
    onMouseMove: (e: React.MouseEvent) => {
      if (!bubble && active !== r.id && (e.movementX || e.movementY)) enter(r);
    },
    onMouseLeave: () => {
      if (active === r.id) leave();
    },
    onFocus: () => enter(r, bubble),
    onBlur: () => highlight(undefined),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      contextMenu(r, e.clientX, e.clientY, e.currentTarget as HTMLElement);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key === " " && r.id >= 0 && !r.folder && !e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        quick(r);
        return;
      }
      if (e.key === "Enter" && e.ctrlKey && onDeleted) {
        e.preventDefault();
        toggleMark(r);
        return;
      }
      if (e.key === "Delete" && onDeleted && !e.repeat) {
        e.preventDefault();
        trigger.current = e.currentTarget;
        inspect(r, true);
      }
      if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
        e.preventDefault();
        contextMenu(r, 0, 0, e.currentTarget);
      }
    },
    onClick: () => hit(r),
  });
  function describe(r: Row) {
    return r.name + " " + size(r.bytes);
  }
  const path = (r: Row) =>
    r.file?.path ?? page.path.replace(/\\$/, "") + "\\" + r.name;
  const percent = (n: number) =>
    current.bytes
      ? ((100 * n) / current.bytes).toLocaleString(locale(), {
          maximumFractionDigits: 1,
        }) + "%"
      : "—";
  return (
    <div
      className="lens"
      onKeyDown={(e) => {
        if (
          menu ||
          action ||
          e.target instanceof HTMLInputElement ||
          (e.target as HTMLElement).closest("dialog")
        )
          return;
        if (
          e.ctrlKey &&
          e.key.toLowerCase() === "a" &&
          (onDeleted || selection?.branch)
        ) {
          e.preventDefault();
          void selectLevel();
          return;
        }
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
      <div className="lensSplit">
        <div className="lensSide">
          {!selection?.cloud && (
            <DiskUsage
              root={root}
              title={context}
              marks={marks}
              capacity={capacity}
              used={used}
              enabled={!selection}
            />
          )}
          <div className="lensList">
            <div className="lensHeading">
              <Glyph row={current} />
              <span>
                <b title={navigationLabel}>{navigationLabel}</b>
                <small className="factLine">
                  <span>{size(current.bytes)}</span>
                  <span>
                    {tr("Файлов ")}
                    {count(current.files)}
                  </span>
                </small>
              </span>
              {(onDeleted || selection?.branch) && (
                <button
                  className="soft iconKey selectLevel"
                  disabled={
                    loading ||
                    selecting ||
                    inherited ||
                    query !== pos.query ||
                    !page.matches
                  }
                  title={tr("Выбрать всё на уровне (Ctrl+A)")}
                  aria-label={tr("Выбрать всё на уровне")}
                  onClick={selectLevel}
                >
                  <ListChecks size={17} />
                </button>
              )}
            </div>
            <label className="search">
              <Search size={16} />
              <input
                ref={input}
                value={query}
                onChange={(e) => change(e.target.value)}
                aria-label={tr("Поиск в папке")}
                placeholder={tr("Поиск в папке")}
              />
              {query && (
                <button
                  aria-label={tr("Очистить поиск")}
                  onClick={() => change("")}
                >
                  <X size={15} />
                </button>
              )}
            </label>
            <ScrollBox
              label={tr("Содержимое папки")}
              key={page.path + pos.offset + query}
            >
              {rows.map((r) => (
                <div
                  className={
                    r.id < 0
                      ? undefined
                      : onDeleted
                        ? "lensEntry"
                        : "personalEntry"
                  }
                  key={r.id}
                >
                  {onDeleted && r.id >= 0 && (
                    <input
                      className="diskCheck"
                      type="checkbox"
                      checked={selected(r) || false}
                      disabled={!!r.blocked || inherited || loading}
                      onChange={() => toggleMark(r)}
                      aria-label={tr("Выбрать ветку ") + r.name}
                      title={
                        r.blocked
                          ? tr(r.blocked)
                          : inherited
                            ? tr("Уже выбрана родительская папка")
                            : r.name
                      }
                    />
                  )}
                  <button
                    className={
                      "driveRow " +
                      (picked === r ? "lit " : "") +
                      (selected(r) ? "marked" : "")
                    }
                    {...events(r)}
                    aria-describedby={
                      showTip && picked === r ? "lens-details" : undefined
                    }
                    data-entry={r.id}
                    aria-label={describe(r)}
                  >
                    <Glyph row={r} />
                    <span>
                      {r.name}
                      {r.id === -1 && (
                        <span className="quantity">{count(r.files)}</span>
                      )}
                    </span>
                    <b>{size(r.bytes)}</b>
                    {selected(r) ? (
                      <Check size={15} />
                    ) : r.folder || r.id === -1 ? (
                      <ChevronRight size={14} />
                    ) : r.file && !(selection?.cloud && !selection.branch) ? (
                      <span className="selectionWell" />
                    ) : (
                      <span />
                    )}
                  </button>
                  {r.id >= 0 && (
                    <button
                      className="rowMore"
                      onContextMenu={events(r).onContextMenu}
                      aria-label={tr("Действия ") + r.name}
                      aria-haspopup="true"
                      onClick={(e) =>
                        contextMenu(r, e.clientX, e.clientY, e.currentTarget)
                      }
                    >
                      <Ellipsis size={17} />
                    </button>
                  )}
                </div>
              ))}
              {!rows.length && (
                <div className="empty">
                  {loading
                    ? tr("Поиск…")
                    : query
                      ? tr("Нет совпадений")
                      : tr("Папка пуста")}
                </div>
              )}
            </ScrollBox>
            <small className="lensTotals factLine">
              <span>
                {query ? tr("Найдено ") : tr("Объектов ")}
                {count(items)}
              </span>
              {(!!query || pos.offset > 0) && <span>{size(total)}</span>}
              {current.skipped > 0 && (
                <span>
                  {tr("Пропущено ")}
                  {count(current.skipped)}
                </span>
              )}
            </small>
          </div>
        </div>
        <div className="lensStage">
          <div className="lensNav">
            <button
              className="plain"
              aria-label={tr("Назад по истории")}
              title={tr("Назад")}
              disabled={history.at === 0}
              onClick={() => go(0, undefined, history.at - 1)}
            >
              <ChevronLeft size={17} />
            </button>
            <button
              className="plain"
              aria-label={tr("Вперёд по истории")}
              title={tr("Вперёд")}
              disabled={history.at + 1 === history.entries.length}
              onClick={() => go(0, undefined, history.at + 1)}
            >
              <ChevronRight size={17} />
            </button>
            <button
              className="plain"
              aria-label={tr("На уровень выше")}
              title={tr("На уровень выше")}
              disabled={trail.length === 1 && !pos.offset}
              onClick={parent}
            >
              <ArrowUp size={16} />
            </button>
            <div className="lensTrail" title={page.path}>
              {trail.map((part, i) => {
                if (trail.length > 4 && i > 0 && i < trail.length - 2) {
                  return i === 1 ? (
                    <button
                      key="rest"
                      className="trailMore"
                      aria-label={tr("Скрытые папки пути")}
                      onClick={(e) =>
                        crumbs.show(
                          e,
                          tr("Путь к папке"),
                          String(trail.length - 3),
                          trail.slice(1, -2).map((p) => ({
                            title: p.name,
                            icon: <FolderGlyph />,
                            run: () => go(p.id),
                          })),
                          <FolderGlyph />,
                        )
                      }
                    >
                      <Ellipsis size={18} />
                    </button>
                  ) : null;
                }
                return (
                  <button
                    key={part.id}
                    onClick={() => go(part.id)}
                    title={part.name}
                  >
                    {i > 0 && <ChevronRight size={14} />}
                    <span>{part.name}</span>
                  </button>
                );
              })}
            </div>
            {!selection && (
              <GrowthButton token={root.token} jump={(id) => go(id)} />
            )}
            {!selection && (
              <DiskSearch
                token={root.token}
                jump={(row, parent) =>
                  row.folder
                    ? go(row.id)
                    : go(parent, undefined, undefined, false, row.name)
                }
              />
            )}
            {!selection && (
              <button
                className="plain"
                aria-label={tr("Содержимое папки")}
                title={tr("Содержимое папки")}
                onClick={() => reveal(current)}
              >
                <FolderGlyph open size={17} />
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
            aria-label={tr("Карта размеров")}
            aria-busy={loading}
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
                      showTip && picked === row ? "lens-details" : undefined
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
                    {...events(row, true)}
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
                <FolderGlyph open />
                {query ? tr("Нет совпадений") : tr("Нет доступных файлов")}
              </div>
            )}
          </div>
        </div>
        {showTip && (
          <div
            className="lensDetails"
            role="tooltip"
            id="lens-details"
            ref={tip}
            onMouseEnter={keepHighlight}
            onMouseLeave={leave}
          >
            <b dir="auto">{picked.name}</b>
            <small className="factLine">
              <span>{size(picked.bytes)}</span>
              <span>{percent(picked.bytes)}</span>
              {picked.id === -1 ? (
                <span>
                  {tr("Объектов ")}
                  {count(picked.files)}
                </span>
              ) : (
                picked.folder && (
                  <span>
                    {tr("Файлов ")}
                    {count(picked.files)}
                  </span>
                )
              )}
              {picked.skipped > 0 && (
                <span>
                  {tr("Пропущено ")}
                  {count(picked.skipped)}
                </span>
              )}
              {picked.file?.cloud ? (
                <span>
                  {
                    (
                      {
                        pinned: tr("Закреплено"),
                        local: tr("На этом ПК"),
                        resident: tr("На ПК, защищён"),
                        online: tr("Онлайн"),
                        unknown: tr("Не подтверждено"),
                        pending: tr("Синхронизация"),
                      } as Record<string, string>
                    )[picked.file.cloud.status]
                  }
                </span>
              ) : picked.file && selection?.protectedCopy(picked.file) ? (
                <span>{tr("Последняя копия")}</span>
              ) : null}
            </small>
          </div>
        )}
      </div>
      {onDeleted && marks.size ? (
        <footer className="selectionBar">
          <b>
            {tr("Выбрано ")}
            {marks.size}{" "}
            <span className="readout">
              {size([...marks.values()].reduce((s, v) => s + v.row.bytes, 0))}
            </span>
          </b>
          <button className="link" onClick={() => setMarks(new Map())}>
            {tr("Снять выбор")}
          </button>
          <button
            className="soft accent"
            disabled={loading}
            onClick={() =>
              setAction({
                row: [...marks.values()][0].row,
                remove: true,
                batch: [...marks.keys()],
              })
            }
          >
            {tr("Проверить выбор")}
          </button>
        </footer>
      ) : (
        footer
      )}
      {crumbs.menu}
      {menu &&
        createPortal(
          <div
            className="lensMenu popupSurface"
            role="group"
            aria-label={menu.row.name}
            ref={popup}
            style={{ left: menu.x, top: menu.y }}
          >
            <div className="menuName" title={menu.row.name}>
              <Glyph row={menu.row} /> <span>{menu.row.name}</span>
              <small>{size(menu.row.bytes)}</small>
            </div>
            {onDeleted && (
              <button
                disabled={!!menu.row.blocked || inherited}
                onClick={() => toggleMark(menu.row)}
              >
                <Check size={16} />
                {marks.has(menu.row.id) ? tr("Снять выбор") : tr("Отметить")}
              </button>
            )}
            {!!menu.row.cloud && cloud && (
              <button
                onClick={() => {
                  setMenu(undefined);
                  cloud(path(menu.row));
                }}
              >
                <Cloud size={17} />
                {tr("Открыть облако")}
              </button>
            )}
            {selection?.branch && menu.row.folder && (
              <button onClick={() => cloudBranch(menu.row.id, "")}>
                <ListChecks size={17} />
                {tr("Выбрать файлы папки")}
              </button>
            )}
            {!menu.row.cloud && !menu.row.folder && (
              <button onClick={() => quick(menu.row)}>
                <Eye size={16} />
                {tr("Быстрый просмотр")}
              </button>
            )}
            {menu.row.folder && (
              <button onClick={() => hit(menu.row)}>
                <FolderGlyph size={18} />
                {tr("Открыть папку")}
              </button>
            )}
            {(!selection || menu.row.file) && (
              <button
                onClick={() => {
                  reveal(menu.row);
                  setMenu(undefined);
                }}
              >
                <FolderGlyph size={17} />
                {tr("Показать в папке")}
              </button>
            )}
            {(!selection || menu.row.file) && (
              <button
                onClick={() => {
                  navigator.clipboard
                    .writeText(path(menu.row))
                    .then(() => notify(tr("Путь скопирован")))
                    .catch(() => notify(tr("Не удалось скопировать путь")));
                  setMenu(undefined);
                }}
              >
                <Copy size={16} />
                {tr("Скопировать путь")}
              </button>
            )}
            {(!selection || (menu.row.file && !selection.cloud)) && (
              <button
                onClick={() => {
                  guards.ask({
                    path: path(menu.row),
                    module: selection ? "files" : "space",
                  });
                  setMenu(undefined);
                }}
              >
                <ShieldPlus size={16} />
                {tr("Добавить в исключения")}
              </button>
            )}
            {onDeleted && (
              <>
                <button onClick={() => inspect(menu.row, false)}>
                  <InfoIcon size={16} />
                  {tr("Сведения")}
                </button>
                <div className="lensDivider" />
                <button
                  className="diskRemove"
                  disabled={!!menu.row.blocked}
                  onClick={() => inspect(menu.row, true)}
                >
                  <TrashRed size={16} />
                  {tr("Удалить… ")}
                  <kbd>Del</kbd>
                </button>
                {menu.row.blocked && <small>{tr(menu.row.blocked)}</small>}
              </>
            )}
          </div>,
          document.body,
        )}
      {action && onDeleted && (
        <DiskAction
          key={action.batch?.join(",") ?? "single"}
          batch={action.batch}
          onWriting={onWriting}
          view={current.id}
          unmark={(id) => {
            const next = new Map(marks);
            next.delete(id);
            setMarks(next);
            if (!next.size) setAction(undefined);
            else
              setAction({
                ...action,
                batch: [...next.keys()],
                row: [...next.values()][0].row,
              });
          }}
          item={action.row}
          refreshed={(home, parent, entries) => {
            refreshed?.(home);
            setMarks((previous) => {
              const next = new Map(previous);
              for (const { item, path } of entries)
                if (next.has(item.id)) next.set(item.id, { row: item, path });
              return next;
            });
            if (parent.current.id !== current.id) {
              const trail = parent.trail.map(({ id }) => ({
                id,
                offset: 0,
                omitted: 0,
                query: "",
              }));
              target.current = { entries: trail, at: trail.length - 1 };
              setHistory(target.current);
              search("");
              setPage(parent);
            } else if (pos.query || pos.offset) {
              void fetchLevel(history, pos.query);
            } else setPage(parent);
          }}
          cloud={cloud}
          path={path(action.row)}
          remove={action.remove}
          token={page.token}
          close={() => {
            setAction(undefined);
            trigger.current?.focus({ preventScroll: true });
          }}
          cancelled={() => notify(tr("Проверка отменена. Ничего не удалено."))}
          changed={(result) => {
            const remaining = new Set(result.remaining);
            setMarks(new Map([...marks].filter(([id]) => remaining.has(id))));
            clearTimeout(timer.current);
            seq.current++;
            const entries = result.parent.trail.map(({ id }) => ({
              id,
              query: "",
              offset: 0,
              omitted: 0,
            }));
            target.current = { entries, at: entries.length - 1 };
            setHistory(target.current);
            setLoading(false);
            setPage(result.parent);
            search("");
            pin(undefined);
            highlight(undefined);
            onDeleted(result);
          }}
        />
      )}
    </div>
  );
}

export function PersonalLens({
  report,
  cloud = false,
  selection,
  notify,
  show,
  motion,
  clear,
  remove,
  total,
}: {
  report: Report;
  cloud?: boolean;
  selection: NonNullable<Props["selection"]>;
  notify: Props["notify"];
  show: (id: string) => void;
  motion: boolean;
  clear: () => void;
  remove: () => void;
  total: number;
}) {
  const tree = useMemo(
    () => personalTree(report, cloud),
    [report, cloud, locale()],
  );
  return (
    <Lens
      key={String(report.files[0]?.id) + ":" + report.files.length}
      root={tree.root}
      read={tree.read}
      motion={motion}
      notify={notify}
      selection={{
        ...selection,
        cloud,
        children: cloud ? tree.branch : undefined,
      }}
      reveal={(row) => row.file && show(row.file.id)}
      footer={
        cloud && report.sync?.release === false ? null : (
          <footer>
            <div>
              <b>
                {selection.selected.size ? (
                  <>
                    {tr("Выбрано ")}
                    {selection.selected.size}{" "}
                    <span className="readout">
                      {cloud ? tr("На ПК ") : ""}
                      {size(total)}
                    </span>
                  </>
                ) : (
                  tr("Ничего не выбрано")
                )}
              </b>
              {selection.selected.size > 0 && (
                <button className="link" onClick={clear}>
                  {tr("Снять выбор")}
                </button>
              )}
            </div>
            <button
              className={cloud ? "soft accent" : "soft danger"}
              disabled={!selection.selected.size || selection.busy}
              onClick={remove}
            >
              {cloud ? <FolderGlyph open size={16} /> : <TrashRed size={16} />}
              {cloud ? tr("Только в облаке") : tr("Удалить")}
            </button>
          </footer>
        )
      }
    />
  );
}
