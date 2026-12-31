import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "./Glyphs";

export function Select({
  label,
  options,
  value,
  change,
}: {
  label: string;
  options: Record<string, string>;
  value: string;
  change: (key: string) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const entries = Object.entries(options);
  const current = Math.max(
    0,
    entries.findIndex(([k]) => k === value),
  );
  const [index, focus] = useState<number | null>(null);
  const open = index !== null;
  const [position, setPosition] = useState({
    top: 0,
    left: 0,
    width: 0,
    maxHeight: 0,
  });
  function close() {
    focus(null);
  }
  function commit(i: number) {
    change(entries[i][0]);
    close();
    ref.current?.focus();
  }
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const r = ref.current!.getBoundingClientRect();
      const ctx = document.createElement("canvas").getContext("2d");
      let textWidth = 0;
      if (ctx) {
        const style = getComputedStyle(ref.current!);
        ctx.font = "600 " + style.fontSize + " " + style.fontFamily;
        textWidth = Math.max(
          0,
          ...Object.values(options).map(
            (label) => ctx.measureText(label).width,
          ),
        );
      }
      const width = Math.min(
        Math.max(166, r.width, Math.ceil(textWidth) + 74),
        innerWidth - 24,
      );
      const below = innerHeight - r.bottom - 15,
        above = r.top - 15;
      const h = menu.current!.scrollHeight + 2;
      const flip = below < h && above > below;
      const maxHeight = Math.max(60, flip ? above : below);
      menu.current?.toggleAttribute("data-above", flip);
      setPosition({
        left: Math.max(12, Math.min(innerWidth - width - 12, r.right - width)),
        width,
        top: flip ? r.top - 6 - Math.min(maxHeight, h) : r.bottom + 6,
        maxHeight,
      });
    }
    function outside(e: Event) {
      if (
        !menu.current?.contains(e.target as Node) &&
        !ref.current?.contains(e.target as Node)
      )
        close();
    }
    function scroll(e: Event) {
      if (menu.current?.contains(e.target as Node)) return;
      // The settings pane may finish bringing the trigger into view after
      // pointerdown. Keep the menu attached until its anchor leaves the pane.
      const trigger = ref.current;
      if (!trigger) return;
      const r = trigger.getBoundingClientRect();
      const pane = trigger.closest(".scroll")?.getBoundingClientRect();
      if (
        r.bottom <= (pane?.top ?? 0) ||
        r.top >= (pane?.bottom ?? innerHeight)
      )
        close();
      else place();
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("focusin", outside, true);
    window.addEventListener("scroll", scroll, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("focusin", outside, true);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [open, entries.length]);
  useEffect(() => {
    if (open)
      menu.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index, open]);
  return (
    <>
      <button
        className="choice"
        type="button"
        ref={ref}
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? id + "-" + index : undefined}
        onClick={() => focus(open ? null : current)}
        onKeyDown={(e) => {
          if (e.key === "Tab") {
            close();
            return;
          }
          if (e.key === "Escape") {
            if (open) {
              e.stopPropagation();
              close();
            }
            return;
          }
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (open) commit(index);
            else focus(current);
            return;
          }
          if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
            e.preventDefault();
            focus(
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? entries.length - 1
                  : !open
                    ? current
                    : (index +
                        (e.key === "ArrowDown" ? 1 : -1) +
                        entries.length) %
                      entries.length,
            );
          } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
            const n = entries.findIndex(([, v]) =>
              v.toLowerCase().startsWith(e.key.toLowerCase()),
            );
            if (n >= 0) focus(n);
          }
        }}
      >
        {options[value]}
        <ChevronDown size={16} />
      </button>
      {open &&
        createPortal(
          <div
            className="choices popupSurface"
            ref={menu}
            role="listbox"
            aria-label={label}
            id={id}
            style={position}
            onMouseDown={(e) => e.preventDefault()}
          >
            {entries.map(([key, title], i) => (
              <div
                id={id + "-" + i}
                key={key}
                role="option"
                aria-selected={key === value}
                className={index === i ? "highlight" : ""}
                onPointerMove={() => focus(i)}
                onClick={() => commit(i)}
              >
                {title}
                {key === value && <Check size={16} />}
              </div>
            ))}
          </div>,
          ref.current?.closest("dialog") ?? document.body,
        )}
    </>
  );
}

// Find the pane that actually scrolls. A file tree, a review dialog and
// a sheet can each have an independent scroll position inside one window.
function scrollParent(target: HTMLElement) {
  for (let el = target.parentElement; el; el = el.parentElement) {
    if (["auto", "scroll"].includes(getComputedStyle(el).overflowY)) return el;
  }
  return null;
}

export function ListEnd({
  cursor,
  load,
  distance = 240,
  onScrollOnly = false,
}: {
  cursor: number;
  load: () => void;
  distance?: number;
  onScrollOnly?: boolean;
}) {
  const edge = useRef<HTMLDivElement>(null);
  const reach = useEffectEvent(load);
  useLayoutEffect(() => {
    const target = edge.current!;
    const root = scrollParent(target);
    let live = true;
    const observer = new IntersectionObserver(
      (entries) => {
        const last = entries.at(-1);
        if (
          !live ||
          !last?.isIntersecting ||
          !last.boundingClientRect.width ||
          document.hidden
        )
          return;
        // A re-render, a wheel burst or an overlapping resize must never
        // ask for the same page twice. Only a new cursor rearms the edge.
        live = false;
        observer.disconnect();
        reach();
      },
      { root, rootMargin: "0px 0px " + distance + "px 0px" },
    );
    function watch() {
      if (live && !document.hidden) observer.observe(target);
      else observer.disconnect();
    }
    function arm() {
      watch();
      document.addEventListener("visibilitychange", watch);
    }
    // A filtered remote view can contain just one row. Do not fetch an
    // entire account just because the user typed a search term.
    if (onScrollOnly && root)
      root.addEventListener("scroll", arm, { once: true });
    else arm();
    return () => {
      live = false;
      root?.removeEventListener("scroll", arm);
      document.removeEventListener("visibilitychange", watch);
      observer.disconnect();
    };
  }, [cursor, distance, onScrollOnly]);
  return <div ref={edge} className="listEnd" aria-hidden="true" />;
}

// The scrollbar floats over the row padding. It never reduces the painted width.
export function ScrollBox({
  children,
  label,
}: {
  children: ReactNode;
  label: string;
}) {
  const pane = useRef<HTMLDivElement>(null),
    track = useRef<HTMLDivElement>(null),
    thumb = useRef<HTMLDivElement>(null);
  const grab = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = pane.current!,
      t = track.current!,
      b = thumb.current!;
    function sync() {
      const range = el.scrollHeight - el.clientHeight;
      t.hidden = range <= 1;
      if (t.hidden) return;
      const height = Math.max(
        25,
        (t.clientHeight * el.clientHeight) / el.scrollHeight,
      );
      b.style.height = height + "px";
      b.style.transform =
        "translateY(" +
        ((t.clientHeight - height) * el.scrollTop) / range +
        "px)";
    }
    sync();
    const resize = new ResizeObserver(sync);
    resize.observe(el);
    resize.observe(el.firstElementChild!);
    el.addEventListener("scroll", sync);
    return () => {
      resize.disconnect();
      el.removeEventListener("scroll", sync);
    };
  }, []);
  function drag(y: number) {
    const t = track.current!,
      b = thumb.current!,
      el = pane.current!;
    if (grab.current === null) return;
    const dy = y - t.getBoundingClientRect().top - grab.current;
    el.scrollTop =
      (dy / Math.max(1, t.clientHeight - b.offsetHeight)) *
      (el.scrollHeight - el.clientHeight);
  }
  return (
    <div className="scrollBox">
      <div
        ref={pane}
        className="scroll"
        tabIndex={0}
        role="region"
        aria-label={label}
      >
        <div className="scrollContent">{children}</div>
      </div>
      <div
        ref={track}
        className="scrollTrack"
        aria-hidden="true"
        hidden
        onPointerDown={(e) => {
          const b = thumb.current!;
          grab.current =
            e.target === b
              ? e.clientY - b.getBoundingClientRect().top
              : b.offsetHeight / 2;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(e.clientY);
        }}
        onPointerMove={(e) => drag(e.clientY)}
        onLostPointerCapture={() => {
          grab.current = null;
        }}
        onWheel={(e) => {
          pane.current!.scrollTop += e.deltaY;
        }}
      >
        <div ref={thumb} />
      </div>
    </div>
  );
}
