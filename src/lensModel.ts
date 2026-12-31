import { tr } from "./i18n";
import { category, kinds, type Item, type Report } from "./api";

export type Row = {
  id: number;
  name: string;
  files: number;
  bytes: number;
  skipped: number;
  modified?: number;
  cloud?: number;
  folder: boolean;
  blocked?: string | null;
  file?: Item;
};
export type DiskPage = {
  resume?: DiskPage;
  checkedAt?: number;
  source?: import("./Storage").Source;
  token: string;
  path: string;
  trail: Row[];
  current: Row;
  matched_bytes: number;
  rows: Row[];
  matches: number;
};
export type ReadPage = (
  id: number,
  query: string,
  offset: number,
) => Promise<DiskPage>;

// Build only the personal view from already authorized scan items. Disk IDs
// are deliberately never used as file deletion IDs.
export function personalTree(report: Report, cloud = false) {
  const nodes: Row[] = [];
  const parents: number[] = [];
  const dirs = new Map<number, number[]>();
  const byName = new Map<string, number>();
  function add(name: string, parent: number, file?: Item) {
    const id = nodes.length;
    const node: Row = {
      name,
      id,
      folder: !file,
      files: file ? 1 : 0,
      bytes: file?.size || 0,
      skipped: 0,
      file,
    };
    nodes.push(node);
    parents.push(parent);
    dirs.get(parent)?.push(id);
    if (!file) dirs.set(id, []);
    return id;
  }
  add(
    cloud
      ? report.sync?.name || report.sync?.provider || tr("Облако")
      : tr("Мои файлы"),
    -1,
  );
  for (const file of report.files) {
    if (category(file) !== (cloud ? "cloud" : "files")) continue;
    const base = file.cloud?.root ?? report.folders?.[file.kind];
    const path = file.path.replaceAll("/", "\\");
    const prefix = base?.replaceAll("/", "\\").replace(/\\+$/, "");
    const parts =
      prefix && path.toLowerCase().startsWith(prefix.toLowerCase() + "\\")
        ? path.slice(prefix.length + 1).split("\\")
        : [path.split("\\").at(-1)!];
    const leaf = parts.pop()!;
    let parent = 0;
    const folderLabel = cloud
      ? base?.split(/[\\/]/).at(-1) || "OneDrive"
      : file.kind === "location"
        ? base
        : kinds[file.kind];
    for (const name of cloud && report.sync
      ? parts
      : [folderLabel || file.kind, ...parts]) {
      const key = parent + ":" + name;
      let child = byName.get(key);
      if (child === undefined) {
        child = add(name, parent);
        byName.set(key, child);
      }
      parent = child;
    }
    add(leaf, parent, file);
  }
  for (let i = nodes.length - 1; i > 0; i--) {
    const parent = nodes[parents[i]];
    parent.bytes += nodes[i].bytes;
    parent.files += nodes[i].files;
  }
  for (const children of dirs.values())
    children.sort((a, b) => nodes[b].bytes - nodes[a].bytes);
  function page(id: number, query: string, offset: number): DiskPage {
    const trail: Row[] = [];
    for (let i = id; i !== -1; i = parents[i]) trail.unshift(nodes[i]);
    const q = query.toLowerCase().trim();
    const children = dirs.get(id) ?? [];
    const hits = q
      ? children.filter((j) => nodes[j].name.toLowerCase().includes(q))
      : children;
    return {
      token: "personal",
      current: nodes[id],
      trail,
      path: trail.map((n) => n.name).join(" / "),
      rows: hits.slice(offset, offset + 100).map((i) => nodes[i]),
      matches: hits.length,
      matched_bytes: q
        ? hits.reduce((s, j) => s + nodes[j].bytes, 0)
        : nodes[id].bytes,
    };
  }
  return {
    root: page(0, "", 0),
    branch(id: number, query: string) {
      const q = query.toLowerCase().trim();
      const stack = (dirs.get(id) ?? []).filter((n) =>
        nodes[n].name.toLowerCase().includes(q),
      );
      const files: Item[] = [];
      while (stack.length) {
        const index = stack.pop()!;
        const r = nodes[index];
        if (r.file) files.push(r.file);
        else for (const child of dirs.get(index) ?? []) stack.push(child);
      }
      return files;
    },
    read: async (id: number, q: string, offset: number) => page(id, q, offset),
  };
}

type Circle = { x: number; y: number; r: number };
// Stay beside the highlighted circle. Prefer open space, then a position
// furthest from neighbouring icons. Never cover the target or any centre.
export function hintPosition(
  circles: Circle[],
  index: number,
  box: { width: number; height: number },
  width: number,
  height: number,
) {
  const anchor = circles[index];
  const pad = 8;
  const right = box.width - width - pad,
    bottom = box.height - height - pad;
  if (!anchor || right < pad || bottom < pad) return;
  let best: { x: number; y: number } | undefined;
  let score = Infinity;
  // Sample the perimeter of the rounded rectangle swept out by the hint.
  const test = (left: number, top: number) => {
    const x = Math.min(right, Math.max(pad, left));
    const y = Math.min(bottom, Math.max(pad, top));
    let cost = Math.hypot(anchor.x - x - width / 2, anchor.y - y - height / 2);
    for (const c of circles) {
      const d = Math.hypot(
        Math.max(x - c.x, 0, c.x - x - width),
        Math.max(y - c.y, 0, c.y - y - height),
      );
      if (c === anchor) {
        if (d < c.r + 5) return;
      } else {
        if (d < Math.min(c.r, 16)) return;
        cost += Math.max(0, c.r + 4 - d) * 8;
      }
    }
    if (cost < score) {
      score = cost;
      best = { x, y };
    }
  };
  const { x, y, r } = anchor;
  const radius = r + pad;
  for (const shift of [0.5, 0.25, 0.75, 0, 1]) {
    test(x - width * shift, y - radius - height);
    test(x - width * shift, y + radius);
    test(x - radius - width, y - height * shift);
    test(x + radius, y - height * shift);
  }
  for (const signX of [-1, 1])
    for (const signY of [-1, 1]) {
      for (const angle of [Math.PI / 6, Math.PI / 4, Math.PI / 3]) {
        test(
          x + signX * radius * Math.cos(angle) - (signX < 0 ? width : 0),
          y + signY * radius * Math.sin(angle) - (signY < 0 ? height : 0),
        );
      }
    }
  return best;
}

type Bounds = { x0: number; x1: number; y0: number; y1: number };
function include(b: Bounds, c: Circle): Bounds {
  return {
    x0: Math.min(b.x0, c.x - c.r),
    x1: Math.max(b.x1, c.x + c.r),
    y0: Math.min(b.y0, c.y - c.r),
    y1: Math.max(b.y1, c.y + c.r),
  };
}

// Place each successive circle tangent to two neighbors. Try several orientations
// and keep the most compact layout that fits the actual pane, without jitter.
export function pack(rows: Row[], width: number, height: number): Circle[] {
  if (!rows.length || width < 1 || height < 1) return [];
  const peak = Math.max(1, ...rows.map((n) => n.bytes));
  const gap = 0.065;
  const radii = rows.map(
    (n) => Math.max(0.17, Math.sqrt(n.bytes / peak)) + gap,
  );
  const w = Math.max(1, width - 18),
    h = Math.max(1, height - 18);
  let best: Circle[] = [],
    scale = 0;
  const extent = (b: Bounds) => Math.max((b.x1 - b.x0) / w, (b.y1 - b.y0) / h);
  for (const angle of [
    0,
    -0.26,
    0.26,
    -0.53,
    0.53,
    -0.79,
    0.79,
    -1.05,
    1.05,
    -1.32,
    1.32,
    Math.PI / 2,
  ]) {
    const placed = [{ x: 0, y: 0, r: radii[0] }];
    let b = include({ x0: 0, y0: 0, x1: 0, y1: 0 }, placed[0]);
    for (const r of radii.slice(1)) {
      let chosen: Circle | undefined,
        score = Infinity;
      function tryAt(x: number, y: number) {
        if (
          placed.some(
            (c) => (x - c.x) ** 2 + (y - c.y) ** 2 < (c.r + r) ** 2 - 1e-7,
          )
        )
          return;
        const next = include(b, { x, y, r });
        const cost =
          extent(next) +
          0.045 *
            (Math.hypot(x / w, y / h) +
              Math.hypot((next.x0 + next.x1) / w, (next.y0 + next.y1) / h));
        if (cost < score) {
          score = cost;
          chosen = { x, y, r };
        }
      }
      if (placed.length === 1) {
        const d = r + placed[0].r;
        tryAt(d * Math.cos(angle), d * Math.sin(angle));
      } else {
        for (let i = 0; i < placed.length; i++)
          for (let j = 0; j < i; j++) {
            const a = placed[i],
              c = placed[j];
            const dx = c.x - a.x,
              dy = c.y - a.y,
              d = Math.hypot(dx, dy);
            const u = r + a.r,
              v = r + c.r;
            if (d > u + v || d < Math.abs(u - v)) continue;
            const base = (u * u - v * v + d * d) / (2 * d),
              perp = Math.sqrt(Math.max(0, u * u - base * base));
            const x = a.x + (dx * base) / d,
              y = a.y + (dy * base) / d;
            tryAt(x - (dy * perp) / d, y + (dx * perp) / d);
            tryAt(x + (dy * perp) / d, y - (dx * perp) / d);
          }
      }
      const next = chosen ?? { x: b.x1 + r, y: 0, r };
      placed.push(next);
      b = include(b, next);
    }
    const factor = Math.min(
      1 / extent(b),
      Math.max(164, Math.min(w, h) * 0.365),
    );
    if (factor > scale + 0.0001) {
      scale = factor;
      // Each circle owns a separate, unpainted rim. Reserve at least six
      // physical CSS pixels per side, even in a dense or narrow layout.
      const inset = Math.max(6, gap * scale);
      best = placed.map((c) => ({
        x: width / 2 + (c.x - (b.x0 + b.x1) / 2) * scale,
        y: height / 2 + (c.y - (b.y0 + b.y1) / 2) * scale,
        r: Math.max(0, c.r * scale - inset),
      }));
    }
  }
  return best;
}
