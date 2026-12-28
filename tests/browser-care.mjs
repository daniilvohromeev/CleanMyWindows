import { chromium } from "playwright";
import {
  readFileSync,
  mkdtempSync,
  copyFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import {
  duplicates,
  plan,
  keep,
  allocate,
  closedTabs,
  rank,
  isOld,
  dataOperation,
  messengerOrigin,
  web,
} from "../browser-care/policy.js";
const sampleDownload = {
  url: "blob:https://web.telegram.org/123",
  finalUrl: "blob:https://web.telegram.org/123",
  state: "complete",
  danger: "safe",
};
assert.equal(messengerOrigin(sampleDownload, true), "telegram");
assert.equal(messengerOrigin(sampleDownload, false), undefined);
for (const data of [
  { url: "https://cdn.example/" },
  { referrer: "https://different.example/" },
  { finalUrl: "https://web.telegram.org.example.test" },
  { byExtensionId: "other" },
  { incognito: true },
  { state: "interrupted" },
  { danger: "uncommon" },
]) {
  assert.equal(
    messengerOrigin({ ...sampleDownload, ...data }, true),
    undefined,
  );
}
for (const [url, name] of [
  ["https://web.whatsapp.com/file", "whatsapp"],
  ["blob:https://discord.com/123", "discord"],
  ["https://web.telegram.org.example.invalid", undefined],
  ["http://web.telegram.org", undefined],
]) {
  assert.equal(
    messengerOrigin({ ...sampleDownload, url, finalUrl: url }, true),
    name,
  );
}
const root = resolve("browser-care");
const manifest = JSON.parse(readFileSync(root + "/manifest.json", "utf8"));
const id = createHash("sha256")
  .update(Buffer.from(manifest.key, "base64"))
  .digest("hex")
  .slice(0, 32)
  .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
assert.ok(
  readFileSync("src-tauri/src/browser.rs", "utf8").includes(
    "chrome-extension://" + id + "/",
  ),
);
assert.equal(manifest.incognito, "not_allowed");
assert.deepEqual(manifest.permissions, ["storage"]);
assert.ok(!manifest.host_permissions);
const base = {
  windowId: 1,
  groupId: 2,
  url: "https://example.test/a?x=1",
  title: "Example",
};
const tabs = [
  { ...base, id: 1, pinned: true },
  { ...base, id: 2 },
  { ...base, id: 3, active: true },
  { ...base, id: 4, audible: true },
  { ...base, id: 5, incognito: true },
  { ...base, id: 6, url: "https://example.test/a?x=2" },
];
assert.equal(duplicates(tabs).length, 1);
assert.deepEqual(
  duplicates(tabs)[0].map((t) => t.id),
  [1, 2, 3, 4],
);
assert.equal(keep(tabs).id, 1);
assert.equal(keep(tabs, 2).id, 2);
assert.ok(!web(tabs[4]));
assert.equal(plan(tabs, tabs, "close", true).length, 0);
assert.deepEqual(
  plan(tabs, [tabs[1]], "close", true).map((t) => t.id),
  [2],
);
assert.deepEqual(plan(tabs, [{ ...tabs[1], windowId: 3 }], "pause"), []);
assert.deepEqual(
  plan(tabs, [{ ...tabs[1], url: "https://changed.test/" }], "close"),
  [],
);
assert.equal(isOld(tabs[1], {}, 1), false);
assert.ok(isOld(tabs[1], { 2: 1 }, 1, 86400001));
assert.ok(!isOld(tabs[2], { 3: 1 }, 1, 86400001));
const metrics = allocate([
  { privateMemory: 100, tasks: [{ tabId: 1 }, { tabId: 2 }] },
  { privateMemory: 10, tasks: [{ tabId: 1 }] },
]);
assert.equal(metrics[1].bytes, 10);
assert.ok(metrics[2].shared);
assert.equal(rank({ id: 1, discarded: true }, metrics), -1);
assert.equal(rank({ id: 2 }, metrics), -1);
const mixed = allocate([{ privateMemory: 25, tasks: [{ tabId: 1 }, {}] }]);
assert.equal(mixed[1].bytes, 0);
assert.ok(mixed[1].shared);
const regular = { sessionId: "9", url: "https://site.test/a", title: "Sample" };
assert.deepEqual(
  closedTabs([
    { window: { tabs: [regular] } },
    { tab: { ...regular, incognito: true } },
    { tab: { ...regular, url: "chrome://settings/" } },
    { tab: { ...regular, sessionId: "" } },
    { tab: regular },
  ]).map((i) => i.sessionId),
  ["9"],
);
assert.equal(metrics[2].bytes, 0);
assert.deepEqual(dataOperation("downloads", "day", "", [], 86400001), {
  options: { since: 1 },
  types: { downloads: true },
});
assert.throws(() =>
  dataOperation("cookies", "all", "https://mail.example.test", [
    "https://store.example.test",
  ]),
);
assert.throws(() => dataOperation("storage", "all", "https://one.test/a", []));
assert.throws(() => dataOperation("passwords", "all", "https://one.test", []));
assert.deepEqual(
  dataOperation("storage", "all", "https://one.test", ["https://two.test"])
    .options.origins,
  ["https://one.test"],
);
console.log(
  "PASS review, changed tabs, privacy, origin boundaries, duplicate URLs and shared process accounting",
);

// No browser, URLs or user profile are used for this service worker test.
{
  const passive = { addListener() {} };
  const prefs = {
    pair: "test-profile",
    watchDownloads: true,
    watchMessengers: false,
  };
  const messages = [];
  let completed;
  const item = {
    ...sampleDownload,
    id: 123,
    filename: "C:\\Users\\Test\\Downloads\\clip.txt",
    fileSize: 5,
  };
  globalThis.chrome = {
    action: { onClicked: passive },
    tabs: { onCreated: passive, onRemoved: passive },
    permissions: { onAdded: passive, onRemoved: passive },
    storage: { local: { get: async () => ({ ...prefs }) } },
    runtime: { sendNativeMessage: async (_, msg) => messages.push(msg) },
    downloads: {
      onChanged: {
        addListener: (fn) => {
          completed = fn;
        },
      },
      search: async () => [item],
    },
  };
  try {
    await import("../browser-care/worker.js");
    const save = () =>
      completed({ id: item.id, state: { current: "complete" } });
    await save();
    assert.equal(messages.length, 0);
    prefs.watchMessengers = true;
    await save();
    assert.equal(messages.length, 1);
    assert.deepEqual(Object.keys(messages[0]).sort(), [
      "action",
      "browser",
      "bytes",
      "filename",
      "messenger",
      "pair",
      "protocol",
    ]);
    assert.equal(messages[0].messenger, "telegram");
    assert.doesNotMatch(
      JSON.stringify(messages[0]),
      /https:|blob:|web\\.telegram/,
    );
    item.incognito = true;
    await save();
    item.incognito = false;
    chrome.downloads.search = async () => {
      prefs.watchMessengers = false;
      return [item];
    };
    await save();
    assert.equal(messages.length, 1);
  } finally {
    delete globalThis.chrome;
  }
  console.log(
    "PASS messenger consent, no URLs, incognito exclusion and in-flight revocation",
  );
}

if (process.env.CHROME_TEST_BINARY) {
  const c = await chromium.launchPersistentContext("", {
    headless: true,
    executablePath: process.env.CHROME_TEST_BINARY,
    args: ["--disable-extensions-except=" + root, "--load-extension=" + root],
  });
  try {
    const p = await c.newPage();
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.goto("chrome-extension://" + id + "/panel.html");
    await p.locator("nav button").first().waitFor();
    assert.equal(await p.locator("nav button").count(), 5);
    assert.deepEqual(
      await p.evaluate(() =>
        chrome.permissions.getAll().then((v) => v.permissions),
      ),
      ["storage"],
    );
    await p.locator("nav button").nth(2).click();
    await p.locator("input[type=text]").waitFor();
    await p.locator("nav button").last().click();
    await p.locator("input[type=text]").waitFor();
    assert.ok(await p.evaluate(() => chrome.runtime.id === location.hostname));
    assert.deepEqual(errors, []);
    console.log(
      "PASS unpacked MV3 in an empty Chrome for Testing profile, no optional permissions requested",
    );
  } finally {
    await c.close();
  }
}
// Second empty profile. A temporary copy grants two optional APIs at install
// so automated tests exercise real browser behavior without UI permission prompts.
// The shipping manifest stays unchanged. All pages are synthetic, handled in memory.
if (process.env.CHROME_TEST_BINARY) {
  const dir = mkdtempSync(resolve(tmpdir(), "cmw-sample-extension-"));
  try {
    for (const f of [
      "worker.js",
      "panel.css",
      "panel.html",
      "panel.js",
      "policy.js",
    ])
      copyFileSync(resolve(root, f), resolve(dir, f));
    const grants = ["tabs", "tabGroups", "browsingData", "sessions"];
    writeFileSync(
      resolve(dir, "manifest.json"),
      JSON.stringify({
        ...manifest,
        permissions: [...manifest.permissions, ...grants],
        optional_permissions: manifest.optional_permissions.filter(
          (p) => !grants.includes(p),
        ),
      }),
    );
    const c = await chromium.launchPersistentContext("", {
      headless: true,
      executablePath: process.env.CHROME_TEST_BINARY,
      args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir],
    });
    try {
      await c.route(/^https?:/, (route) =>
        route.fulfill({
          contentType: "text/html",
          body: "<title>Sample</title>",
        }),
      );
      const items = [];
      for (const host of [
        "one.example.test",
        "two.example.test",
        "one.example.test",
        "different.test",
      ]) {
        const p = await c.newPage();
        await p.goto("https://" + host + "/docs");
        await p.evaluate(() => {
          localStorage.setItem("fixture", "keep");
          document.cookie = "fixture=keep;path=/";
        });
        items.push(p);
      }
      const p = await c.newPage();
      p.setDefaultTimeout(7500);
      const errors = [];
      p.on("pageerror", (e) => errors.push(String(e)));
      await p.goto("chrome-extension://" + id + "/panel.html");
      await p.locator("[data-id]").first().waitFor();
      assert.equal(await p.locator("[data-id]").count(), 4);
      await p.locator("select").first().selectOption("duplicates");
      await p.locator("#screen>.tools").nth(1).locator("button").last().click();
      assert.equal(await p.locator(".list input:checked").count(), 1);
      await p.locator("#screen>.tools").nth(1).locator("button").nth(1).click();
      await p.locator("#actions .danger").click();
      await p.waitForFunction(
        () => document.querySelectorAll("[data-id]").length === 0,
      );
      assert.equal(items.filter((x) => x.isClosed()).length, 1);
      const one = [items[0], items[2]].find((x) => !x.isClosed());
      assert.ok(one);
      await p.locator("nav button").nth(3).click();
      await p.getByRole("button", { name: /^(Show|Показать)$/ }).click();
      await p
        .locator("#recentTabs>*")
        .first()
        .waitFor()
        .catch(async (e) => {
          console.error(
            (await p.locator("body").innerText()).slice(-350),
            await p.evaluate(() => chrome.i18n.getUILanguage()),
          );
          throw e;
        });
      const session = p
        .locator("#recentTabs .row")
        .filter({ hasText: "one.example.test" })
        .first();
      await session
        .getByRole("button", { name: /^(Restore|Восстановить)$/ })
        .click();
      await p.locator("#actions button").first().click();
      assert.equal(
        c.pages().filter((x) => x.url() === "https://one.example.test/docs")
          .length,
        1,
      );
      await session
        .getByRole("button", { name: /^(Restore|Восстановить)$/ })
        .click();
      await p.locator("#actions .primary").click();
      await p.waitForFunction(
        async () =>
          (await chrome.tabs.query({})).filter(
            (t) => t.url === "https://one.example.test/docs",
          ).length === 2,
      );
      await p.bringToFront();
      console.log(
        "PASS recently closed tab and cancellation in an isolated profile",
      );
      await p.locator("nav button").nth(2).click();
      const site = p.locator("input[type=text]");
      const clear = async (type) => {
        await p.locator("#screen select").selectOption(type);
        await site.fill("https://one.example.test");
        await p.locator("#screen>.tools button").first().click();
        await p.locator("#actions .danger").click();
      };
      await clear("storage");
      await one.waitForFunction(() => localStorage.getItem("fixture") === null);
      assert.equal(
        await items[1].evaluate(() => localStorage.getItem("fixture")),
        "keep",
      );
      assert.ok(
        await one.evaluate(() => document.cookie.includes("fixture=keep")),
      );
      await clear("cookies");
      await one.waitForFunction(
        () => !document.cookie.includes("fixture=keep"),
      );
      assert.ok(
        await items[3].evaluate(() => document.cookie.includes("fixture=keep")),
      );
      assert.deepEqual(errors, []);
      console.log(
        "PASS real duplicate review, per-origin storage and domain cookie isolation on synthetic sites",
      );
    } finally {
      await c.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
if (process.env.CHROMIUM_PATH) {
  const chrome = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  try {
    for (const lang of ["en", "ru"]) {
      const p = await chrome.newPage({
        locale: lang,
        viewport: { width: 960, height: 640 },
        colorScheme: lang === "en" ? "dark" : "light",
      });
      p.setDefaultTimeout(5000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(String(e)));
      await p.route("**/*", (route) => {
        const f = new URL(route.request().url()).pathname.slice(1);
        if (!["panel.html", "panel.css", "panel.js", "policy.js"].includes(f))
          return route.abort();
        return route.fulfill({
          path: root + "/" + f,
          contentType: f.endsWith(".js")
            ? "application/javascript"
            : f.endsWith(".css")
              ? "text/css"
              : "text/html",
        });
      });
      await p.addInitScript(
        ({ lang, tabs }) => {
          const event = { addListener() {} };
          window.performed = [];
          const storage = {};
          Object.defineProperty(window, "chrome", {
            configurable: true,
            value: {
              extension: { inIncognitoContext: false },
              processes: {
                getProcessInfo: async () => [
                  {
                    privateMemory: 19 * 1048576,
                    tasks: [{ tabId: 1 }, { tabId: 4 }],
                  },
                  { privateMemory: 116 * 1048576, tasks: [{ tabId: 2 }] },
                  { privateMemory: 257 * 1048576, tasks: [{ tabId: 3 }] },
                ],
              },
              i18n: { getUILanguage: () => lang },
              permissions: {
                contains: async () => true,
                request: async () => true,
              },
              storage: {
                session: { get: async () => ({}) },
                local: {
                  get: async () => storage,
                  set: async (value) => Object.assign(storage, value),
                },
              },
              browsingData: {
                remove: async (options, types) =>
                  window.performed.push({ options, types }),
              },
              tabGroups: { query: async () => [] },
              tabs: {
                onRemoved: event,
                onCreated: event,
                onUpdated: event,
                onAttached: event,
                onMoved: event,
                onActivated: event,
                query: async () => tabs,
                remove: async (id) => {
                  window.performed.push(id);
                  tabs = tabs.filter((t) => t.id !== id);
                },
              },
            },
          });
        },
        { lang, tabs },
      );
      await p.goto("http://127.0.0.1:1433/panel.html");
      await p.locator("[data-id]").first().waitFor();
      assert.equal(await p.locator("[data-id]").count(), 5);
      await p.locator("select").nth(2).selectOption("memory");
      assert.equal(
        await p.locator("[data-id]").first().getAttribute("data-id"),
        "3",
      );
      assert.match(await p.locator("[data-id='3']").innerText(), /257/);
      assert.doesNotMatch(
        await p.locator("[data-id='1']").innerText(),
        /19 M|19 М/,
      );
      assert.doesNotMatch(await p.locator("body").innerText(), /[·•]/);
      const capture = async (state) => {
        if (process.env.CMW_BROWSER_SHOTS)
          await p.screenshot({
            path: resolve(
              process.env.CMW_BROWSER_SHOTS,
              "browser-" + state + "-" + lang + ".png",
            ),
          });
      };
      await capture("tabs");
      await p.locator("select").first().selectOption("duplicates");
      await p.locator("#screen>.tools").nth(1).locator("button").last().click();
      assert.equal(await p.locator(".list input:checked").count(), 1);
      const close = p.locator("#screen>.tools").nth(1).locator("button").nth(1);
      await close.click();
      await p.locator("#actions button").first().click();
      assert.deepEqual(await p.evaluate(() => window.performed), []);
      await close.click();
      await p.locator("#actions button").last().click();
      await p.locator('[data-id="2"]').waitFor({ state: "detached" });
      assert.deepEqual(await p.evaluate(() => window.performed), [2]);
      await p.locator("nav button").nth(2).click();
      await p.locator("input[type=text]").fill("https://example.test");
      await capture("sites");
      await p.locator("#screen>.tools button").first().click();
      await p.locator("#actions .danger").click();
      await p.waitForFunction(() => window.performed.length === 2);
      assert.deepEqual(await p.evaluate(() => window.performed[1].types), {
        cache: true,
      });
      assert.equal(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      assert.deepEqual(errors, []);
      await p.locator("nav button").nth(3).click();
      await capture("settings");
      await p.close();
      console.log("PASS browser panel reviewed actions", lang);
    }
  } finally {
    await chrome.close();
  }
}
