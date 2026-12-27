import { FolderGlyph } from "./StorageArt";
import { InspectButton, Keep, Look } from "./Media";
import { useContext } from "react";
import { Protect } from "./Safety";
import { useMemo, useState } from "react";
import { ChevronRight, Copy, File, LockKeyhole } from "lucide-react";
import { kinds, size, sum, type Item } from "./api";
import { locale, tr } from "./i18n";
import "./fileTree.css";

export type Leftover = {
  id: string;
  app: string;
  root: string;
  keep_root: boolean;
  path: string;
  size: number;
  modified: number;
  reason: string;
};
type Entry = Item | Leftover;
type Group<T extends Entry> = {
  key: string;
  name: string;
  path: string;
  files: T[];
  duplicate?: boolean;
  multiple?: boolean;
};
type Options<T extends Entry> = {
  files: T[];
  selected: Set<string>;
  mark: (files: T[], value: boolean) => void;
  folders?: Record<string, string>;
  duplicates?: boolean;
  sort?: string;
  blocked?: (f: T) => boolean;
  busy?: boolean;
  reveal?: (f: T) => void;
  keep?: (item: Item) => void;
  pins?: Record<number, string>;
  searching?: boolean;
};
const batch = 80;
const plurals = {
  ru: new Intl.PluralRules("ru"),
  en: new Intl.PluralRules("en"),
};
function fileCount(n: number, copies = false) {
  const form = plurals[locale()].select(n);
  const unit = copies
    ? form === "one"
      ? tr("копия")
      : form === "few"
        ? tr("копии")
        : tr("копий")
    : form === "one"
      ? tr("файл")
      : form === "few"
        ? tr("файла")
        : tr("файлов");
  return num(n) + " " + unit;
}
function name(path: string) {
  return path.split(/[\\/]/).at(-1)!;
}
function base(f: Entry, folders?: Record<string, string>) {
  return "root" in f
    ? f.root
    : (folders?.[f.kind] ?? f.path.slice(0, f.path.lastIndexOf("\\"))).replace(
        /[\\/]+$/,
        "",
      );
}

// Build a single level on demand. A branch always holds the entire filtered
// selection, including children beyond the display limit.
function level<T extends Entry>(
  files: T[],
  options: Options<T>,
  parent?: Group<T>,
) {
  const groups = new Map<string, Group<T>>();
  const leaves: T[] = [];
  const { folders, duplicates, sort } = options;
  for (const f of files) {
    let key: string, label: string, path: string;
    if (!parent) {
      path = base(f, folders);
      if ("app" in f) {
        label = f.app;
        key = "app:" + label.toLowerCase();
      } else if (duplicates) {
        label = name(f.path);
        key = "duplicate:" + f.group;
        path = "";
      } else {
        label = kinds[f.kind] || name(path);
        key = "folder:" + f.kind + ":" + path;
      }
    } else if (parent.multiple) {
      path = base(f, folders);
      label = path.split(/[\\/]/).slice(-2).join(" › ");
      key = path;
    } else {
      const remainder = f.path.slice(parent.path.length + 1);
      const end = remainder.search(/[\\/]/);
      if (parent.duplicate || end < 0) {
        leaves.push(f);
        continue;
      }
      label = remainder.slice(0, end);
      path = f.path.slice(0, parent.path.length + 1 + end);
      key = path;
    }
    const group = groups.get(key);
    if (group) {
      group.files.push(f);
      if (group.path !== path) group.multiple = true;
    } else
      groups.set(key, {
        key,
        name: label,
        path,
        files: [f],
        duplicate: !parent && duplicates,
      });
  }
  const rows = Array.from(groups.values(), (g) => ({
    ...g,
    total: sum(g.files),
  }));
  if (sort === "name")
    rows.sort((a, b) => a.name.localeCompare(b.name, locale()));
  else if (sort !== "date") rows.sort((a, b) => b.total - a.total);
  return { rows, leaves };
}

function TreeLevel<T extends Entry>({
  options,
  parent,
  depth = 0,
}: {
  options: Options<T>;
  parent?: Group<T>;
  depth?: number;
}) {
  const { files, selected, mark, blocked, reveal, busy, searching } = options;
  const openFile = useContext(Look);
  const [limit, more] = useState(batch);
  const [changes, setChanges] = useState(new Map<string, boolean>());
  const { rows, leaves } = useMemo(
    () => level(parent?.files ?? files, options, parent),
    [
      files,
      parent,
      options.folders,
      options.sort,
      options.duplicates,
      locale(),
    ],
  );
  const indent = { marginInlineStart: Math.min(depth, 6) * 17 };
  return (
    <>
      {rows.slice(0, limit).map((g) => {
        const checked = g.files.filter((f) => selected.has(f.id)).length;
        const available = g.files.some(
          (f) => !selected.has(f.id) && !blocked?.(f),
        );
        const all = checked > 0 && !available;
        const some = checked > 0 && !all;
        const open =
          changes.get(g.key) ??
          ((g.duplicate || searching) && files.length <= batch);
        const toggle = () =>
          setChanges((prev) => new Map(prev).set(g.key, !open));
        const first = g.files[0];
        const lost = "app" in first;
        const locked =
          lost &&
          depth === 0 &&
          g.files.some((f) => "keep_root" in f && f.keep_root);
        const description = g.duplicate
          ? tr("Группа копий ") + (first as Item).group
          : g.multiple
            ? tr("Расположений: ") + new Set(g.files.map((f) => base(f))).size
            : g.path;
        return (
          <div key={g.key} className="treeGroup">
            <div
              className={
                "line treeBranch" +
                (depth === 0 && lost ? " orphan" : "") +
                (some ? " mixed" : "")
              }
            >
              <input
                style={indent}
                type="checkbox"
                ref={(el) => {
                  if (el) el.indeterminate = some;
                }}
                aria-label={tr("Выбрать ветку · ") + g.name}
                disabled={busy || (!available && !checked)}
                checked={all}
                onChange={() => mark(g.files, !all)}
              />
              <button
                className="branchToggle"
                aria-expanded={!!open}
                aria-label={g.name}
                title={description}
                onClick={toggle}
                onKeyDown={(e) => {
                  if (
                    (e.key === "ArrowLeft" && open) ||
                    (e.key === "ArrowRight" && !open)
                  ) {
                    e.preventDefault();
                    toggle();
                  }
                }}
              >
                <ChevronRight className="branchArrow" size={16} />
                {g.duplicate ? (
                  <Copy className="treeFolder" size={20} />
                ) : (
                  <FolderGlyph open={!!open} size={22} />
                )}
                <span className="text">
                  <b>{g.name}</b>
                  {depth === 0 && <small>{description}</small>}
                </span>
                {locked && (
                  <span
                    className="treeLock"
                    title={tr("Часть данных останется в папке")}
                  >
                    <LockKeyhole size={15} />
                  </span>
                )}
                <small>
                  {checked > 0 && checked < g.files.length
                    ? num(checked) + tr(" из ") + num(g.files.length)
                    : fileCount(g.files.length, g.duplicate)}
                </small>
                <b>{size(g.total)}</b>
              </button>
              {!g.multiple && !g.duplicate && g.path && (
                <Protect
                  path={g.path}
                  module={"app" in first ? "lost" : "files"}
                />
              )}
              {g.duplicate && (
                <Protect
                  paths={g.files.map((f) => f.path)}
                  module="files"
                  label={tr("Группа копий ") + (first as Item).group}
                />
              )}
            </div>
            {open && (
              <TreeLevel options={options} parent={g} depth={depth + 1} />
            )}
          </div>
        );
      })}
      {leaves.slice(0, Math.max(0, limit - rows.length)).map((f) => {
        const kept = !!blocked?.(f);
        const Icon = "group" in f && f.group ? Copy : File;
        const info = "app" in f ? tr(f.reason) : f.path;
        return (
          <div
            key={f.id}
            tabIndex={"kind" in f && f.kind !== "cloud" ? 0 : undefined}
            onKeyDown={(e) => {
              if (
                e.key === " " &&
                e.currentTarget === e.target &&
                "kind" in f &&
                f.kind !== "cloud"
              ) {
                e.preventDefault();
                e.stopPropagation();
                openFile(f, parent?.files);
              }
            }}
            className={"line file treeLeaf" + (kept ? " kept" : "")}
          >
            <label title={"app" in f ? f.path + " · " + info : f.path}>
              <input
                style={indent}
                type="checkbox"
                disabled={busy || kept}
                aria-label={f.path}
                checked={selected.has(f.id)}
                onChange={(e) => mark([f], e.target.checked)}
              />
              <Icon size={18} />
              <span className="text">
                <b>{name(f.path)}</b>
                <small>{info}</small>
              </span>
            </label>
            <small>
              {kept
                ? tr("Эта копия останется")
                : new Date(f.modified / 1e6).toLocaleDateString(locale())}
            </small>
            <b>{size(f.size)}</b>
            {"group" in f && f.group && options.keep && (
              <Keep
                item={f}
                keep={options.keep}
                active={options.pins?.[f.group] === f.id}
              />
            )}
            {"kind" in f && f.kind !== "cloud" && (
              <InspectButton item={f} group={parent?.files} />
            )}
            <Protect path={f.path} module={"app" in f ? "lost" : "files"} />
            {reveal && (
              <button
                className="plain"
                title={tr("Открыть папку")}
                aria-label={tr("Открыть папку") + " · " + f.path}
                onClick={() => reveal(f)}
              >
                <FolderGlyph open size={17} />
              </button>
            )}
          </div>
        );
      })}
      {rows.length + leaves.length > limit && (
        <button className="soft moreFiles" onClick={() => more(limit + batch)}>
          {tr("Показать ещё")}
        </button>
      )}
    </>
  );
}

const num = (n: number) => n.toLocaleString(locale());
export function FileTree<T extends Entry>(props: Options<T>) {
  return (
    <div className="fileTree">
      <TreeLevel options={props} />
    </div>
  );
}

function ReviewPaths({ files, root }: { files: Entry[]; root: string }) {
  const [limit, setLimit] = useState(batch);
  return (
    <>
      {files.slice(0, limit).map((f) => (
        <small key={f.id} title={f.path}>
          {f.path.toLowerCase().startsWith(root.toLowerCase() + "\\")
            ? f.path.slice(root.length + 1)
            : f.path}
        </small>
      ))}
      {files.length > limit && (
        <button className="link" onClick={() => setLimit(limit + batch)}>
          {tr("Показать ещё")}
        </button>
      )}
    </>
  );
}

export function ReviewTree({
  files,
  folders,
}: {
  files: Entry[];
  folders?: Record<string, string>;
}) {
  const groups = new Map<string, Entry[]>();
  for (const file of files) {
    const path = base(file, folders);
    const group = groups.get(path);
    if (group) group.push(file);
    else groups.set(path, [file]);
  }
  return (
    <div className="review branchReview">
      {[...groups].map(([path, items]) => (
        <details key={path} open={files.length <= 5}>
          <summary>
            {path}{" "}
            <span>
              {" "}
              · {fileCount(items.length)} · {size(sum(items))}
            </span>
          </summary>
          <ReviewPaths files={items} root={path} />
        </details>
      ))}
    </div>
  );
}
