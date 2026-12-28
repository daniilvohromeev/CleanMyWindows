// For tests only. Loaded by Playwright before the release bundle. No native
// file changes or network calls are made. Unknown commands fail the test.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";

window.isTauri = true;
const widget = location.search.includes("widget");
mockWindows(location.search.includes("surface") ? "screen-4-1" : widget ? "monitor" : "main");
window.commands = [];
window.commandErrors = [];
window.events = emit;
window.failTray = false;
window.check = "offline";
window.install = "update-download";
window.counters = 0;
mockIPC(
  async (name, args = {}) => {
    window.commands.push({ name, args });
    switch (name) {
      case "display_ready": return 81500;
      case "display_end": return;
      case "display_count":return 2;
      case "display_start": return;
      case "plugin:window|theme":
        return "dark";
      case "system_locale":
        return "en-US";
      case "stored":
      case "exclusion_list":
        return [];
      case "system_info":
        return {
          apps: [],
          processes: [],
          broken: [],
          startup: [],
          hostName: "Desk",
          os: "Windows 11",
          total: 1024 ** 4,
          free: 2 * 1024 ** 3,
          ram: 8 * 1024 ** 3,
          available: 320 * 1024 ** 2,
          cpu: 12,
          disk: "C:",
        };
      case "check_update": {
        if (window.check === "offline") throw "update-check";
        if (window.check === "invalid") throw "update-invalid";
        return {
          version: "1.1.2",
          installed: window.check !== "portable",
          notes: "[ru] Улучшено сравнение.\n[en] Better comparisons.",
          published: Date.UTC(2026, 11, 28)
        };
      }
      case "install_update":
        throw window.install;
      case "pc_ready":return {powershell:true,winget:true,personal:6,notifications:null,cleanmgr:true,onedrive:false};
      case "shell_request":return null;
      case "shell_menu":return {active:false,available:false,partial:false};
      case "monitor_login":
        return {registered:false,available:false,enabled:false};
      case "hidden_memory":return null;
      case "monitor_configure":
        if (window.failTray) throw "Не удалось показать значок в трее";
        return;
      case "monitor_sample":
        window.counters++;
        return {
          timestamp: Date.now(),
          total: 8 * 1024 ** 3,
          available: 1024 ** 3,
          rx: null,
          tx: null,
          cpu: null,
          gpu: null,
          battery: null,
          uptime: 931,
        };
      case "storage_sources":
        return [
          {
            drive: "C:\\",
            root: "C:\\",
            id: "drive",
            system: true,
            folder: false,
            removable: false,
            readonly: false,
            name: "Desk",
            free: 2 * 1024 ** 3,
            total: 1024 ** 4,
          },
        ];
      case "hardware_info":
        return { disks: [], gpus: [], temperatures: [], batteryHealth: null };
      case "background_items":
        return { items: [], issues: ["task", "service"] };
      case "monitor_show":
      case "monitor_open":
        return;
      case "monitor_scan":
        if(args.command==="start")window.activeScan={id:"test-run",active:true,completed:false,checked:42};
        if(args.command==="stop"&&args.id==="test-run")window.activeScan={id:"test-run",active:false,completed:false,checked:42};
        return window.activeScan??{id:"",active:false,completed:false,checked:0};
      case "monitor_quick":
        return { count: 0, bytes: 0, partial: true };
      case "task_list":
        return [];
      default:
        window.commandErrors.push(name);
        throw new Error("Unmocked desktop operation " + name);
    }
  },
  { shouldMockEvents: true },
);
