// Dev-server fixtures. This module is excluded from the desktop build.
import type { DiskSample } from "./DiskProgress";
import { category, groupFor, type Item } from "./api";
let demoRemovalApproval: string[] = [];
const mb = 1024 ** 2;
const apps = [
  "Adobe Photoshop",
  "Blender",
  "Discord",
  "Figma",
  "Google Chrome",
  "Microsoft Edge",
  "Microsoft Teams",
  "Notion",
  "Spotify",
  "Visual Studio Code",
  "Zoom",
].map((name, i) => ({
  id: "app" + i,
  name,
  publisher: [
    "Adobe",
    "Blender Foundation",
    "Discord",
    "Figma",
    "Google",
    "Microsoft",
    "Microsoft",
    "Notion Labs",
    "Spotify",
    "Microsoft",
    "Zoom",
  ][i],
  size: [3805, 902, 529, 375, 318, 272, 264, 218, 156, 132, 88][i] * mb,
  version: [
    "26.1",
    "4.2",
    "1.0",
    "125.4",
    "141.0",
    "140.1",
    "2.1",
    "3.8",
    "1.2",
    "1.9",
    "6.0",
  ][i],
}));
const sys = {
  hostName: "DESKTOP",
  disk: "C:",
  os: "Windows 11 Pro",
  total: 512 * 1024 * mb,
  free: 183.6 * 1024 * mb,
  ram: 32 * 1024 * mb,
  available: 19.2 * 1024 * mb,
  cpu: 24,
  apps,
  processes: apps.slice(0, 8),
  startup: [
    "Discord",
    "Microsoft Edge",
    "OneDrive",
    "Spotify",
    "Steam",
    "Windows Security",
  ],
};
const list: [string, string, number, number?][] = [
  ["cloud", "OneDrive/Videos/Горы.mp4", 3820],
  ["cloud", "OneDrive/Documents/Проект.zip", 1744],
  ["cloud", "OneDrive/Pictures/Панорама.tiff", 210],
  ["cloud", "OneDrive/Documents/Presentation.pptx", 160],
  ["cloud", "OneDrive/Pictures/Portfolio.zip", 780],
  ["cloud", "OneDrive/Videos/Draft.mp4", 223],
  ["temp", "AppData/Local/Temp/setup.tmp", 1210],
  ["logs", "AppData/Local/CrashDumps/Editor.dmp", 341],
  ["graphics", "AppData/Local/D3DSCache/shaders.bin", 220],
  ["temp", "AppData/Local/Temp/update.tmp", 375],
  ["temp", "AppData/Local/Temp/install.log", 83],
  ["temp", "AppData/Local/Temp/preview.tmp", 51],
  ["temp", "AppData/Local/Temp/session.tmp", 42],
  ["chrome", "AppData/Local/Google/Chrome/User Data/Default/Cache/data_1", 631],
  ["edge", "AppData/Local/Microsoft/Edge/User Data/Default/Cache/data_2", 245],
  [
    "chrome",
    "AppData/Local/Google/Chrome/User Data/Profile 1/GPUCache/data_6",
    182,
  ],
  ["code", "AppData/Roaming/Code/GPUCache/editor.cache", 214],
  ["rotation_code", "AppData/Roaming/Code/logs/main.log.1", 2],
  ["claude", "AppData/Roaming/Claude/Code Cache/session.bin", 42],
  ["discord", "AppData/Roaming/discord/Cache/images.cache", 341],
  ["videos", "Videos/Путешествия/Исландия.mp4", 7420],
  ["downloads", "Downloads/Архивы/Архив.zip", 2813, 1],
  ["documents", "Documents/Проекты/Архив.zip", 2813, 1],
  ["pictures", "Pictures/Отпуск.raw", 1856],
  ["pictures", "Pictures/Alpine/Glacier.png", 19],
  ["pictures", "Pictures/Alpine/Glacier-small.jpg", 6],
  ["pictures", "Pictures/Alpine/Glacier-warm.jpg", 11],
  ["downloads", "Downloads/Blender.msi", 409],
  ["music", "Music/Студия.wav", 971],
  ["desktop", "Desktop/Презентация.pptx", 183],
  ["downloads", "Downloads/Макет.psd", 289, 2],
  ["desktop", "Desktop/Макет.psd", 289, 2],
];
const demoCloud = [
  {
    id: "personal",
    name: "OneDrive",
    kind: "personal",
    root: "C:\\Users\\Alex\\OneDrive",
    provider: "OneDrive",
    available: true,
    active: true,
    release: true,
    manual: false,
  },
  {
    id: "work",
    name: "OneDrive Studio",
    kind: "business",
    root: "D:\\OneDrive Studio",
    provider: "OneDrive",
    available: true,
    active: true,
    release: true,
    manual: false,
  },
  {
    id: "drop",
    name: "Dropbox",
    kind: "business",
    root: "D:\\Dropbox",
    provider: "Dropbox",
    available: true,
    active: true,
    release: false,
    manual: false,
  },
  {
    id: "apple",
    name: "iCloud Drive",
    kind: "registered",
    root: "C:\\Users\\Alex\\iCloudDrive",
    provider: "iCloud Drive",
    available: true,
    active: true,
    release: false,
    manual: false,
  },
];
let files: Item[] = list.map(([kind, path, n, g], i) => ({
  id: String(i),
  created:
    Date.now() -
    (kind === "downloads" && path.endsWith(".zip") ? 10 : 230) * 86400000,
  accessed: Date.now() - (kind === "cloud" && i === 1 ? 260 : i) * 86400000,
  origin:
    kind === "downloads" && path.endsWith("psd")
      ? "Telegram Web"
      : kind === "downloads" && path.endsWith("msi")
        ? "Microsoft Edge"
        : kind === "downloads" && path.endsWith(".zip")
          ? "Google Chrome"
          : undefined,
  path: ("C:/Users/Alex/" + path).replaceAll("/", "\\"),
  size: n * mb,
  modified: (Date.now() - (i + 1) * 20 * 86400000) * 1e6,
  kind,
  profile: ["chrome", "edge"].includes(kind)
    ? path.split("User Data/")[1].split("/")[0]
    : undefined,
  locked: kind === "discord",
  cloud:
    kind === "cloud"
      ? {
          root: demoCloud[0].root,
          account: "personal",
          provider: "OneDrive",
          local_bytes:
            i === 0 && location.search.includes("smallLocal")
              ? 512 * mb
              : i < 3
                ? n * mb
                : 0,
          status: ["local", "local", "local", "pinned", "online", "unknown"][i],
        }
      : undefined,
  group: g || null,
  staged: null,
}));
const localCopies = new Map<string, Item>();
let stopped = false;
const login = sys.startup.map((name, i) => ({
  id: String(i),
  name,
  source:
    i === 1 || i === 5
      ? "Все пользователи Run"
      : i === 2
        ? "Мой профиль Ярлык"
        : "Мой профиль Run",
  location: "C:\\Program Files\\" + name + "\\" + name + ".exe",
  enabled: i !== 3,
  editable: i !== 5 && i !== 1,
  broken: i === 4,
  status:
    i === 4
      ? "missing"
      : i === 1
        ? "disconnected"
        : i === 5
          ? "unknown"
          : "present",
  product: i < 4 ? name : undefined,
  publisher: i === 0 ? "Discord Inc." : undefined,
  origin: i === 2 ? "Ярлык" : "Run",
  machine: i === 1 || i === 5,
  restriction: i === 1 ? "machine" : i === 5 ? "protected" : "",
  destination:
    i === 1
      ? "F:\\Tools\\Edge.exe"
      : i === 2
        ? "C:\\Users\\Alex\\AppData\\Local\\OneDrive\\OneDrive.exe"
        : undefined,
}));
const demoTasks = [
  {
    id: "daily",
    name: "Studio Updates",
    path: "C:\\Users\\Alex\\AppData\\Local\\Studio\\Update.exe",
    product: "Studio",
    enabled: true,
  },
  {
    id: "weekly",
    name: "Media Library",
    path: "C:\\Program Files\\Media\\Library.exe",
    product: "Media",
    enabled: true,
  },
];
const processes = [
  "Code",
  "msedge",
  "Photoshop",
  "Figma",
  "explorer",
  "Teams",
  "Spotify",
  "OneDrive",
  "RuntimeBroker",
  "CleanMyWindows",
  "svchost",
  "System",
].map((n, i) => ({
  name: n + ".exe",
  path: "C:\\Program Files\\" + n + "\\" + n + ".exe",
  id: "demo-" + i,
  pid: 11824 - i * 766,
  size: [1890, 1180, 892, 611, 362, 297, 253, 218, 162, 94, 58, 18][i] * mb,
  cpu: [6.5, 4.2, 0.2, 2.1, 1, 7, 0.3, 1.8, 0.2, 0.4, 0.1, 0][i],
  closable: [0, 1, 2, 3, 5, 6].includes(i),
}));
let lost = [
  [
    "Slay the Spire",
    "Local/Slay the Spire/Cache/Textures/cards.tmp",
    268,
    "Старые служебные файлы. Связь с EXE или процессом не найдена",
  ],
  [
    "Slay the Spire",
    "Local/Slay the Spire/Cache/Textures/relics.tmp",
    195,
    "Старые служебные файлы. Связь с EXE или процессом не найдена",
  ],
  [
    "Slay the Spire",
    "Local/Slay the Spire/Cache/animations.cache",
    128,
    "Старые служебные файлы. Связь с EXE или процессом не найдена",
  ],
  [
    "Slay the Spire",
    "Local/Slay the Spire/Logs/session.log",
    21,
    "Старые служебные файлы. Связь с EXE или процессом не найдена",
  ],
  [
    "Slay the Spire",
    "Local/Slay the Spire/Logs/previous.log",
    7,
    "Старые служебные файлы. Связь с EXE или процессом не найдена",
  ],
  [
    "Forza Horizon 5",
    "Local/Forza Horizon 5/Media/ShaderCache/effects.bin",
    530,
    "Старые служебные файлы. Связь с EXE или процессом не найдена",
  ],
  [
    "Atelier Studios / Old Title",
    "LocalLow/Atelier Studios/Old Title/Player-prev.log",
    360,
    "Старые служебные файлы. Связь с EXE или процессом не найдена",
  ],
  [
    "SketchShelf",
    "Roaming/SketchShelf/Cache/index.bin",
    273,
    "Раньше программа была в списке установленных",
  ],
  [
    "SketchShelf",
    "Local/SketchShelf/Cache/old.tmp",
    13,
    "Раньше программа была в списке установленных",
  ],
  [
    "AtlasNotes",
    "Local/AtlasNotes/Logs/2025.log",
    106,
    "Путь к EXE из App Paths больше не существует",
  ],
  [
    "LightEdit",
    "Local/CrashDumps/LightEdit.exe.312.dmp",
    81,
    "Старый дамп сбоя, соответствующий EXE не найден",
  ],
  [
    "RenderKit",
    "Local/RenderKit/Cache/old.tmp",
    22,
    "Старые служебные файлы. Связь с EXE или процессом не найдена",
  ],
].map(([app, path, n, reason], i) => ({
  app,
  root: (
    "C:/Users/Alex/AppData/" +
    String(path)
      .split("/")
      .slice(0, String(app).includes(" / ") ? 3 : 2)
      .join("/")
  ).replaceAll("/", "\\"),
  keep_root: app === "Forza Horizon 5" || app === "LightEdit",
  path: ("C:/Users/Alex/AppData/" + path).replaceAll("/", "\\"),
  size: Number(n) * mb,
  modified: (Date.now() - (i + 3) * 30 * 86400000) * 1e6,
  id: "lost" + i,
  reason,
}));
type DemoNode = {
  name: string;
  id: number;
  folder: boolean;
  bytes: number;
  files: number;
  skipped: number;
  parent: number;
  children: DemoNode[];
};
const nodes: DemoNode[] = [];
function add(name: string, p?: DemoNode, gb = 0): DemoNode {
  const entry: DemoNode = {
    name,
    id: nodes.length,
    folder: !gb,
    bytes: Math.floor(gb * 1024 * mb),
    files: gb ? 1 : 0,
    skipped: 0,
    parent: p?.id || 0,
    children: [],
  };
  p?.children.push(entry);
  nodes.push(entry);
  return entry;
}
const drive = add("C:\\"),
  users = add("Users", drive),
  alex = add("Alex", users),
  programs = add("Program Files", drive),
  windows = add("Windows", drive);
for (const [parent, rows] of [
  [
    alex,
    {
      AppData: 54,
      Videos: 32,
      Documents: 16,
      Downloads: 12,
      Desktop: 4.3,
      Pictures: 10,
    },
  ],
  [programs, { Adobe: 26, Blender: 12, Microsoft: 16, Steam: 24 }],
  [windows, { System32: 21, WinSxS: 12, Installer: 6 }],
  [
    drive,
    { "Program Files (x86)": 24, ProgramData: 19, Games: 13, Projects: 9 },
  ],
] as [DemoNode, Record<string, number>][]) {
  for (const [name, gb] of Object.entries(rows)) {
    const d = add(name, parent);
    if (name === "Projects") {
      const labels = [
        "Видеомонтаж",
        "Прототипы",
        "Архив",
        "Иллюстрации",
        "Анимации",
        "Фотографии",
        "Шрифты",
        "Дизайн",
      ];
      for (let i = 0; i < 24; i++) {
        const weight = (24 - i) / 300;
        if (i < labels.length) {
          const folder = add(labels[i], d);
          add("Материалы.zip", folder, gb * weight);
        } else add("Эскиз " + (i + 1) + ".psd", d, gb * weight);
      }
      continue;
    }
    if (
      name === "System32" ||
      name === "AppData" ||
      name === "Documents" ||
      name === "Videos"
    ) {
      const labels: Record<string, string[]> = {
        System32: [
          "DriverStore",
          "config",
          "drivers",
          "wbem",
          "Tasks",
          "spool",
        ],
        AppData: ["Local", "Roaming", "LocalLow"],
        Documents: ["Проекты", "Архивы", "Сметы", "Рабочие материалы"],
        Videos: ["Путешествия", "Записи экрана", "Монтаж", "Клипы"],
      };
      const group = labels[name];
      const weights = [12, 7, 5, 4, 3, 2].slice(0, group.length);
      for (const [i, label] of group.entries()) {
        const child = add(label, d);
        const part = (gb * weights[i]) / weights.reduce((a, b) => a + b, 0);
        add("Файл 1.dat", child, part * 0.7);
        add("Файл 2.dat", child, part * 0.3);
      }
      continue;
    }
    add(
      name === "Videos"
        ? "Экспедиция.mp4"
        : name === "Documents"
          ? "Фотокнига.pdf"
          : "data.bin",
      d,
      gb * 0.68,
    );
    add(name === "Downloads" ? "Архив.zip" : "archive.dat", d, gb * 0.32);
  }
}
add("Public", users);
add("Общие файлы.zip", users.children[1], 1.2);
add("pagefile.sys", drive, 8);
add("hiberfil.sys", drive, 6);
windows.skipped = 3;
const dataDrive = add("D:\\"),
  externalDrive = add("E:\\"),
  custom = add("D:\\Games");
const studio = add("Projects", dataDrive);
add("Road Trip.mp4", studio, 12);
add("render.zip", studio, 3);
add("Photos", dataDrive);
add("Photo archive.zip", dataDrive.children.at(-1), 23);
add("Document backup.zip", externalDrive, 9);
add("Screen recording.mp4", externalDrive, 5);
add("Game library", custom);
add("Notes.log", custom.children[0], 0.001);
if (new URLSearchParams(location.search).has("deep")) {
  const p = drive.children.find((r) => r.name === "Projects")!;
  let prev = p;
  for (let i = 1; i <= 10; i++) prev = add("Depth " + i, prev);
  for (let j = 0; j < 150; j++) add("Data " + (j + 1) + ".txt", prev, 0.008);
}
const demoDrives = [drive, dataDrive, externalDrive, custom];
const sources = demoDrives.map((d, i) => ({
  id: "drive" + i,
  root: d.name,
  drive: d.name.slice(0, 3),
  name: ["Windows", "Media", "USB SSD", "Games"][i],
  system: i === 0,
  folder: i === 3,
  removable: i === 2,
  readonly: false,
  total: i === 0 ? sys.total : 512 * 1024 * mb,
  free: i === 0 ? sys.free : (i === 2 ? 498 : 474) * 1024 * mb,
}));
let demoRoot = drive;
function belongs(n: DemoNode): boolean {
  if (n === demoRoot) return true;
  if (demoDrives.includes(n)) return false;
  return belongs(nodes[n.parent]);
}
const demoLibrary = {
  apps: [
    {
      name: "Slay the Spire II",
      source: "Steam",
      native_id: "example-2",
      path: "D:\\SteamLibrary\\steamapps\\common\\SlayTheSpire2",
      state: "manifest",
    },
    {
      name: "Live Title",
      source: "Epic Games",
      native_id: "example-3",
      path: "D:\\Epic Games\\Live Title",
      state: "manifest",
    },
    {
      name: "Racing",
      source: "Xbox",
      native_id: "",
      path: "D:\\XboxGames\\Racing",
      state: "folder",
    },
    {
      name: "Photos",
      source: "MSIX",
      native_id: "Example.Photos_123456789abcd",
      path: "",
      state: "package",
    },
    {
      name: "Figma",
      source: "Win32",
      native_id: "",
      path: "C:\\Program Files\\Figma",
      state: "registered",
      product: apps.find((a) => a.name === "Figma")?.id,
    },
  ],
  libraries: [] as { root: string; id: string }[],
  drives: ["C:\\", "D:\\"],
  offline: [] as string[],
  issues: [] as string[],
};
for (const n of [...nodes].reverse())
  if (n.folder) {
    n.children.sort((a, b) => b.bytes - a.bytes);
    for (const c of n.children) {
      n.bytes += c.bytes;
      n.files += c.files;
      n.skipped += c.skipped;
    }
  }
let failNextDrivePage = new URLSearchParams(location.search).has(
  "drivePageError",
);
let pauseNextMailPage = new URLSearchParams(location.search).has(
  "mailPageStop",
);
let diskSerial = 0;
let changedDisk = new URLSearchParams(location.search).has("changedDisk");
let diskAddition: DemoNode | undefined;
let diskRequest: number | undefined;
const slowDisk = new URLSearchParams(location.search).has("slowDisk");
async function diskPhase(
  data: Record<string, unknown>,
  phase: DiskSample["phase"],
  total: number,
  done = total,
) {
  const channel = data.progress as { onmessage: (event: DiskSample) => void };
  const ms = slowDisk
    ? {
        review: 3000,
        updating: 450,
        checking: 900,
        deleting: 4600,
        refreshing: 550,
      }[phase]
    : phase === "refreshing"
      ? 0
      : Math.min(total * 9, 400);
  const steps = Math.max(1, Math.min(done, Math.ceil(ms / 75)));
  if (phase !== "refreshing") channel.onmessage({ phase, done: 0, total });
  for (let i = 1; i <= steps; i++) {
    if (ms && phase !== "refreshing")
      await new Promise((resolve) => setTimeout(resolve, ms / steps));
    if (phase === "review" && diskRequest !== data.request)
      throw "Проверка отменена. Ничего не удалено.";
    channel.onmessage({ phase, done: Math.floor((done * i) / steps), total });
  }
  if (phase === "refreshing" && ms)
    await new Promise((resolve) => setTimeout(resolve, ms));
}
let prepared:
  | {
      ticket: string;
      entries: { item: ReturnType<typeof demoRow>; path: string }[];
      items: DemoNode[];
      view: DemoNode;
      folders: number;
    }
  | undefined;
function sampleImage(variant: number, thumb: boolean) {
  // Synthetic demo wallpaper, also used to demonstrate the size and tone comparison.
  const canvas = document.createElement("canvas");
  const scale = thumb ? 0.25 : 1;
  canvas.width = 960 * scale;
  canvas.height = 600 * scale;
  const c = canvas.getContext("2d")!;
  c.scale(scale, scale);
  const sky = c.createLinearGradient(0, 0, 0, 435);
  const warm = variant === 2;
  sky.addColorStop(0, warm ? "#554e92" : "#3159ac");
  sky.addColorStop(0.52, warm ? "#f29491" : "#94d4ed");
  sky.addColorStop(1, "#f7d8a3");
  c.fillStyle = sky;
  c.fillRect(0, 0, 960, 600);
  c.fillStyle = "#fff6d8";
  c.beginPath();
  c.arc(654 + variant * 6, 211, 74, 0, Math.PI * 2);
  c.fill();
  for (let n = 0; n < 6; n++) {
    const gr = c.createLinearGradient(0, 200 + n * 50, 0, 580);
    gr.addColorStop(
      0,
      ["#88a4db", "#5776b8", "#385195", "#224078", "#193566", "#102748"][n],
    );
    gr.addColorStop(1, n % 2 ? "#12335c" : "#214372");
    c.beginPath();
    c.moveTo(0, 600);
    for (let x = 0; x <= 960; x += 4) {
      const h =
        274 +
        n * 50 +
        Math.sin(x * 0.008 + n * 0.8) * 54 +
        Math.cos(x * 0.02 - n) * 18 +
        Math.sin(x * 0.056 + n) * 5;
      c.lineTo(x, h);
    }
    c.lineTo(960, 600);
    c.closePath();
    c.fillStyle = gr;
    c.fill();
  }
  return canvas.toDataURL("image/png");
}
function demoRow(node: DemoNode) {
  const { children, parent, ...row } = node;
  let top = node;
  while (top.parent) top = nodes[top.parent];
  const blocked =
    node === demoRoot ||
    (demoRoot === drive &&
      (node === drive ||
        node === users ||
        node === alex ||
        node.parent === alex.id ||
        (top !== users && top.name !== "Projects" && top.name !== "Games") ||
        (top === users && demoOutsideProfile(node))));
  return {
    ...row,
    modified: Date.now() * 1e6,
    cloud: node === users ? 8 : 0,
    blocked: blocked
      ? "Системная или служебная папка. Удаление недоступно."
      : null,
  };
}
function demoOutsideProfile(node: DemoNode): boolean {
  return (
    node !== alex && (!node.parent || demoOutsideProfile(nodes[node.parent]))
  );
}
function diskPage(id: number, q: string, offset: number) {
  const current = nodes[id],
    trail = [current];
  while (trail[0] !== demoRoot && trail[0].id)
    trail.unshift(nodes[trail[0].parent]);
  const hits = current.children.filter((i) =>
    i.name.toLowerCase().includes(q.toLowerCase()),
  );
  return {
    source: { ...sources[demoDrives.indexOf(demoRoot)] },
    token: "demo-" + demoRoot.id,
    path: trail
      .map((t) => t.name)
      .join("\\")
      .replace("\\\\", "\\"),
    current: demoRow(current),
    trail: trail.map(demoRow),
    matched_bytes: hits.reduce((n, r) => n + r.bytes, 0),
    matches: hits.length,
    rows: hits.slice(offset, offset + 100).map(demoRow),
  };
}
async function scanDemo() {
  stopped = false;
  for (let j = 1; j <= 6; j++) {
    await new Promise((resolve) => setTimeout(resolve, 110));
    if (stopped) throw "Проверка остановлена";
    window.dispatchEvent(
      new CustomEvent("sample", {
        detail: [
          j * 45623,
          "C:\\" +
            [
              "Windows",
              "Users",
              "ProgramData",
              "Program Files",
              "Projects",
              "Games",
            ][j - 1],
        ],
      }),
    );
  }
}

import type { Rule } from "./Safety";
let previewRules: Rule[] = JSON.parse(
  localStorage.getItem("cmw.demoRules") || "[]",
);
let failedUpgrade = false;
let demoPackages = [
  {
    id: "Example.Editor",
    name: "Example Editor",
    installed: "3.2.0",
    available: "3.4.1",
    source: "winget",
  },
  {
    id: "Example.Viewer",
    name: "Example Viewer",
    installed: "1.18",
    available: "1.21",
    source: "winget",
  },
];
if (new URLSearchParams(location.search).has("upgradeError"))
  demoPackages.push({
    id: "Third.Example",
    name: "Third App",
    installed: "10",
    available: "11",
    source: "winget",
  });
let demoStudio = ["Q4_K_M", "Q8_0"].map((quantization, i) => ({
  name: "Sample-8B-" + quantization + ".gguf",
  family: "Sample",
  quantization,
  parameters: "8B",
  id: "gguf-" + i,
  size: [4600, 8120][i] * mb,
  active: false,
  path:
    "C:\\Users\\Alex\\.lmstudio\\models\\Sample\\Sample-8B\\Sample-8B-" +
    quantization +
    ".gguf",
}));
let demoModels = [
  { name: "sample-chat:7b", size: 4770 * mb, digest: "abc", active: true },
  { name: "sample-code:3b", size: 1920 * mb, digest: "xyz", active: false },
];
let demoRecent = [
  {
    name: "Notes.txt",
    target: "C:\\Users\\Alex\\Documents\\Notes.txt",
    kind: "document",
    id: "one",
    modified: Date.now() - 124500,
    locked: false,
  },
  {
    name: "Finance.xlsx",
    target: "C:\\Users\\Alex\\Documents\\Finance.xlsx",
    kind: "document",
    id: "two",
    modified: Date.now() - 3600000,
    locked: true,
  },
  {
    name: "Studio",
    target: "\\\\Studio\\Projects",
    kind: "network",
    id: "share",
    modified: Date.now() - 850000,
    locked: false,
  },
];
let demoBrowser = false;
let demoAccess = "allowed";
let savedNetwork = true;
const installedUpdates = new Set<string>();
const demoTasksStarted = new Set<string>();
let demoTrash = ["Downloads", "Documents"].map((dir, i) => ({
  name: "Photo.zip",
  drive: "drive0",
  source: "C:\\Users\\Alex\\" + dir,
  bytes: 1024 * (i + 1),
  folder: false,
  removed: Date.now() - i * 86400000,
  id: "b-" + i,
}));
let demoBins = [
  { source: "drive0", drive: "C:\\", count: 14, bytes: 2345 * mb },
  { source: "drive1", drive: "D:\\", count: 0, bytes: 0 },
];
let demoRun = 0;
const demoHistory = new Map<
  number,
  { run: number; time: number; prior?: number }
>();
let loginAtSignIn = false;
let demoShell = false;
let reading = 0;
function changes() {
  const last = demoHistory.get(demoRoot.id);
  const saved =
    last?.run === demoRun
      ? last
      : { run: demoRun, time: Date.now(), prior: last?.time };
  demoHistory.set(demoRoot.id, saved);
  const chosen = nodes.filter(
    (n) =>
      belongs(n) &&
      ["Videos", "Projects", "Photos", "Pictures", "Game library"].includes(
        n.name,
      ),
  );
  const changes = saved.prior
    ? chosen.map((d, i) => {
        const delta = [1540, -375, 720][i % 3] * mb;
        const after = d.bytes;
        return {
          id: d.id,
          path: diskPage(d.id, "", 0).path,
          after,
          before: Math.max(0, after - delta),
          delta: Math.min(after, delta),
        };
      })
    : [];
  const free = sources[demoDrives.indexOf(demoRoot)].free;
  return {
    current: saved.time,
    previous: saved.prior ?? null,
    free,
    old_free: last ? free + changes.reduce((n, c) => n + c.delta, 0) : null,
    tracked: demoRoot.children.length + chosen.length,
    omitted: 1,
    partial: true,
    changes,
  };
}

import { adjustable, type Letter, type MailAction } from "./mailRules";
function fixtureMail(account: string): Letter[] {
  const list: [string, string, string, number, string[], number][] = [
    [
      "Studio",
      "news@studio.test",
      "Winter collection",
      210,
      ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"],
      950,
    ],
    [
      "Studio",
      "news@studio.test",
      "New workshop",
      9,
      ["INBOX", "CATEGORY_PROMOTIONS"],
      481,
    ],
    [
      "Studio",
      "hello@studio.test",
      "Project dates",
      4,
      ["INBOX", "STARRED"],
      63,
    ],
    [
      "Office",
      "no-reply@office.test",
      "Export ready",
      80,
      ["INBOX", "CATEGORY_UPDATES"],
      120,
    ],
    ["Studio", "news@studio.test", "Monthly digest", 80, ["INBOX"], 220],
    ["Team", "team@work.test", "Planning notes", 50, [], 192],
    [
      "Events",
      "events@media.test",
      "Festival invitation",
      210,
      ["INBOX", "UNREAD", "CATEGORY_PROMOTIONS"],
      12350,
    ],
    [
      "Lab",
      "no-reply@lab.test",
      "Research bulletin",
      44,
      ["INBOX", "UNREAD"],
      2056,
    ],
    [
      "Camera Club",
      "club@photo.test",
      "Prints and exhibition plans for the next season including dates and registration forms",
      21,
      ["INBOX"],
      10800,
    ],
    ["Studio", "news@studio.test", "Unfinished draft", 1, ["DRAFT"], 17],
    ["Contest", "spam@contest.test", "Prize", 30, ["SPAM", "UNREAD"], 342],
    ["Office", "boss@office.test", "Follow up", 4, ["INBOX", "IMPORTANT"], 19],
    ["Event", "team@event.test", "Old invitation", 60, ["TRASH", "SPAM"], 16],
    ...Array.from(
      { length: 5 },
      (_, i): [string, string, string, number, string[], number] => [
        "Community",
        "newsletter@community.test",
        "Artists digest " + (i + 1),
        i + 2,
        ["INBOX", "UNREAD"],
        200 + i,
      ],
    ),
  ];
  return list.map(([sender, address, subject, days, labels, kb], i) => ({
    key: account + "_" + i,
    sender,
    address,
    subject,
    labels,
    date: Date.now() - days * 86400000,
    size: kb * 1024,
    automated: address.startsWith("no-reply"),
    subscription: [0, 1, 4, 6].includes(i) || i >= 12,
    bulk: i >= 12,
    unsubscribe: [0, 1, 4].includes(i) || i >= 12,
    verified: true,
  }));
}
const demoMail = new Map<string, Letter[]>(),
  reviews = new Map<
    string,
    { account: string; action: MailAction; keys: string[] }
  >();
let fixtureAccount = 0;
const demoOnline = new Map<string, import("./Online").Profile>();
const trashedOnline = new Set<string>();
let demoApproval: { account: string; ticket: string; key: string } | undefined;
function demoObjects(account: string) {
  return [
    "Projects",
    "Studio backup.zip",
    "Road movie.mp4",
    "Logo.png",
    "Shared plan.pdf",
    "Remote only.txt",
  ]
    .map((name, i) => ({
      name,
      key: account + "-" + i,
      folder: i === 0,
      shared: i === 4,
      removable: i !== 0 && i !== 4,
      size: i === 0 ? undefined : [0, 3870, 880, 9, 38, 2][i] * mb,
      modified: "2026-03-10T00:00:00Z",
    }))
    .filter((f) => !trashedOnline.has(f.key));
}

type Place = {
  name: string;
  folder: boolean;
  drive: boolean;
  path: string;
  time: number;
  bytes: number;
  focus: boolean;
};
let locationMode = "",
  locationTrail: string[] = [],
  locationRows: Place[] = [];
let locationTicket = 0;
let reviewedFile: { path: string; bytes: number } | undefined;
function demoLocation(target: { kind: string; id?: unknown }) {
  if (target.kind === "disk") {
    let row = nodes[Number(target.id)];
    const parts: string[] = [];
    const top = row;
    if (!row) return;
    while (row !== demoRoot && !demoDrives.includes(row)) {
      parts.unshift(row.name);
      row = nodes[row.parent];
    }
    const path = [row.name.replace(/[\\/]$/, ""), ...parts].join("\\");
    if (!top.folder) reviewedFile = { path, bytes: top.bytes };
    return top.folder ? path : path.slice(0, path.lastIndexOf("\\"));
  }
  if (target.kind === "file") {
    const f = files.find((v) => v.id === target.id);
    if (f) {
      reviewedFile = { path: f.path, bytes: f.size };
      return f.path.slice(0, f.path.lastIndexOf("\\"));
    }
  }
  if (target.kind === "asset")
    return "C:\\Users\\Alex\\AppData\\Roaming\\Cursor\\User";
  if (target.kind === "app")
    return (
      "C:\\Program Files\\" +
      (apps.find((v) => v.id === target.id)?.name ?? "Editor")
    );
  if (target.kind === "extension")
    return "C:\\Users\\Alex\\AppData\\Local\\CleanMyWindows\\BrowserCare\\extension";
  if (target.kind === "cloud")
    return demoCloud.find((v) => v.id === target.id)?.root;
}
function locationPage() {
  const path = locationTrail.at(-1);
  const target = locationMode === "cloudPicker" ? "G:\\Projects" : "D:\\Games";
  function item(
    name: string,
    folder: boolean,
    focus = false,
    full?: string,
  ): Place {
    return {
      name,
      folder,
      drive: name.endsWith("\\"),
      path: full ?? path + "\\" + name,
      time: path ? Date.now() - 40000000 : 0,
      bytes: folder
        ? 0
        : name.endsWith(".json")
          ? 2419
          : name.endsWith(".pdf")
            ? 3 * mb
            : name.endsWith(".txt")
              ? 6540
              : 24 * mb,
      focus,
    };
  }
  locationRows = !path
    ? [
        item(target.split("\\").at(-1)!, true, false, target),
        item("Downloads", true, false, "C:\\Users\\Alex\\Downloads"),
        item("Documents", true, false, "C:\\Users\\Alex\\Documents"),
        ...sources
          .filter((s) => !s.folder)
          .map((s) => item(s.drive, true, false, s.drive)),
      ]
    : locationMode === "clientPicker"
      ? [item("Desktop Client.json", false)]
      : locationMode.endsWith("Picker")
        ? [item("Projects", true), item("Storage", true)]
        : [
            item(
              locationMode === "asset" ? "settings.json" : "Notes.txt",
              false,
              true,
            ),
            item("Archive", true),
            item("Images", true),
            item("Backup.zip", false),
            item("Report.pdf", false),
          ];
  if (reviewedFile && locationTrail.length === 1) {
    const row = reviewedFile;
    locationRows[0] = {
      ...item(row.path.split("\\").at(-1)!, false, true, row.path),
      bytes: row.bytes,
    };
    locationRows = locationRows.filter((f, i) => !i || f.path !== row.path);
  }
  return {
    token: "location-" + ++locationTicket,
    path,
    back: locationTrail.length > (locationMode.endsWith("Picker") ? 0 : 1),
    rows: locationRows,
    selectable: !!path && !path.endsWith("\\"),
    limited: false,
    skipped: 0,
  };
}
export async function mock(cmd: string, data: Record<string, unknown>) {
  if (cmd === "location_open") {
    const target = data.target as { kind: string; id?: unknown };
    locationMode = target.kind;
    reviewedFile = undefined;
    locationTrail = locationMode.endsWith("Picker")
      ? []
      : [demoLocation(target) ?? "C:\\Users\\Alex\\Documents"];
    return locationPage();
  }
  if (cmd === "location_step") {
    if (data.id === undefined || data.id === null) locationTrail.pop();
    else locationTrail.push(locationRows[Number(data.id)].path);
    return locationPage();
  }
  if (cmd === "location_close") return;

  if (
    location.search.includes("delayed") &&
    [
      "startup_list",
      "background_items",
      "app_catalog",
      "permissions_list",
    ].includes(cmd)
  )
    await new Promise<void>((resolve) => {
      document.documentElement.dataset.waitingFixture = cmd;
      window.addEventListener(
        "fixture-ready",
        () => {
          delete document.documentElement.dataset.waitingFixture;
          resolve();
        },
        { once: true },
      );
    });
  if (cmd === "display_count") return 2;
  if (cmd === "online_profiles") return [...demoOnline.values()];
  if (cmd === "online_connect") {
    const provider = data.provider as import("./Online").Provider;
    const id = provider + fixtureAccount++;
    const profile = {
      id,
      provider,
      label: "alex" + fixtureAccount + "@example.test",
      used: 35 * 1024 * mb,
      total: 100 * 1024 * mb,
      checked: Date.now(),
      expires: Date.now() + 3600000,
      expired: false,
    };
    demoOnline.set(id, profile);
    if (provider === "gmail") demoMail.set(id, fixtureMail(id));
    return profile;
  }
  if (cmd.startsWith("mail_")) {
    const account = String(data.account);
    const messages = demoMail.get(account);
    if (!messages) throw "account";
    const get = (k: string) => messages.find((m) => m.key === k);
    const keys = data.keys as string[];
    if (cmd === "mail_read" && data.more && pauseNextMailPage) {
      pauseNextMailPage = false;
      return {
        account,
        total: messages.length,
        count: 11,
        skipped: 0,
        more: true,
        items: [],
        stopped: true,
        checked: Date.now(),
      };
    }
    if (cmd === "mail_read")
      return {
        account,
        total: messages.length,
        count: data.more ? messages.length : Math.min(11, messages.length),
        skipped: 0,
        more: !data.more && messages.length > 11,
        items: data.more ? messages.slice(10) : messages.slice(0, 11),
        stopped: false,
        checked: Date.now(),
      };
    if (cmd === "mail_preview")
      return {
        body: "This is a test message.\n\nNo external resources are loaded. <img src='https://invalid.test'>",
        truncated: false,
      };
    if (cmd === "mail_sizes")
      return keys.map((key) => {
        const message = get(key);
        const n = message?.size ?? 0;
        return {
          key,
          bytes: n > 1024 * 1024 ? n - 12000 : 0,
          size: n,
          files:
            n > 1024 * 1024
              ? [{ name: "Collection.pdf", bytes: n - 12000 }]
              : [],
        };
      });
    if (cmd === "mail_subscriptions") {
      if (!get(String(data.key))?.unsubscribe) throw "unsupported";
      return;
    }
    if (cmd === "mail_review") {
      const action = data.action as MailAction;
      if (
        !keys.length ||
        keys.some((k) => !get(k) || !adjustable(get(k)!, action))
      )
        throw "forbidden";
      const ticket = crypto.randomUUID();
      reviews.set(ticket, { account, keys, action });
      return { keys, action, ticket, until: Date.now() + 300000 };
    }
    if (cmd === "mail_apply") {
      const review = reviews.get(String(data.ticket));
      if (!review || review.account !== account) throw "changed";
      reviews.delete(String(data.ticket));
      return review.keys.map((key, i) => {
        const m = get(key);
        if (!m || !adjustable(m, review.action))
          return { key, error: "changed" };
        if (new URLSearchParams(location.search).has("mailError") && i === 1)
          return { key, error: "quota" };
        if (review.action === "archive") {
          m.labels = m.labels.filter((t) => t !== "INBOX");
          return { key, updated: m };
        }
        m.labels = [...m.labels.filter((k) => k !== "INBOX"), "TRASH"];
        return { key, updated: m };
      });
    }
  }
  if (cmd === "online_cancel") return;
  if (cmd.startsWith("online_")) {
    const account = String(data.account);
    if (!demoOnline.has(account)) throw "account";
    const list = demoObjects(account);
    if (cmd === "online_forget") {
      demoOnline.delete(account);
      demoMail.delete(account);
      demoApproval = undefined;
      return;
    }
    if (cmd === "online_match")
      return String(data.key).endsWith("-3") ? "local" : null;
    if (cmd === "online_drive") {
      if (data.more && failNextDrivePage) {
        failNextDrivePage = false;
        throw "network";
      }
      if (data.folder)
        return {
          account,
          folder: data.folder,
          trail: [[data.folder, "Projects"]],
          count: 1,
          more: false,
          checked: Date.now(),
          files: [
            {
              ...list.find((f) => f.name === "Logo.png"),
              name: "Logo.png",
              key: account + "-3",
              removable: false,
            },
          ],
        };
      const rows = data.more ? list.slice(4) : list.slice(0, 5);
      return {
        account,
        folder: "",
        trail: [],
        files: rows,
        count: data.more ? list.length : rows.length,
        more: !data.more,
        checked: Date.now(),
        skipped: 0,
      };
    }
    if (cmd === "online_review") {
      const file = list.find((f) => f.key === data.key && f.removable);
      if (!file) throw "forbidden";
      demoApproval = { account, key: file.key, ticket: crypto.randomUUID() };
      return { ...demoApproval, file, until: Date.now() + 300000 };
    }
    if (cmd === "online_trash") {
      if (
        !demoApproval ||
        data.ticket !== demoApproval.ticket ||
        demoApproval.account !== account
      )
        throw "changed";
      const key = demoApproval.key;
      demoApproval = undefined;
      if (new URLSearchParams(location.search).has("unconfirmed"))
        throw "unconfirmed";
      trashedOnline.add(key);
      return;
    }
  }

  if (cmd === "shell_request") {
    const kind = new URLSearchParams(location.search).get("review");
    if (kind === "exe")
      return {
        path: "C:\\Users\\Alex\\App\\Unfamiliar.exe",
        size: 140207,
        modified: Date.now(),
      };
    if (kind === "folder") return { path: sources[3].root, source: sources[3] };
    return null;
  }
  if (cmd === "shell_menu") {
    if (typeof data.enabled === "boolean") demoShell = data.enabled;
    return { active: demoShell, available: true, partial: false };
  }
  if (cmd === "pc_ready")
    return {
      powershell: true,
      winget: !new URLSearchParams(location.search).has("missing"),
      personal: 6,
      onedrive: true,
      notifications: null,
    };
  if (cmd === "feedback_sound") return;
  if (cmd === "clear_profile") return { removed: 0, skipped: 0 };
  if (cmd === "monitor_login") {
    if (typeof data.enabled === "boolean") loginAtSignIn = data.enabled;
    return {
      registered: loginAtSignIn,
      enabled: loginAtSignIn,
      available: true,
    };
  }
  if (cmd === "hidden_memory") return null;
  if (
    cmd === "monitor_configure" &&
    !(data.prefs as { enabled: boolean }).enabled
  )
    loginAtSignIn = false;
  if (cmd === "monitor_configure" || cmd === "clear_observed") return;
  if (cmd === "clear_growth") {
    demoHistory.clear();
    return;
  }
  if (cmd === "disk_growth") return changes();
  if (cmd === "monitor_volume") {
    const d = sources.find((s) => s.id === data.id)!;
    if (!d) throw "Диск недоступен";
    return {
      volume: d,
      bin: demoBins.find((b) => b.source === d.id),
      analysis: d.system
        ? {
            groups: {
              users: 132 * 1024 * mb,
              system: 46 * 1024 * mb,
              apps: 87 * 1024 * mb,
            },
            other: d.total - d.free - 265 * 1024 * mb,
            partial: false,
            time: Date.now() - 840000,
          }
        : null,
    };
  }
  if (cmd === "removable_list")
    return {
      rows: [
        {
          name: "tmp0AC5.tmp",
          id: "entry",
          modified: (Date.now() - 95 * 86400000) * 1e6,
          size: 109 * mb,
        },
      ],
      skipped: 5,
    };
  if (cmd === "removable_delete") return { success: data.ids, failed: 0 };
  if (cmd === "removable_eject") {
    if (new URLSearchParams(location.search).has("veto"))
      throw "Устройство занято. Закройте открытые файлы и повторите попытку.";
    return;
  }
  if (cmd === "monitor_quick") {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { bytes: 1260 * mb, count: 278, partial: false };
  }
  if (cmd === "monitor_consumers")
    return [
      ...processes,
      { ...processes[0], pid: 8854, id: "demo-extra", size: 260 * mb },
    ].map((t, i) => ({
      ...t,
      sustained: t.cpu * 0.8,
      group: t.path,
      hung: i === 2,
    }));
  if (cmd === "network_stop") return;
  if (cmd === "network_test") {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return {
      download: 104.8,
      upload: 44.2,
      latency: 24,
      timestamp: Date.now(),
    };
  }
  if (cmd === "monitor_sample") {
    const i = reading++;
    const power_state =
      new URLSearchParams(location.search).get("power") || "present";
    if (location.search.includes("monitorError") && i > 0)
      throw "Не удалось связаться с монитором Windows";
    return {
      cpu: [24, 36, 21, 29, 18, 33][i % 6],
      utilization: {
        user: [18, 30, 15, 23, 12, 27][i % 6],
        kernel: 6,
        idle: 100 - [24, 36, 21, 29, 18, 33][i % 6],
      },
      details: {
        committed: 12129 * mb,
        limit: 21400 * mb,
        peak: 14236 * mb,
        system_cache: 3100 * mb,
        paged_pool: 812 * mb,
        nonpaged_pool: 465 * mb,
        pagefiles: { count: 1, total: 4096 * mb, used: 280 * mb },
      },
      pressure: "normal",
      vpn: false,
      links: [
        {
          name: "Wi-Fi",
          kind: "wifi",
          speed: 800000000,
          route: true,
          observed: Date.now() - 6200000,
          measured: true,
        },
      ],
      gpu: [14, 21, 17, 26, 12][i % 5],
      total: 16 * 1024 * mb,
      available: (6100 + (i % 6) * 70) * mb,
      rx: Math.round((2.3 + (i % 3) * 0.4) * mb),
      tx: 73800 + i * 50,
      uptime: 84311 + i * 2,
      timestamp: Date.now(),
      power_state,
      battery:
        power_state === "present"
          ? { percent: 81, charging: true, ac: true, remaining: null }
          : null,
    };
  }
  if (cmd === "clear_readings") return;
  if (cmd === "peripherals_info")
    return {
      checked: Date.now(),
      partial: false,
      items: [
        {
          key: "a".repeat(64),
          name: "Studio Mouse",
          kind: "bluetooth",
          state: "OK",
          level: 12,
          connected: true,
        },
        {
          key: "b".repeat(64),
          name: "Keyboard",
          kind: "usb",
          state: "OK",
          level: null,
          connected: true,
        },
        {
          key: "c".repeat(64),
          name: "Tablet",
          kind: "portable",
          state: "OK",
          level: 0,
          connected: null,
        },
      ],
    };
  if (cmd === "hardware_info")
    return {
      checked: Date.now(),
      batteries: [
        {
          name: "Notebook",
          key: "f".repeat(64),
          health: 91,
          design: 60000,
          full: 54600,
          cycles: 244,
          temp: 31.2,
          chargeMinutes: 35,
          history: [
            { t: Date.now() - 29 * 86400000, v: 93 },
            { t: Date.now() - 15 * 86400000, v: 92 },
            { t: Date.now(), v: 91 },
          ],
        },
        {
          name: "Base",
          key: "e".repeat(64),
          health: null,
          full: 15400,
          cycles: 0,
        },
      ],
      gpus: ["Intel Iris Xe Graphics", "NVIDIA GeForce RTX 4060"],
      disks: [
        {
          name: "NVMe 512 GB",
          volumes: ["C:"],
          key: "b".repeat(64),
          history: [
            { t: Date.now() - 1200000, v: 33 },
            { t: Date.now() - 600000, v: 41 },
            { t: Date.now(), v: 38 },
          ],
          type: "SSD",
          health: "Healthy",
          temp: 38,
          wear: 4,
          bytes: 512 * 1024 * mb,
        },
        {
          name: "Media",
          type: "SSD",
          health: "Healthy",
          temp: null,
          wear: null,
          bytes: 512 * 1024 * mb,
        },
      ],
      temperatures: [
        {
          name: "CPU Package",
          value: 49,
          source: "LibreHardwareMonitor",
          key: "a".repeat(64),
        },
        { name: "GPU Core", value: 44 },
      ],
      batteryHealth: 91,
    };
  if (cmd === "upkeep_start") {
    if (!["index", "drives"].includes(String(data.id))) return "unavailable";
    if (demoTasksStarted.has(String(data.id))) return "busy";
    demoTasksStarted.add(String(data.id));
    return "queued";
  }
  if (cmd === "upkeep_status")
    return {
      search: "Running",
      tasks: [
        {
          id: "drives",
          name: "ScheduledDefrag",
          last: Date.now() - 40000000,
          state: demoTasksStarted.has("drives") ? "Running" : "Ready",
          result: 0,
        },
        { id: "components", name: "StartComponentCleanup", state: "Disabled" },
        { id: "cleanup", name: "SilentCleanup", state: "unknown" },
      ],
    };
  if (cmd === "upkeep_space") {
    const picks = files.filter((i) => (data.ids as string[]).includes(i.id));
    const groups: Record<string, number> = {};
    for (const f of picks) {
      const key = category(f);
      groups[key] = (groups[key] || 0) + f.size;
    }
    return { groups: { "C:": groups }, skipped: 0 };
  }
  if (cmd === "background_change") {
    const ids = data.ids as string[];
    return Object.fromEntries(
      ids.map((id) => {
        const item = demoTasks.find((e) => e.id === id);
        if (
          !item ||
          item.enabled === data.enable ||
          (id === "weekly" && ids.length > 1)
        )
          return [id, "changed"];
        item.enabled = Boolean(data.enable);
        return [id, "ok"];
      }),
    );
  }
  if (cmd === "background_items")
    return {
      issues: [],
      excluded: { task: 80, service: 124 },
      controls: true,
      packages: true,
      items: [
        ...demoTasks.map((t) => ({
          ...t,
          kind: "task",
          state: t.enabled ? "Ready" : "Disabled",
          start: "\\Studio\\",
        })),
        {
          kind: "service",
          service: "Steam Client Service",
          dependencies: ["Remote Procedure Call"],
          dependents: [],
          name: "Steam Client Service",
          state: "Stopped",
          path: String.raw`C:\Program Files (x86)\Common Files\Steam\steamservice.exe`,
          start: "Manual",
        },
        {
          kind: "service",
          name: "NVIDIA Display Container",
          state: "Running",
          path: String.raw`C:\Program Files\NVIDIA Corporation\Display.NvContainer.exe`,
          start: "Auto",
        },
        {
          kind: "task",
          name: "OneDrive Standalone Update",
          state: "Ready",
          path: String.raw`C:\Users\Alex\AppData\Local\Microsoft\OneDrive\OneDriveStandaloneUpdater.exe`,
          start: "OneDrive",
        },
        {
          kind: "task",
          name: "Google Updater",
          state: "Ready",
          path: String.raw`C:\Program Files\Google\GoogleUpdater\updater.exe`,
          start: "Google",
        },
      ],
    };

  if (cmd === "package_list") {
    await new Promise((r) => setTimeout(r, 200));
    return {
      token: "demo",
      packages: location.search.includes("chromeUpgrade")
        ? [
            ...demoPackages,
            {
              id: "Google.Chrome",
              name: "Google Chrome",
              source: "winget",
              installed: "141.0",
              available: "142.3",
            },
          ]
        : [...demoPackages],
      skipped: 1,
      manual: [{ label: "Legacy Editor Example.Legacy", reason: "unknown" }],
    };
  }
  if (cmd === "package_alerts") return [...demoPackages];
  if (cmd === "package_details")
    return {
      publisher: "Example",
      summary: "Example Studio",
      release: "3.4.1",
      url: "https://example.com/releases",
      bytes: null,
    };
  if (cmd === "upgrade_package") {
    if (
      data.id === "Example.Viewer" &&
      new URLSearchParams(location.search).has("upgradeError") &&
      !failedUpgrade
    ) {
      failedUpgrade = true;
      throw "Установщик не завершил обновление. Проверьте запросы Windows и повторите поиск.";
    }
    if (data.token !== "demo" || !demoPackages.some((i) => i.id === data.id))
      throw "Обновление изменилось. Повторите поиск.";
    demoPackages = demoPackages.filter((i) => i.id !== data.id);
    return "updated";
  }
  if (cmd === "local_profiles")
    return {
      admin: true,
      profiles: [
        { path: "C:\\Users\\Alex", status: "loaded" },
        { path: "C:\\Users\\Old Office", status: "unregistered" },
      ],
    };
  if (cmd === "browser_link") {
    if (data.operation === "enable") demoBrowser = true;
    if (data.operation === "disable") demoBrowser = false;
    return {
      installed: demoBrowser,
      paired: false,
      code: demoBrowser ? "56781234" : null,
      path: "C:\\Users\\Alex\\AppData\\Local\\CleanMyWindows\\BrowserCare\\extension",
      receipts: 0,
    };
  }
  if (cmd === "recent_list") return [...demoRecent];
  if (cmd === "remove_recent") {
    demoRecent = demoRecent.filter((r) => r.id !== data.id || r.locked);
    return;
  }
  if (cmd === "wifi_forget" || cmd === "wifi_profiles") {
    if (cmd === "wifi_forget") {
      if (data.id !== "home" || !savedNetwork) throw "Обновите список";
      savedNetwork = false;
    }
    return {
      profiles: [
        {
          id: "studio",
          name: "Studio",
          adapter: "Wi-Fi 6",
          connected: true,
          managed: false,
          removable: false,
        },
        {
          id: "work",
          name: "Office",
          adapter: "Wi-Fi 6",
          connected: false,
          managed: true,
          removable: false,
        },
        ...(savedNetwork
          ? [
              {
                id: "home",
                name: "Home",
                adapter: "Wi-Fi 6",
                connected: false,
                managed: false,
                removable: true,
              },
            ]
          : []),
      ],
      unavailable: false,
      denied: false,
    };
  }
  if (cmd === "permissions_list" || cmd === "permission_change") {
    const current = () => (demoAccess === "allowed" ? "revoke" : "restore");
    if (cmd === "permission_change") {
      if (data.id !== "photo" || data.action !== current())
        throw "Обновите список";
      demoAccess = demoAccess === "allowed" ? "denied" : "allowed";
    }
    return {
      rows: [
        {
          id: "camera",
          group: "camera",
          app: "Camera",
          desktop: false,
          status: "denied",
        },
        {
          id: "photo",
          group: "camera",
          app: "Photo Studio",
          desktop: false,
          status: demoAccess,
          action: current(),
        },
        {
          id: "desktop",
          group: "camera",
          app: "C:\\Program Files\\Example\\Desktop.exe",
          desktop: true,
          status: "unknown",
        },
        {
          id: "chat",
          group: "microphone",
          app: "Chat",
          desktop: false,
          status: "prompt",
        },
      ],
      missing: ["location"],
    };
  }
  if (cmd === "settings_diagnosis")
    return {
      line: data.id === "a2" ? 7 : null,
      column: 12,
      partial: false,
      editor: data.id !== "a0",
      versions:
        data.id === "a2"
          ? [{ time: Date.now() - 3 * 86400000, bytes: 4210 }]
          : [],
    };
  if (cmd === "asset_list") {
    const examples: Record<string, string[][]> = {
      settings: [
        ["Discord", "settings.json", "valid"],
        ["Code", "settings.json", "foreign"],
        ["Cursor", "settings.json", "damaged"],
      ],
      thumbnails: [
        ["Windows Explorer", "thumbcache_256.db", "thumbnails"],
        ["Windows Explorer", "thumbcache_1024.db", "thumbnails"],
      ],
      versions: [
        ["Code / Notes.txt", "Notes.txt", "latest"],
        ["Code / Notes.txt", "Notes.txt", "version"],
      ],
      backups: [
        ["My iPhone", "iPhone 14", "latest"],
        ["My iPhone", "iPhone 14", "backup"],
        ["Tablet", "iPad", "incomplete"],
      ],
      build: [
        ["Cargo", "dep-1.o", "build"],
        ["Cargo", "work-products.bin", "build"],
      ],
      mail: [
        ["Outlook  17F4K6T3", "Report.pdf", "mail"],
        ["Outlook  93DMG54X", "Report.pdf", "mail"],
      ],
    };
    return {
      rows: examples[String(data.kind)].map(([owner, name, status], i) => ({
        id: "a" + i,
        name,
        owner,
        status,
        path: "C:\\Users\\Alex\\AppData\\Local\\" + owner + "\\" + name,
        time: Date.now() - i * 86400000,
        bytes: data.kind === "settings" ? (i + 3) * 1298 : (i ? 24 : 21) * mb,
        locked: status !== "build" && !(status === "thumbnails" && i === 0),
        count: 1,
      })),
      skipped: 0,
      limited: false,
      unavailable: [],
    };
  }
  if (cmd === "clean_assets") return { success: data.ids, failed: 0 };
  if (cmd === "attachment_preview")
    return {
      text: "Demo document",
      size: 21 * mb,
      modified: Date.now() * 1e6,
      pages: 1,
    };
  if (cmd === "bin_items") return { rows: demoTrash, skipped: 0 };
  if (cmd === "bin_remove") {
    const success = data.ids as string[];
    demoTrash = demoTrash.filter((row) => !success.includes(row.id));
    return { failed: 0, success };
  }
  if (cmd === "bin_list") return [...demoBins];
  if (cmd === "empty_bin") {
    demoBins = demoBins.map((b) =>
      b.source === data.source ? { ...b, count: 0, bytes: 0 } : b,
    );
    return demoBins.find((b) => b.source === data.source);
  }
  if (cmd === "studio_list") return { models: demoStudio, skipped: 0 };
  if (cmd === "studio_remove") {
    demoStudio = demoStudio.filter((f) => f.id !== data.id);
    return;
  }
  if (cmd === "advice_enable") return;
  if (cmd === "advice_models")
    return [{ name: "local-example", digest: "a".repeat(64) }];
  if (cmd === "advice_explain")
    return data.english
      ? "A sample explanation from a local model."
      : "Пример пояснения от локальной модели.";
  if (cmd === "model_list")
    return {
      models: demoModels,
      token: "models",
      layers: Object.fromEntries(
        demoModels.map((m) => [
          m.name,
          {
            count: 5,
            shared: demoModels.length > 1 ? 2 : 0,
            bytes: m.size,
            shared_bytes: 116 * mb,
            incomplete: false,
          },
        ]),
      ),
    };
  if (cmd === "model_remove") {
    if (
      data.token !== "models" ||
      !demoModels.some(
        (m) => m.name === data.name && !m.active && m.digest === data.digest,
      )
    )
      throw "Модель изменилась или используется. Обновите список.";
    demoModels = demoModels.filter((m) => m.name !== data.name);
    return;
  }
  if (cmd === "inspect_resources")
    return [
      {
        name: "Docker Desktop",
        path: "C:\\Users\\Alex\\AppData\\Local\\Docker\\wsl",
        kind: "virtual",
        bytes: 24800 * mb,
        files: 1,
        skipped: 0,
        large: [{ name: "disk\\docker_data.vhdx", bytes: 24800 * mb }],
      },
      {
        name: "Ollama",
        path: "C:\\Users\\Alex\\.ollama\\models",
        kind: "models",
        bytes: 6690 * mb,
        files: 12,
        skipped: 0,
        large: [],
      },
      {
        name: "Gradle",
        path: "C:\\Users\\Alex\\.gradle\\caches",
        kind: "tools",
        bytes: 3910 * mb,
        files: 632,
        skipped: 0,
        large: [],
      },
    ];
  if (cmd === "flush_dns") return;
  if (cmd === "exclusion_list") return previewRules;
  if (
    cmd === "exclusion_add" ||
    cmd === "exclusion_remove" ||
    cmd === "exclusion_reset"
  ) {
    if (cmd === "exclusion_reset")
      previewRules = previewRules.filter(
        (r) => !(data.ids as string[]).includes(r.id),
      );
    else if (cmd === "exclusion_remove")
      previewRules = previewRules.filter((r) => r.id !== data.id);
    else {
      const app =
        apps.find((a) => a.id === data.product) ??
        demoPackages.find(
          (a) => a.id === (data.package as { id?: string } | null)?.id,
        );
      const paths = (data.paths ?? [data.path]) as string[];
      if (!app && paths.some((p) => !/^[a-z]:[\\/]/i.test(String(p))))
        throw "Выберите существующий локальный файл или папку";
      previewRules = [
        ...previewRules,
        ...paths.map((path, i) => ({
          id: String(Date.now()) + "-" + i,
          label: app?.name ?? String(path),
          paths: app ? [] : [String(path)],
          product: app?.id ?? null,
          session: !!data.session,
          scope: String(data.scope ?? ""),
          version: (data.package as { version?: string } | null)?.version,
        })),
      ];
    }
    localStorage.setItem(
      "cmw.demoRules",
      JSON.stringify(previewRules.filter((r) => !r.session)),
    );
    return previewRules;
  }
  if (cmd === "check_update") {
    await new Promise((r) => setTimeout(r, 160));
    const available =
      data.channel === "preview" &&
      new URLSearchParams(location.search).has("demoUpdate");
    return {
      version: available ? "2.0.0" : null,
      installed: true,
      notes: available
        ? "[ru] Обновлены карта диска и проверка облака.\n[en] Disk map and cloud review improvements."
        : null,
    };
  }
  if (cmd === "install_update" || cmd === "support_link") return;
  if (cmd === "startup_list") return [...login];
  if (cmd === "startup_change") {
    const i = login.findIndex((t) => t.id === data.id);
    if (!login[i]?.editable) throw "Недоступно";
    if (data.action === "remove") login.splice(i, 1);
    else login[i].enabled = data.action === "enable";
    return;
  }
  if (cmd === "task_list") return [...processes];
  if (cmd === "task_close") {
    const i = processes.findIndex((t) => t.id === data.id);
    if (!processes[i]?.closable) throw "Недоступно";
    processes.splice(i, 1);
    return;
  }
  if (cmd === "storage_sources") return sources.slice(0, 3);
  if (cmd === "pick_folder") return sources[3];
  if (cmd === "registered_apps")
    return apps.map((a) => ({
      ...a,
      state: "registered",
      source: "Win32",
      path: "C:\\Program Files\\" + a.name,
      launchable: true,
      vendor:
        a.name === "Google Chrome"
          ? "Google.Chrome"
          : a.name === "Microsoft Edge"
            ? "Microsoft.Edge"
            : undefined,
      product: a.id,
      estimate: a.size,
    }));
  if (cmd === "app_measure_start") return "demo";
  if (cmd === "app_measure")
    return apps
      .filter((p) => (data.ids as string[]).includes(p.id))
      .map((a, i) => ({
        id: a.id,
        installed: Math.round(a.size * 0.92),
        cache: 5 * mb,
        data: 16 * mb,
        inspected: 3,
        skipped: i === 2 ? 1 : 0,
        files: 25,
        shared: 0,
      }));
  if (cmd === "app_plugins")
    return [
      {
        name: "Studio Reverb",
        vendor: "Example",
        path: "C:\\Program Files\\Common Files\\VST3\\Studio Reverb.vst3",
        version: "2.4",
        owners: [],
      },
    ];
  if (cmd === "update_status") {
    const updates = [
      {
        id: "test-update",
        title: "Windows 11",
        downloaded: false,
        bytes: 480 * mb,
        terms: "CleanMyWindows Preview",
        revision: 1,
        reason: "",
      },
      {
        id: "prompt",
        title: "Windows Feature Pack",
        downloaded: false,
        bytes: 22 * mb,
        terms: "",
        revision: 1,
        reason: "interactive",
      },
    ].filter((r) => !installedUpdates.has(r.id));
    return {
      token: "system",
      available: updates.length,
      cached: false,
      updates,
    };
  }
  if (cmd === "store_status") {
    return {
      token: "store",
      skipped: 0,
      packages: installedUpdates.has("photos")
        ? []
        : [
            {
              name: "Photos",
              id: "photos",
              installed: "2026.1",
              available: "2026.2",
              source: "msstore",
            },
          ],
    };
  }
  if (cmd === "store_apply" || cmd === "update_apply") {
    const store = cmd === "store_apply";
    if (
      data.token !== (store ? "store" : "system") ||
      data.id !== (store ? "photos" : "test-update") ||
      (!store && !data.accept)
    )
      throw "Обновление изменилось. Повторите поиск.";
    installedUpdates.add(String(data.id));
    return store ? "updated" : "restart";
  }
  if (cmd === "app_observe") return apps.slice(0, 2).map((p) => p.id);
  if (cmd === "app_launch")
    throw "Системные действия доступны в приложении Windows";
  if (cmd === "app_catalog")
    return {
      ...demoLibrary,
      apps: demoLibrary.apps
        .filter((p) => !p.product || apps.some((a) => a.id === p.product))
        .map((p) => (p.state === "package" ? { ...p, version: "2.0" } : p))
        .concat([
          {
            source: "MSIX",
            name: "Shared Runtime",
            state: "package",
            native_id: "Example.Framework",
            path: "",
            block: "framework",
            version: "1.0",
          } as never,
        ]),
    };
  if (cmd === "library_change") {
    if (data.add)
      demoLibrary.libraries = [{ id: sources[3].id, root: sources[3].root }];
    if (data.remove) demoLibrary.libraries = [];
    return { ...demoLibrary };
  }
  if (cmd === "disk_search") {
    const found = nodes.filter(
      (n) =>
        n !== demoRoot &&
        belongs(n) &&
        nodes[n.parent].children.includes(n) &&
        n.name.toLowerCase().includes(String(data.query).toLowerCase()),
    );
    return {
      total: found.length,
      rows: found
        .slice(Number(data.offset), Number(data.offset) + 50)
        .map((n) => ({
          item: demoRow(n),
          parent: n.parent,
          path: diskPage(n.id, "", 0).path,
        })),
    };
  }
  if (cmd === "analyze_disk") {
    demoRun++;
    await scanDemo();
    demoRoot =
      demoDrives[sources.findIndex((s) => data.target === s.id)] ?? drive;
    const resume = data.resume as [string, number] | null;
    const home = diskPage(demoRoot.id, "", 0);
    return resume?.[0] === home.token &&
      nodes[resume[1]]?.folder &&
      belongs(nodes[resume[1]])
      ? { ...home, resume: diskPage(resume[1], "", 0) }
      : home;
  }
  if (cmd === "installer_info")
    return {
      items: files
        .filter((f) => (data.ids as string[]).includes(f.id))
        .map((f) => ({
          id: f.id,
          kind: f.path.endsWith("msi") ? "msi" : "unknown",
          version: "3.6",
          product: "Blender",
          publisher: "Blender Foundation",
          mounted: null,
        })),
    };
  if (cmd === "preview_file") {
    const f = files.find((v) => v.id === data.id);
    const n = nodes[Number(data.id)];
    const file = data.token ? n?.name : f?.path;
    const variant = file?.includes("small")
      ? 1
      : file?.includes("warm")
        ? 2
        : 0;
    return {
      size: data.token ? n.bytes : (f?.size ?? 0),
      modified: f?.modified ?? Date.now() * 1e6,
      created: Date.now() - 400 * 86400000,
      accessed: Date.now() - 2 * 86400000,
      ...(file?.endsWith(".mp4")
        ? {
            image: sampleImage(1, false),
            duration: 85200,
            width: 1920,
            height: 1080,
          }
        : {}),
      ...(file?.includes("Glacier")
        ? {
            image: sampleImage(variant, !!data.thumb),
            taken: Date.now() - 401 * 86400000,
            width: [3840, 960, 1920][variant],
            height: [2400, 600, 1200][variant],
          }
        : file?.endsWith(".log")
          ? { text: "[Demo] Application log" }
          : { message: "Для этого формата доступны только свойства" }),
    };
  }
  if (cmd === "compare_photos") {
    await scanDemo();
    const group = files
      .filter((f) => f.path.includes("Glacier"))
      .map((f, i) => ({
        id: f.id,
        width: [3840, 960, 1920][i],
        sharpness: [65, 23, 36][i],
        height: [2400, 600, 1200][i],
      }));
    return {
      groups: group.length > 1 ? [group] : [],
      attempted: group.length,
      remaining: 0,
      formats: {},
      checked: group.length,
      skipped: 0,
      limited: false,
    };
  }
  if (cmd === "disk_begin_read") {
    prepared = undefined;
    diskRequest = ++diskSerial;
    return diskRequest;
  }
  if (cmd === "disk_cancel_read") {
    if (diskRequest === data.request) {
      diskRequest = undefined;
      prepared = undefined;
    }
    return;
  }
  if (cmd === "disk_usage") {
    if (slowDisk) await new Promise((resolve) => setTimeout(resolve, 750));
    if (diskRequest !== data.request)
      throw "Проверка отменена. Ничего не удалено.";
    const logical = (data.ids as number[]).reduce(
      (s, i) => s + nodes[i].bytes,
      0,
    );
    return {
      logical,
      allocated: Math.floor(logical * 0.95),
      eligible: 4380 * mb,
      cleanup_known: true,
      partial: false,
    };
  }
  if (cmd === "disk_level") {
    const rows = nodes[Number(data.id)].children
      .filter((c) =>
        c.name.toLowerCase().includes(String(data.query).toLowerCase()),
      )
      .map(demoRow);
    return {
      rows: rows.filter((r) => !r.blocked),
      limited: false,
      skipped: rows.filter((r) => r.blocked).length,
    };
  }
  if (cmd === "disk_prepare_delete") {
    const ids = new Set(data.ids as number[]);
    const items = [...ids]
      .map((id) => nodes[id])
      .filter((n) => {
        if (
          !n ||
          !belongs(n) ||
          demoRow(n).blocked ||
          !nodes[n.parent].children.includes(n)
        )
          throw "Удаление недоступно";
        while (n !== demoRoot) {
          n = nodes[n.parent];
          if (ids.has(n.id)) return false;
        }
        return true;
      });
    const first = items[0];
    const count = (d: DemoNode): number =>
      d.folder ? 1 + d.children.reduce((sum, c) => sum + count(c), 0) : 0;
    const folders = items.reduce((s, n) => s + count(n), 0);
    const entries = items.map((n) => ({
      item: demoRow(n),
      path: diskPage(n.id, "", 0).path,
    }));
    const view =
      data.view == null ? nodes[first.parent] : nodes[Number(data.view)];
    const bytes = items.reduce((s, n) => s + n.bytes, 0),
      files = items.reduce((s, n) => s + n.files, 0);
    await diskPhase(data, "review", files + folders);
    if (diskRequest !== data.request)
      throw "Проверка отменена. Ничего не удалено.";
    const ticket = String(performance.now());
    let changes;
    if (diskAddition && items.includes(nodes[diskAddition.parent])) {
      changes = {
        added: 1,
        changed: 0,
        removed: 0,
        examples: [diskPage(diskAddition.id, "", 0).path],
        root: diskPage(demoRoot.id, "", 0),
        parent: diskPage(view.id, "", 0),
      };
      diskAddition = undefined;
    }
    prepared = { ticket, items, entries, folders, view };
    return {
      ticket,
      changes,
      folders,
      entries,
      allocated: files <= 256 ? bytes : null,
      item: {
        ...demoRow(first),
        bytes,
        files,
        folder: first.folder || items.length > 1,
      },
      path: entries[0].path,
    };
  }
  if (cmd === "disk_delete") {
    if (!prepared || data.ticket !== prepared.ticket)
      throw "Карта устарела. Повторите анализ диска.";
    const { items, folders, view, entries } = prepared;
    prepared = undefined;
    const total = items.reduce((s, n) => s + n.files, folders);
    await diskPhase(data, "checking", total);
    if (changedDisk && items[0].folder) {
      changedDisk = false;
      diskAddition = add("Recent export.zip", items[0], 0.125);
      for (let node = items[0]; ; node = nodes[node.parent]) {
        node.files++;
        node.bytes += diskAddition.bytes;
        node.children.sort((a, b) => b.bytes - a.bytes);
        if (node === demoRoot) break;
      }
      throw "Содержимое изменилось. Проверьте выбор ещё раз.";
    }
    const blocked = new URLSearchParams(location.search).has("busyDisk");
    const removed = blocked ? items.slice(0, -1) : items;
    const count = (d: DemoNode): number =>
      d.folder ? 1 + d.children.reduce((sum, c) => sum + count(c), 0) : 0;
    const actualFolders = removed.reduce((s, n) => s + count(n), 0);
    const done = removed.reduce((s, n) => s + n.files, actualFolders);
    await diskPhase(data, "deleting", total, done);
    let bytes = 0,
      files = 0;
    for (const item of removed) {
      bytes += item.bytes;
      files += item.files;
      const parent = nodes[item.parent];
      parent.children = parent.children.filter((c) => c !== item);
      for (let p = parent; ; p = nodes[p.parent]) {
        p.bytes -= item.bytes;
        p.files -= item.files;
        p.children.sort((a, b) => b.bytes - a.bytes);
        if (p === demoRoot) break;
      }
    }
    const source = sources[demoDrives.indexOf(demoRoot)],
      before = source.free;
    source.free += bytes;
    if (demoRoot === drive) sys.free = source.free;
    await diskPhase(data, "refreshing", total, done);
    return {
      root: diskPage(demoRoot.id, "", 0),
      parent: diskPage(removed.includes(view) ? demoRoot.id : view.id, "", 0),
      files,
      bytes,
      folders: actualFolders,
      remaining: items
        .filter((item) => !removed.includes(item))
        .map((item) => item.id),
      failed_path: blocked ? entries.at(-1)?.path : undefined,
      error: blocked
        ? items.at(-1)?.folder
          ? "Папка всё ещё доступна или занята"
          : "Файл всё ещё доступен или занят"
        : undefined,
      before,
      after: source.free,
    };
  }
  if (cmd === "disk_page")
    return diskPage(Number(data.id), String(data.query), Number(data.offset));
  if (cmd === "find_remnants") {
    await scanDemo();
    const excluded = [
      [
        "Local/Forza Horizon 5/Saved/SaveGames",
        "Сохранения, профили и настройки защищены",
      ],
      [
        "LocalLow/Atelier Studios/Live Title",
        "Найдена связь с приложением, EXE, процессом или службой",
      ],
      [
        "Local/Packages/Example.Music_123456789abcd",
        "Пакет зарегистрирован в Windows",
      ],
      ["Roaming/PhotoLab", "В папке есть файлы моложе выбранного срока"],
    ].map(([path, reason]) => ({
      path: ("C:/Users/Alex/AppData/" + path).replaceAll("/", "\\"),
      reason,
    }));
    return {
      files: location.search.includes("similar-owner")
        ? [
            ...lost,
            {
              ...lost[0],
              id: "figma-clone",
              app: "Figma Legacy",
              root: "C:\\Users\\Alex\\AppData\\Local\\Figma Legacy",
              path: "C:\\Users\\Alex\\AppData\\Local\\Figma Legacy\\Cache\\data.tmp",
            },
          ]
        : [...lost],
      excluded: excluded.map((v, i) => ({
        ...v,
        proof: i === 1 ? "Epic Games Live Title" : undefined,
      })),
      skipped: 0,
      limited: false,
      prior: [
        {
          source: "registry",
          app: "Example Studio",
          path: "HKCU\\Software\\Example Studio",
        },
        {
          source: "ProgramData",
          app: "Example Studio",
          path: "C:\\ProgramData\\Example Studio",
        },
      ],
      applications: demoLibrary.apps.length,
      drives: demoLibrary.drives,
      issues: [],
      offline: [],
    };
  }
  if (cmd === "delete_remnants") {
    await scanDemo();
    const success = data.ids as string[];
    const removed = lost.filter((f) => success.includes(f.id));
    lost = lost.filter((f) => !success.includes(f.id));
    const dirs = new Set<string>();
    for (const f of removed) {
      let path = f.path;
      while (path !== f.root && path.includes("\\")) {
        path = path.slice(0, path.lastIndexOf("\\"));
        if (
          (path !== f.root || !f.keep_root) &&
          !lost.some((other) => other.path.startsWith(path + "\\"))
        )
          dirs.add(path);
      }
    }
    return { success, failed: 0, folders: dirs.size };
  }
  if (cmd === "system_info")
    return {
      ...sys,
      apps: [...apps],
      broken: login.filter((i) => i.enabled && i.broken).map((i) => i.id),
      startup: login.filter((e) => e.enabled).map((e) => e.name),
      processes: [...processes],
    };
  if (cmd === "stop") {
    stopped = true;
    return;
  }
  if (cmd === "cloud_sources") {
    if (location.search.includes("overlapCloud")) {
      for (const entry of demoCloud.slice(0, 2)) {
        entry.root = demoCloud[0].root;
        Object.assign(entry, { release: false, ambiguous: true });
      }
    }
    return demoCloud;
  }
  if (cmd === "cloud_preview")
    return [...localCopies.values()].find(
      (i) =>
        i.id === data.id &&
        i.cloud?.status === "local" &&
        i.path.endsWith("tiff"),
    )
      ? sampleImage(1, false)
      : null;
  if (cmd === "cloud_pick") {
    const selected = {
      ...demoCloud[2],
      provider: "Google Drive",
      kind: String(data.mode),
      id: "manual",
      name: "Projects",
      root: "G:\\Projects",
      manual: true,
    };
    demoCloud[4] = selected;
    return selected;
  }
  if (cmd === "stored") return files.filter((i) => i.staged);
  if (cmd === "analyze") {
    stopped = false;
    const excluded = (data.disabled ?? []) as string[];
    const steps = [
      "temp",
      "chrome",
      "speed",
      data.checkUpdates ? "apps" : "downloads",
      "hash",
    ].filter(
      (kind) =>
        !excluded.includes(kind) &&
        !excluded.includes(
          kind === "speed" || kind === "apps" ? kind : groupFor(kind),
        ),
    );
    for (let j = 0; j < 20; j++) {
      await new Promise((r) => setTimeout(r, 200));
      if (stopped) throw "Проверка остановлена";
      window.dispatchEvent(
        new CustomEvent("sample", {
          detail: [
            (j + 1) * 1238,
            data.scope === "smart"
              ? (steps[Math.floor((j * steps.length) / 20)] ?? "")
              : data.scope === "files"
                ? ["downloads", "documents", "desktop", "pictures", "hash"][
                    Math.floor(j / 4)
                  ]
                : data.scope === "privacy"
                  ? j < 10
                    ? "chrome"
                    : "edge"
                  : data.scope === "cloud"
                    ? "cloud"
                    : j < 10
                      ? "temp"
                      : "graphics",
            j + 1,
            21,
          ],
        }),
      );
    }
    if (data.scope === "cloud") {
      const sync = demoCloud.find((a) => a.id === data.target) ?? demoCloud[0];
      const picks = files
        .filter((i) => i.kind === "cloud")
        .map((i) =>
          sync.id === "personal" && sync.release
            ? i
            : {
                ...i,
                id: sync.id + "-" + i.id,
                path: i.path.replace(demoCloud[0].root, sync.root),
                cloud: {
                  ...i.cloud,
                  account: sync.id,
                  provider: sync.provider,
                  root: sync.root,
                  status: sync.manual
                    ? "unknown"
                    : !sync.release && i.cloud?.status === "local"
                      ? "resident"
                      : i.cloud?.status,
                },
              },
        )
        .map((item) => {
          const row = localCopies.get(item.id) ?? (item as Item);
          localCopies.set(item.id, row);
          return row;
        });
      return {
        sync,
        files: picks,
        skipped: 0,
        checked: picks.length,
        coverage: [
          {
            path: sync.root,
            status: "complete",
            kind: "cloud",
            checked: picks.length,
            skipped: 0,
            excluded: 0,
            candidates: picks.length,
          },
        ],
      };
    }
    if (data.target) {
      const source = sources.find((s) => s.id === data.target) ?? sources[0];
      const items = files
        .filter((i) => category(i) === "files")
        .map((i) => ({
          ...i,
          kind: "location",
          path:
            source.root.replace(/\\$/, "") +
            "\\Photos\\" +
            i.path.split("\\\\").slice(-2).join("\\\\"),
        }));
      return {
        source,
        files: items,
        folders: { location: source.root },
        checked: items.length,
        skipped: 0,
        limited: false,
      };
    }
    const disabled = (data.disabled ?? []) as string[];
    const testLimit =
      new URLSearchParams(location.search).has("partial") && !data.previous;
    const visibleFiles = files.filter(
      (i) =>
        !i.staged &&
        !disabled.includes(i.kind) &&
        !disabled.includes(category(i)) &&
        (!data.quick || category(i) !== "files" || i.kind === "downloads") &&
        ((data.scope === "smart" && i.kind !== "cloud") ||
          category(i) === data.scope),
    );
    const sourcesByPath = new Map<
      string,
      { kind: string; path: string; members: string[] }
    >();
    for (const [kind, path] of list) {
      const area = category({ kind } as Item);
      if (kind === "cloud" || !(data.scope === "smart" || area === data.scope))
        continue;
      const folder =
        area === "files"
          ? path.split("/")[0]
          : path.slice(0, path.lastIndexOf("/"));
      const root = "C:\\Users\\Alex\\" + folder.replaceAll("/", "\\");
      if (!sourcesByPath.has(root))
        sourcesByPath.set(root, { path: root, kind, members: [] });
      sourcesByPath
        .get(root)!
        .members.push("C:\\Users\\Alex\\" + path.replaceAll("/", "\\"));
    }
    const coverage = Array.from(sourcesByPath.values()).map(
      ({ kind, path, members }, i) => {
        const area = category({ kind } as Item);
        const status =
          disabled.includes(kind) || disabled.includes(area)
            ? "disabled"
            : data.quick && area === "files" && kind !== "downloads"
              ? "deferred"
              : testLimit
                ? "limit"
                : "complete";
        const available = ["complete", "limit"].includes(status);
        return {
          kind,
          path,
          status,
          checked: available ? 153 + i * 91 : 0,
          candidates: visibleFiles.filter((f) => members.includes(f.path))
            .length,
          skipped: 0,
          excluded: 0,
        };
      },
    );
    const checked = coverage.reduce((sum, r) => sum + r.checked, 0);
    if (checked && data.scope === "smart" && !disabled.length) {
      const target = testLimit ? 100001 : data.quick ? 8412 : 24760;
      const active = coverage.filter((r) => r.checked);
      let remainder = target;
      for (const row of active) {
        row.checked = Math.floor((target * row.checked) / checked);
        remainder -= row.checked;
      }
      active[0].checked += remainder;
    }
    return {
      disabled,
      recycle:
        data.scope === "smart" &&
        !disabled.includes("clean") &&
        !disabled.includes("bins")
          ? demoBins[0].bytes
          : null,
      attachments:
        data.scope === "smart" &&
        !disabled.includes("clean") &&
        !disabled.includes("mail")
          ? 45 * mb
          : null,
      quick: !!data.quick,
      files: visibleFiles,
      folders: Object.fromEntries(
        [
          "Downloads",
          "Documents",
          "Desktop",
          "Pictures",
          "Videos",
          "Music",
        ].map((key) => [key.toLowerCase(), "C:\\Users\\Alex\\" + key]),
      ),
      coverage,
      limit: data.previous ? Number(data.previous) + 100000 : 100000,
      checked: coverage.reduce((sum, r) => sum + r.checked, 0),
      limited: testLimit,
      skipped: 0,
    };
  }
  if (cmd === "cloud_receipts") {
    const success = data.ids as string[],
      confirmed: Record<string, number> = {};
    for (const id of success) {
      const item = localCopies.get(id);
      if (!item?.cloud) continue;
      confirmed[id] = item.cloud.local_bytes ?? 0;
      localCopies.set(id, {
        ...item,
        cloud: { ...item.cloud, status: "online", local_bytes: 0 },
      });
    }
    return { success, pending: [], failed: 0, confirmed };
  }
  if (cmd === "apply") {
    const success = data.ids as string[];
    if (data.action === "delete") {
      const batch = files.filter((i) => success.includes(i.id));
      const groups: Record<string, number> = {};
      const duration = batch.every((i) => category(i) !== "files") ? 1150 : 120;
      const chunk = Math.max(1, Math.ceil(batch.length / 15));
      for (let i = 0; i < batch.length; i += chunk) {
        const part = batch.slice(i, i + chunk);
        await new Promise((resolve) =>
          setTimeout(resolve, duration / Math.ceil(batch.length / chunk)),
        );
        for (const item of part)
          groups[item.kind] = (groups[item.kind] ?? 0) + 1;
        window.dispatchEvent(
          new CustomEvent("apply-progress", {
            detail: [
              i + part.length,
              success.length,
              part.at(-1)!.kind,
              { ...groups },
            ],
          }),
        );
      }
    }
    const before = sys.free;
    const after =
      before +
      files
        .filter((f) => success.includes(f.id))
        .reduce((n, f) => n + f.size, 0);
    if (data.action === "release") {
      for (const id of success) {
        const item = localCopies.get(id);
        if (item?.cloud)
          localCopies.set(id, {
            ...item,
            cloud: { ...item.cloud, status: "pending" },
          });
      }
      return { success: [], failed: 0, pending: success };
    }
    if (
      data.action === "delete" ||
      data.action === "photo_delete" ||
      data.action === "purge" ||
      data.action === "release"
    )
      files = files.filter((i) => !success.includes(i.id));
    else
      files = files.map((i) =>
        success.includes(i.id) ? { ...i, staged: null } : i,
      );
    return { success, failed: 0, volumes: [{ drive: "C:", before, after }] };
  }
  if (cmd === "app_review" && data.packageVersion) {
    const p = demoLibrary.apps.find(
      (a) => a.native_id === data.id && a.state === "package",
    );
    if (!p || data.packageVersion !== "2.0")
      throw "Запись приложения изменилась. Обновите список.";
    return {
      method: "MSIX",
      token: "store-" + p.native_id,
      skipped: 0,
      groups: [
        {
          id: "0",
          kind: "Данные пакета",
          path: "C:\\Users\\Alex\\AppData\\Local\\Packages\\" + p.native_id,
          size: 21 * mb,
          count: 2,
          details: ["LocalCache\\thumbnails.db", "Settings\\settings.dat"],
          parts: [],
        },
      ],
    };
  }
  if (cmd === "app_review") {
    const app = apps.find((a) => a.id === data.id)!;
    const groups = [
      [
        "Установка",
        "C:/Program Files/" + app.name,
        app.size,
        app.name + ".exe",
        "resources/app.asar",
        "uninstall.exe",
      ],
      [
        "Локальные данные",
        "C:/Users/Alex/AppData/Local/" + app.name,
        283 * mb,
        "Cache/data_1",
        "Cache/data_2",
        "Logs/session.log",
      ],
      [
        "Настройки и профиль",
        "C:/Users/Alex/AppData/Roaming/" + app.name,
        28 * mb,
        "Preferences",
        "Local Storage/settings.db",
        ...(new URLSearchParams(location.search).has("personalTrace")
          ? ["Projects/Dashboard.fig"]
          : []),
      ],
      [
        "Путь к приложению",
        "HKLM/Software/Microsoft/Windows/CurrentVersion/App Paths/" +
          app.name +
          ".exe",
        0,
        "(по умолчанию)",
        "Path",
      ],
      [
        "Ярлык",
        "C:/Users/Alex/Desktop/" + app.name + ".lnk",
        0,
        "C:/Program Files/" + app.name + "/" + app.name + ".exe",
      ],
      [
        "Автозагрузка",
        "HKCU/Software/Microsoft/Windows/CurrentVersion/Run → " + app.name,
        0,
        "C:/Program Files/" + app.name + "/" + app.name + ".exe",
      ],
      [
        "Задание планировщика",
        "/" + app.name + "/Update",
        0,
        "C:/Program Files/" + app.name + "/Update.exe",
      ],
      [
        "Реестр пользователя",
        "HKCU/Software/" + app.name,
        0,
        "Settings",
        "Update",
      ],
    ];
    return {
      token: app.id,
      method: new URLSearchParams(location.search).has("interactiveOnly")
        ? null
        : "NSIS",
      skipped: 2,
      withheld: [
        { path: "C:\\ProgramData\\Studio\\Shared", reason: "shared" },
        {
          path: "\\Studio\\Shared updater",
          reason: "sharedTask",
          target: "C:\\Program Files\\" + app.name + "\\Update.exe",
        },
      ],
      groups: groups.map(([kind, path, size, ...details], i) => ({
        id: String(i),
        kind,
        path: String(path).replaceAll("/", "\\"),
        size,
        details: details.map((value) => String(value).replaceAll("/", "\\")),
        parts:
          i < 3
            ? details.map((d, j) => ({
                id: i + ":" + j,
                size: Number(size) / details.length,
                purpose:
                  i === 0
                    ? "install"
                    : i === 2
                      ? String(d).startsWith("Projects/")
                        ? "personal"
                        : "profile"
                      : String(d).startsWith("Logs")
                        ? "logs"
                        : "cache",
              }))
            : [],
        count: details.length,
      })),
    };
  }
  if (cmd === "uninstall") {
    await new Promise((resolve) => setTimeout(resolve, 480));
    if (String(data.token).startsWith("store-")) {
      const family = String(data.token).slice(6);
      if (!(data.ids as string[]).includes("0"))
        throw "Обновите список связанных данных";
      demoLibrary.apps = demoLibrary.apps.filter((a) => a.native_id !== family);
      return {
        pending: false,
        skipped: 0,
        remaining: [],
        removed: 0,
        lines: [
          {
            id: "0",
            path: "C:\\Users\\Alex\\AppData\\Local\\Packages\\" + family,
            status: "native",
            selected: true,
            size: 21 * mb,
          },
        ],
      };
    }
    const flags = new URLSearchParams(location.search);
    if (flags.has("interactiveOnly"))
      throw "Программа не поддерживает удаление без окон. Ничего не изменено.";
    if (flags.has("cancelUninstall"))
      throw "Удаление отменено. Связанные данные сохранены.";
    if (flags.has("delayedRemoval") && !data.verify) {
      demoRemovalApproval = data.ids as string[];
      return { pending: true };
    }
    const index = apps.findIndex((a) => a.id === data.token);
    if (index < 0) throw "Программа не найдена";
    const plan = (await mock("app_review", {
      id: data.token,
    })) as import("./api").AppReview;
    apps.splice(index, 1);
    const selected = data.verify ? demoRemovalApproval : (data.ids as string[]);
    const lines = plan.groups.flatMap((g, index) =>
      (g.parts?.length ? g.parts : [{ id: g.id, size: g.size }]).map((p, j) => {
        const pick = selected.includes(g.id) || selected.includes(p.id);
        return {
          id: p.id,
          size: p.size,
          path: g.path + (g.parts?.length ? "\\" + g.details[j] : ""),
          selected: pick,
          status:
            index === 0
              ? "native"
              : index === 1 && j === 2
                ? "changed"
                : pick
                  ? "cleaned"
                  : "kept",
        };
      }),
    );
    return {
      lines,
      removed: lines.filter((l) => l.status === "cleaned").length,
      pending: false,
      remaining: [],
      skipped: 0,
    };
  }
  throw "Системные действия доступны в приложении Windows";
}
