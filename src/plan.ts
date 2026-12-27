import { useState } from "react";
import { category, type Item } from "./api";

export function candidates(files: Item[], section: string) {
  return files.filter(
    (i) =>
      !i.locked &&
      !i.kind.startsWith("rotation_") &&
      !["logs", "reports"].includes(i.kind) &&
      category(i) === section &&
      (section === "privacy" ||
        (section === "clean" &&
          (i.kind !== "temp" || /\.(tmp|temp|cache)$/i.test(i.path)))),
  );
}

export function usePlanDraft() {
  const [selected, select] = useState(new Set<string>());
  const [declined, veto] = useState(new Set<string>());
  const [upgrades, update] = useState(new Set<string>());
  const [disable, toggle] = useState(new Set<string>());
  const [dns, flush] = useState(false);
  const [edited, dirty] = useState(false);

  // Keep suggestions separate from the explicit consent required by direct deletion.
  // A negative choice always overrides a suggestion, even across views.
  function decide(ids: string[], value: boolean) {
    if (!ids.length) return;
    dirty(true);
    const change = (before: Set<string>, add: boolean) => {
      const next = new Set(before);
      for (const id of ids)
        if (add) next.add(id);
        else next.delete(id);
      return next;
    };
    select((before) => change(before, value));
    veto((before) => change(before, !value));
  }
  function reset() {
    select(new Set());
    veto(new Set());
    update(new Set());
    toggle(new Set());
    flush(false);
    dirty(false);
  }
  return {
    selected,
    select,
    declined,
    decide,
    reset,
    upgrades,
    update,
    disable,
    toggle,
    dns,
    flush,
    dirty:
      edited || !!selected.size || !!upgrades.size || !!disable.size || dns,
  };
}
export type PlanDraft = ReturnType<typeof usePlanDraft>;
