// Dev-server fixtures. This module is excluded from the desktop build.
import { category, type Item } from "./api";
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
  ["temp", "AppData/Local/Temp/setup.tmp", 1210],
  ["logs", "AppData/Local/CrashDumps/Editor.dmp", 341],
  ["graphics", "AppData/Local/D3DSCache/shaders.bin", 220],
  ["temp", "AppData/Local/Temp/update.tmp", 375],
  ["temp", "AppData/Local/Temp/install.log", 83],
  ["temp", "AppData/Local/Temp/preview.tmp", 51],
  ["temp", "AppData/Local/Temp/session.tmp", 42],
  ["chrome", "AppData/Local/Google/Chrome/User Data/Default/Cache/data_1", 631],
  ["edge", "AppData/Local/Microsoft/Edge/User Data/Default/Cache/data_2", 245],
  ["videos", "Videos/Исландия.mp4", 7420],
  ["downloads", "Downloads/Архив.zip", 2813, 1],
  ["documents", "Documents/Архив.zip", 2813, 1],
  ["pictures", "Pictures/Отпуск.raw", 1856],
  ["downloads", "Downloads/Blender.msi", 409],
  ["music", "Music/Студия.wav", 971],
  ["desktop", "Desktop/Презентация.pptx", 183],
  ["downloads", "Downloads/Макет.psd", 289, 2],
  ["desktop", "Desktop/Макет.psd", 289, 2],
];
let files: Item[] = list.map(([kind, path, n, g], i) => ({
  id: String(i),
  path: ("C:/Users/Alex/" + path).replaceAll("/", "\\"),
  size: n * mb,
  modified: (Date.now() - (i + 1) * 20 * 86400000) * 1e6,
  kind,
  group: g || null,
  staged: null,
}));
let stopped = false;
export async function mock(cmd: string, data: Record<string, unknown>) {
  if (cmd === "system_info") return { ...sys, apps: [...apps] };
  if (cmd === "stop") {
    stopped = true;
    return;
  }
  if (cmd === "stored") return files.filter((i) => i.staged);
  if (cmd === "analyze") {
    stopped = false;
    for (let j = 0; j < 20; j++) {
      await new Promise((r) => setTimeout(r, 200));
      if (stopped) throw "Проверка остановлена";
      window.dispatchEvent(
        new CustomEvent("sample", {
          detail: [
            (j + 1) * 1238,
            data.scope === "cloud"
              ? "cloud"
              : ["temp", "chrome", "downloads", "pictures", "hash"][
                  Math.floor(j / 4)
                ],
          ],
        }),
      );
    }
    return {
      files: files.filter(
        (i) =>
          !i.staged &&
          ((data.scope === "smart" && i.kind !== "cloud") ||
            category(i) === (data.scope === "space" ? "files" : data.scope)),
      ),
      checked: 24760,
      limited: false,
      skipped: 0,
    };
  }
  if (cmd === "apply") {
    const success = data.ids as string[];
    if (
      data.action === "delete" ||
      data.action === "purge" ||
      data.action === "release"
    )
      files = files.filter((i) => !success.includes(i.id));
    else
      files = files.map((i) =>
        success.includes(i.id) ? { ...i, staged: null } : i,
      );
    return { success, failed: 0 };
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
      skipped: 0,
      groups: groups.map(([kind, path, size, ...details], i) => ({
        id: String(i),
        kind,
        path: String(path).replaceAll("/", "\\"),
        size,
        details,
        count: details.length,
      })),
    };
  }
  if (cmd === "uninstall") {
    await new Promise((resolve) => setTimeout(resolve, 480));
    const index = apps.findIndex((a) => a.id === data.token);
    if (index < 0) throw "Программа не найдена";
    apps.splice(index, 1);
    return {
      removed: (data.ids as string[]).length,
      pending: false,
      remaining: [],
      skipped: 0,
    };
  }
  throw "Системные действия доступны в приложении Windows";
}
