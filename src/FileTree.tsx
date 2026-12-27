import { menuKey, type FileMenu } from "./Actions";
import { FolderGlyph } from "./StorageArt";
import {
  band,
  setupLabel,
  fileDate,
  type Grouping,
  type ClockKey,
  type Setup,
} from "./fileFacts";
import { InspectButton, Keep, Look, Thumbnail, typeOf } from "./Media";
import { useContext } from "react";
import { Protect } from "./Safety";
import { useMemo, useState, useId, type KeyboardEvent } from "react";
import { ChevronRight, Copy, File, LockKeyhole } from "./Glyphs";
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
  menu?: FileMenu;
  ascending?: boolean;
  grouping?: Grouping;
  clock?: ClockKey;
  groupOrder?: string;
  installers?: Map<string, Setup>;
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
  const virtual =
    !parent &&
    !duplicates &&
    !!options.grouping &&
    options.grouping !== "folder";
  for (const f of files) {
    let key: string, label: string, path: string;
    if (!parent) {
      path = base(f, folders);
      if ("app" in f) {
        label = f.app;
        key = "app" + label.toLowerCase();
      } else if (duplicates) {
        label = name(f.path);
        key = "duplicate" + f.group;
        path = "";
      } else if (virtual) {
        label = band(f, options.grouping!, options.clock ?? "modified");
        key = "band" + label;
        path = "";
      } else {
        label = kinds[f.kind] || name(path);
        key = "folder" + f.kind + ":" + path;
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
        multiple: virtual,
      });
  }
  const rows = Array.from(groups.values(), (g) => ({
    ...g,
    total: sum(g.files),
  }));
  const by = duplicates && !parent ? options.groupOrder : sort;
  const sign =
    duplicates && !parent
      ? by === "name"
        ? 1
        : -1
      : options.ascending
        ? 1
        : -1;
  const time = (g: Group<T>) =>
    g.files.reduce(
      (n, f) =>
        Math.max(
          n,
          "kind" in f
            ? (fileDate(f, options.clock ?? "modified") ?? 0)
            : f.modified / 1e6,
        ),
      0,
    );
  rows.sort((a, b) => {
    const diff =
      by === "name"
        ? a.name.localeCompare(b.name, locale(), { numeric: true })
        : by === "path"
          ? a.path.localeCompare(b.path, locale(), { numeric: true })
          : by === "date"
            ? time(a) - time(b)
            : by === "count"
              ? a.files.length - b.files.length
              : by === "savings"
                ? a.total - a.files[0].size - (b.total - b.files[0].size)
                : a.total - b.total;
    return sign * diff;
  });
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
  const prefix = useId();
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
      options.groupOrder,
      options.ascending,
      options.grouping,
      options.clock,
      options.duplicates,
      locale(),
    ],
  );
  const indent = { marginInlineStart: Math.min(depth, 6) * 17 };
  return (
    <>
      {rows.slice(0, limit).map((g, position) => {
        const childId = prefix + "-items-" + position;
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
        const pinned =
          "group" in first && first.group
            ? options.pins?.[first.group]
            : undefined;
        const best = g.duplicate
          ? (g.files.find((f) => f.id === pinned) ??
            g.files
              .filter((f) => !selected.has(f.id))
              .sort((a, b) => b.modified - a.modified)[0])
          : undefined;
        const explanation = pinned
          ? tr("Закреплённая копия остаётся")
          : tr("Оставим самую новую копию");
        const locked =
          lost &&
          depth === 0 &&
          g.files.some((f) => "keep_root" in f && f.keep_root);
        const description = g.duplicate
          ? tr("Оставить") +
            " " +
            size(first.size) +
            ", " +
            tr("Экономия до").toLocaleLowerCase(locale()) +
            " " +
            size(Math.max(0, g.total - first.size))
          : g.multiple
            ? tr("Расположений ") + new Set(g.files.map((f) => base(f))).size
            : g.path;
        return (
          <div
            key={g.key}
            className="treeGroup"
            role="treeitem"
            aria-level={depth + 1}
            aria-expanded={!!open}
            aria-label={g.name}
            aria-checked={some ? "mixed" : all}
          >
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
                aria-label={tr("Выбрать ветку ") + g.name}
                disabled={busy || (!available && !checked)}
                checked={all}
                onChange={() => mark(g.files, !all)}
              />
              <button
                className="branchToggle"
                aria-expanded={!!open}
                aria-controls={open ? childId : undefined}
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
                  !lost && typeOf(first) === "image" ? (
                    <span className="treeThumb">
                      <Thumbnail item={first} />
                    </span>
                  ) : (
                    <Copy className="treeFolder" size={20} />
                  )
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
              {g.duplicate && best && g.files.length > 1 && (
                <button
                  className="link selectExtras"
                  title={explanation + " " + best.path}
                  aria-label={
                    (checked ? tr("Снять выбор") : tr("Выбрать лишние")) +
                    " " +
                    g.name
                  }
                  onClick={() =>
                    checked
                      ? mark(g.files, false)
                      : mark(
                          g.files.filter((f) => f.id !== best.id),
                          true,
                        )
                  }
                >
                  {checked ? tr("Снять") : tr("Лишние")}
                </button>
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
              <div id={childId} role="group">
                <TreeLevel options={options} parent={g} depth={depth + 1} />
              </div>
            )}
          </div>
        );
      })}
      {leaves.slice(0, Math.max(0, limit - rows.length)).map((f) => {
        const kept = !!blocked?.(f);
        const Icon = "group" in f && f.group ? Copy : File;
        const info =
          "app" in f
            ? tr(f.reason)
            : options.installers
              ? setupLabel(options.installers.get(f.id)) + " " + f.path
              : f.path;
        const stamp =
          "kind" in f
            ? fileDate(f, options.clock ?? "modified")
            : f.modified / 1e6;
        return (
          <div
            key={f.id}
            role="treeitem"
            aria-level={depth + 1}
            aria-label={f.path}
            aria-checked={selected.has(f.id)}
            tabIndex={0}
            onContextMenu={(e) => {
              if ("kind" in f)
                options.menu?.(e, f, parent?.files as Item[] | undefined);
            }}
            onKeyDown={(e) => {
              if (menuKey(e) && "kind" in f)
                options.menu?.(e, f, parent?.files as Item[] | undefined);
              if (
                e.key === " " &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey &&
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
            <label title={"app" in f ? f.path + " " + info : f.path}>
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
                : stamp
                  ? new Date(stamp).toLocaleDateString(locale())
                  : "—"}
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
                aria-label={tr("Открыть папку") + " " + f.path}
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

function navigate(e: KeyboardEvent<HTMLDivElement>) {
  if (
    e.defaultPrevented ||
    e.metaKey ||
    e.altKey ||
    !(e.target instanceof HTMLElement)
  )
    return;
  const item = e.target.closest<HTMLElement>(".treeLeaf,.treeBranch");
  if (!item || !e.currentTarget.contains(item)) return;
  const rows = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>(".treeLeaf,.treeBranch"),
  );
  const index = rows.indexOf(item);
  const toggle = item.querySelector<HTMLButtonElement>(".branchToggle");
  let target: HTMLElement | undefined;
  if (e.key === "ArrowDown") target = rows[index + 1];
  else if (e.key === "ArrowUp") target = rows[index - 1];
  else if (e.key === "Home") target = rows[0];
  else if (e.key === "End") target = rows.at(-1);
  else if (e.key === "ArrowRight" && toggle) {
    if (toggle.getAttribute("aria-expanded") === "false") toggle.click();
    else target = rows[index + 1];
  } else if (e.key === "ArrowLeft") {
    if (toggle?.getAttribute("aria-expanded") === "true") toggle.click();
    else
      target =
        item.parentElement
          ?.closest('[role="group"]')
          ?.parentElement?.querySelector<HTMLElement>(":scope > .treeBranch") ??
        undefined;
  } else if (e.key === " " && e.ctrlKey) {
    item
      .querySelector<HTMLInputElement>('input[type="checkbox"]:enabled')
      ?.click();
  } else return;
  e.preventDefault();
  const destination =
    target?.querySelector<HTMLElement>(".branchToggle") ??
    target?.querySelector<HTMLElement>('input[type="checkbox"]:enabled') ??
    target;
  destination?.focus({ preventScroll: true });
  destination?.scrollIntoView({ block: "nearest" });
}
const num = (n: number) => n.toLocaleString(locale());
export function FileTree<T extends Entry>(props: Options<T>) {
  return (
    <div
      className="fileTree"
      role="tree"
      aria-multiselectable="true"
      aria-label={tr("Дерево файлов")}
      onKeyDown={navigate}
    >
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
            <ChevronRight className="disclosure" size={16} />
            <span className="reviewName">{path}</span>
            <span>{fileCount(items.length)}</span>
            <b>{size(sum(items))}</b>
          </summary>
          <ReviewPaths files={items} root={path} />
        </details>
      ))}
    </div>
  );
}
