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
const installed=()=>window.longCatalog ?? (window.removedFixture?[]:[
 {id:"owned",name:"Sample Editor",version:"3.1",size:4096,publisher:"Fixture",block:""},
 {id:"legacy",name:"Classic Player",version:"2.0",size:8192,publisher:"Fixture",block:""}
]);
let readNumber = 0;
const cancelled = new Set();
function diskMap(removed = false) {
  const keep = { id: 2, name: "keep.txt", folder: false, bytes: 512, files: 1, skipped: 0 };
  const branch = { id: 1, name: "Projects", folder: true, bytes: 1024000, files: 1000, skipped: 0 };
  const rows = removed ? [keep] : [branch, keep];
  const current = {
    id: 0, name: "C:\\", folder: true, skipped: 0,
    files: removed ? 1 : 1001, bytes: removed ? 512 : 1024512,
  };
  return {
    token: "map", trail: [current], path: "C:\\", rows, current,
    matches: rows.length, matched_bytes: current.bytes,
  };
}
function diskChannel(channel) {
  let index = 0;
  return (message) => window.__TAURI_INTERNALS__.runCallback(
    channel.id, message ? { index: index++, message } : { index, end: true },
  );
}
mockIPC(
  async (name, args = {}) => {
    window.commands.push({ name, args });
    switch (name) {
      case "registered_apps":return installed().map(p=>({...p,product:p.id,state:"registered",source:"Win32",path:"C:\\Apps\\"+p.name}));
      case "app_catalog":return {apps:[],libraries:[],offline:[],issues:[],drives:[]};
      case "app_measure_start":return "measures";
      case "app_measure":return [];
      case "app_review":return {token:"checked-"+args.id,method:args.id==="legacy"?null:"NSIS",skipped:0,groups:[
          {id:"0",kind:"Локальные данные",path:"C:\\Users\\Alex\\AppData\\Local\\Editor",details:["Logs\\editor.log","Saves\\first.sav"],
          parts:[{id:"0:0",purpose:"logs",size:150},{id:"0:1",purpose:"personal",size:100}],size:250,count:2},
          {id:"1",kind:"Настройки в реестре",path:"HKCU\\Software\\Editor",details:["Window"],size:0,count:1,parts:[]}
        ]};
      case "uninstall":
        if(args.token!=="checked-owned"||!args.ids.includes("1")||args.ids.includes("0:1")||args.ids.includes("0"))throw "Invalid uninstall request";
        window.removedFixture=true;
        return {removed:2,remaining:[],pending:false,skipped:0,lines:[{id:"1",status:"cleaned",path:"HKCU\\Software\\Editor",selected:true,size:0}]};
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
          apps: installed(),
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
          version: "1.5.1",
          installed: window.check !== "portable",
          notes: "[ru] Улучшено сравнение.\n[en] Better comparisons.",
          published: Date.UTC(2026, 11, 28)
        };
      }
      case "install_update":
        throw window.install;
      case "pc_ready":return {powershell:true,winget:true,personal:6,notifications:null,onedrive:false};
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
      case "analyze_disk":
        return diskMap();
      case "disk_begin_read":
        return ++readNumber;
      case "disk_cancel_read":
        cancelled.add(args.request);
        return;
      case "disk_prepare_delete": {
        const { progress, request, token, ids, view } = args;
        if (token !== "map" || ids.join() !== "1" || view !== null || request !== readNumber)
          throw "Unexpected disk selection";
        const send = diskChannel(progress);
        send({ phase: "review", done: 10, total: 1024 });
        if (request === 1) {
          await new Promise((resolve) => (window.finishFirstRead = resolve));
          if (!cancelled.has(request)) throw "Old read was never cancelled";
        }
        send({ phase: "review", done: 1024, total: 1024 });
        send();
        const item = diskMap().rows[0];
        return {
          item, folders: 24, ticket: "review-" + request,
          path: request === 1 ? "Stale review" : "C:\\Projects",
        };
      }
      case "disk_delete": {
        if (args.token !== "map" || args.ticket !== "review-2" || cancelled.has(2))
          throw "Cancelled or stale ticket";
        const send = diskChannel(args.progress);
        send({ phase: "checking", done: 0, total: 1024 });
        send({ phase: "deleting", done: 407, total: 1024 });
        await new Promise((resolve) => (window.finishWrite = resolve));
        send({ phase: "deleting", done: 1024, total: 1024 });
        send({ phase: "refreshing", done: 1024, total: 1024 });
        send();
        return {
          files: 1000, folders: 24, bytes: 1024000,
          root: diskMap(true), parent: diskMap(true), error: null,
        };
      }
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
