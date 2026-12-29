import { flushSync } from "react-dom";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";

const system = matchMedia("(prefers-reduced-motion: reduce)");
let cancelTransition: (() => void) | undefined;
const subscribe = (change: () => void) => {
  system.addEventListener("change", change);
  return () => system.removeEventListener("change", change);
};
export function useMotion(enabled: boolean) {
  const reduced = useSyncExternalStore(subscribe, () => system.matches);
  const allow = enabled && !reduced;
  useEffect(() => {
    const visibility = () => {
      document.documentElement.toggleAttribute("data-paused", document.hidden);
      if (document.hidden || !allow) cancelTransition?.();
    };
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [allow]);
  return allow;
}

type Origin = { key: string; keyboard: boolean };
export const origin = (key: string): Origin => ({
  key,
  keyboard: !!document.activeElement?.matches(":focus-visible"),
});

function source(key: string) {
  return document.querySelector<HTMLElement>(
    key === "smart"
      ? ".complete .orb.review"
      : '.complete .module[data-section="' + key + '"]',
  );
}
// Give the selected result a continuous path to its detail view. Only
// non-destructive React navigation is allowed inside the transition callback.
export function revealResult(
  from: Origin,
  back: boolean,
  motion: boolean,
  change: () => void,
) {
  // Retire the previous pair synchronously before tagging a different tile.
  cancelTransition?.();
  const html = document.documentElement;
  const card = source(from.key);
  const stage = document.querySelector<HTMLElement>(
    "main > section:not([hidden])",
  );
  const focus = () => {
    if (!from.keyboard) return;
    const target = back
      ? source(from.key)
      : document.querySelector<HTMLElement>(".top .plain");
    (target?.querySelector<HTMLElement>(".moduleOpen") ?? target)?.focus({
      preventScroll: true,
    });
  };
  if (
    !motion ||
    system.matches ||
    !stage ||
    document.hidden ||
    (!back && !card)
  ) {
    flushSync(change);
    focus();
    return;
  }
  const commit = () => {
    flushSync(change);
    // Keep mount-only effects from replaying when the snapshot retires.
    const entered = document.querySelector<HTMLElement>(
      "main > section:not([hidden])",
    );
    if (entered && entered !== stage) entered.dataset.revealed = "";
    focus();
  };
  if (!document.startViewTransition) {
    // Older WebViews can still open the content without a clipped wipe.
    const r = card?.getBoundingClientRect();
    commit();
    const node = back
      ? source(from.key)
      : document.querySelector<HTMLElement>("main > .panel");
    if (!node) return;
    if (r)
      node.style.transformOrigin =
        r.x +
        r.width / 2 -
        stage.offsetLeft +
        "px " +
        (r.y + r.height / 2) +
        "px";
    const animation = node.animate(
      [
        { opacity: 0.3, transform: "scale(.93)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      { duration: 280, easing: "cubic-bezier(.2,.72,.26,1)" },
    );
    const reset = () => node.style.removeProperty("transform-origin");
    void animation.finished.then(reset, reset);
    return;
  }
  // Match the tile to the surface itself. Keep its illustration separate,
  // so it can travel between the tile and the header while the text changes.
  const tagged = new Set<HTMLElement>();
  function pair() {
    const tile = source(from.key);
    if (tile) {
      tile.dataset.paired = "";
      html.style.setProperty(
        "--flight-color",
        tile.style.getPropertyValue("--tint") || "#1598ed",
      );
      tagged.add(tile);
    }
  }
  pair();
  html.dataset.drill = back ? "return" : "expand";
  html.toggleAttribute("data-orb-origin", from.key === "smart");
  const trigger = document.startViewTransition(() => {
    commit();
    if (cancelTransition === skip) pair();
  });
  function skip() {
    trigger.skipTransition();
    release();
  }
  cancelTransition = skip;
  window.addEventListener("resize", skip);
  function release() {
    window.removeEventListener("resize", skip);
    if (cancelTransition !== skip) return;
    cancelTransition = undefined;
    delete html.dataset.drill;
    delete html.dataset.orbOrigin;
    html.style.removeProperty("--flight-color");
    for (const el of tagged) delete el.dataset.paired;
  }
  trigger.ready.catch(() => {});
  trigger.finished.then(release, release);
}

// Pair the running illustration with its results header before the first
// paint. A background scan never moves the user's current workspace.
export function useScanArrival(
  page: string,
  scanning: boolean,
  motion: boolean,
) {
  const last = useRef<DOMRect | undefined>(undefined);
  useLayoutEffect(() => {
    const from = last.current;
    last.current = undefined;
    if (!from || !motion || system.matches || scanning || document.hidden)
      return;
    const target = document.querySelector<SVGElement>(
      "main > .panel > header > .gem",
    );
    const panel = target?.closest<HTMLElement>(".panel");
    if (!target || !panel) return;
    const to = target.getBoundingClientRect();
    if (!to.width || !to.height) return;
    const dx = from.x - to.x + (from.width - to.width) / 2,
      dy = from.y - to.y + (from.height - to.height) / 2;
    const scale = Math.min(from.width / to.width, from.height / to.height);
    panel.dataset.scanArrival = "";
    const flight = target.animate(
      [
        {
          transform:
            "translate(" + dx + "px," + dy + "px) scale(" + scale + ")",
        },
        { transform: "none" },
      ],
      { duration: 540, easing: "cubic-bezier(.24,.75,.19,1)" },
    );
    const stop = () => flight.cancel();
    window.addEventListener("resize", stop);
    document.addEventListener("visibilitychange", stop);
    const release = () => {
      window.removeEventListener("resize", stop);
      document.removeEventListener("visibilitychange", stop);
    };
    void flight.finished.then(release, release);
    return () => {
      stop();
      release();
    };
  }, [page, scanning, motion]);
  return () => {
    if (!motion || document.hidden || system.matches) return;
    // Keep the five original drawings and their sizes. Percent positioning
    // follows the moving tracks all the way to the final corner.
    const board = document.querySelector<HTMLElement>(".care.checking");
    if (board) {
      const drawings = [
        ...board.querySelectorAll<SVGElement>(".module > .gem"),
      ];
      const boxes = drawings.map((el) => el.getBoundingClientRect());
      drawings.forEach((art, index) => {
        const rect = boxes[index];
        art.style.setProperty(
          "--last-side",
          Math.min(rect.width, rect.height) + "px",
        );
      });
      board.dataset.resolving = "";
      return;
    }
    last.current = document
      .querySelector(".welcome.running .art .gem")
      ?.getBoundingClientRect();
  };
}
