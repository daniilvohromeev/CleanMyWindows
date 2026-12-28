import { fileCount } from "./i18n";
import { useState, type ReactNode } from "react";
import { ChevronRight } from "./Glyphs";
import { kinds, size, sum, type Item } from "./api";
import { tr } from "./i18n";
import rules from "./rules.json";

export const aiCache = (i: Item) =>
  [
    "cursor",
    "claude",
    "lmstudio",
    "windsurf",
    "cherryStudio",
    "zedCopilot",
  ].includes(i.kind.replace(/^rotation_/, ""));
export const logs = (i: Item) =>
  i.kind.startsWith("rotation_") || ["logs", "reports"].includes(i.kind);
function owner(i: Item) {
  const path = i.path.toLowerCase().replaceAll("\\", "/");
  const policy = rules.rules.find(
    (r) =>
      r.kind === i.kind && path.includes("/" + r.folder.toLowerCase() + "/"),
  );
  return policy?.owner ?? kinds[i.kind] ?? i.kind;
}
export function cleanupFamily(i: Item) {
  if (i.kind.startsWith("rotation_")) return tr("Архивные журналы");
  if (["temp", "logs", "graphics", "reports"].includes(i.kind))
    return kinds[i.kind];
  return [tr("Кэш"), i.profile].filter(Boolean).join(" ");
}

type Props = {
  files: Item[];
  selected: Set<string>;
  mark: (rows: Item[], value: boolean) => void;
  render: (row: Item) => ReactNode;
  plan?: boolean;
};
function Section({
  files,
  selected,
  mark,
  name,
  depth,
  children,
  plan,
  category,
}: Omit<Props, "render"> & {
  name: string;
  depth: number;
  children: ReactNode;
  category?: string;
}) {
  const [expanded, show] = useState(true);
  const live = files.filter((f) => !f.locked);
  const picked = live.filter((f) => selected.has(f.id));
  const all = live.length > 0 && picked.length === live.length;
  return (
    <div className={"cleanupGroup" + (depth ? " nested" : "")}>
      <div className="line bulkRow">
        <input
          type="checkbox"
          checked={all}
          aria-label={tr("Выбрать группу") + " " + name}
          disabled={!live.length}
          ref={(el) => {
            if (el) el.indeterminate = !!picked.length && !all;
          }}
          onChange={() => mark(live, !all)}
        />
        <button
          className="branchToggle"
          aria-expanded={expanded}
          onClick={() => show(!expanded)}
        >
          <ChevronRight className="branchArrow" size={16} />
          <span className="text">
            <b>{name}</b>
            {category && <small>{category}</small>}
          </span>
          <small>
            {picked.length && picked.length < files.length
              ? picked.length + tr(" из ") + files.length
              : fileCount(files.length)}
          </small>
          <b>{size(sum(plan ? picked : files))}</b>
        </button>
      </div>
      {expanded && children}
    </div>
  );
}
function group(items: Item[], property: (i: Item) => string) {
  const map = new Map<string, Item[]>();
  for (const i of items) {
    const key = property(i);
    const list = map.get(key) ?? [];
    list.push(i);
    map.set(key, list);
  }
  return [...map.entries()];
}
function Contents({ files, render }: Pick<Props, "files" | "render">) {
  const [n, set] = useState(35);
  return (
    <>
      {files.slice(0, n).map(render)}
      {files.length > n && (
        <button className="link" onClick={() => set(n + 50)}>
          {tr("Показать ещё")}
        </button>
      )}
    </>
  );
}
export function CleanupGroups(props: Props) {
  return (
    <>
      {group(props.files, owner).map(([app, rows]) => {
        const families = group(rows, cleanupFamily);
        return (
          <Section
            {...props}
            key={app}
            files={rows}
            name={app}
            category={
              families.length === 1 && app !== families[0][0]
                ? families[0][0]
                : undefined
            }
            depth={0}
          >
            {families.length === 1 ? (
              <Contents files={rows} render={props.render} />
            ) : (
              families.map(([type, items]) => (
                <Section
                  {...props}
                  key={type}
                  name={type}
                  depth={1}
                  files={items}
                >
                  <Contents files={items} render={props.render} />
                </Section>
              ))
            )}
          </Section>
        );
      })}
    </>
  );
}
