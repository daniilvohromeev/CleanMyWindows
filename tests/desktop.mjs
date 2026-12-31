import { chromium } from "playwright";
import { preview, build } from "vite";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { assertCenteredIcons, assertTray } from "./geometry.mjs";

const files = readdirSync("dist/assets").filter((f) => f.endsWith(".js"));
assert.ok(files.length > 0);
for (const file of files)
  assert.doesNotMatch(
    readFileSync("dist/assets/" + file, "utf8"),
    /demoUpdate|demoRoot|Fixture disk|Screen recording\.mp4|CleanMyWindowsTests|mockIPC/,
  );
const chunks = await build({
  configFile: false,
  logLevel: "silent",
  build: {
    lib: {
      entry: "tests/desktop-fixture.js",
      name: "Fixture",
      formats: ["iife"],
    },
    write: false,
    minify: false,
  },
});
const fixture = (Array.isArray(chunks) ? chunks[0] : chunks).output.find(
  (f) => f.type === "chunk",
).code;
const server = await preview({
  preview: { host: "127.0.0.1", port: 1463, strictPort: true },
});
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const errors = [];
async function openWindow(widget) {
  const page = await browser.newPage({
    locale: "en-US",
    colorScheme: "dark",
    viewport: widget
      ? { width: 386, height: 530 }
      : { width: 960, height: 880 },
  });
  page.setDefaultTimeout(5500);
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (["error", "warning"].includes(msg.type())) errors.push(msg.text());
  });
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === "http://127.0.0.1:1463")
      return route.continue();
    errors.push("unexpected network request " + route.request().url());
    return route.abort();
  });
  await page.addInitScript({ content: fixture });
  await page.goto(
    "http://127.0.0.1:1463/" +
      (widget === "surface" ? "?surface" : widget ? "?widget" : ""),
  );
  return page;
}
const commandList = (page) =>
  page.evaluate(() => window.commands.map((c) => c.name));
async function main() {
  const page = await openWindow(false);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const nav = (id) => page.locator(".nav:has(.badge-" + id + ")").click();
  const send = (value) =>
    page.evaluate((val) => window.events("tray-action", val), value);
  const label = page.locator(".updateSettings");
  const toggle = page.getByRole("switch", {
    name: "Tray monitor",
    exact: true,
  });
  await page.locator(".orb.start").waitFor();
  assert.equal(await page.getByText("Demo mode").count(), 0);
  await nav("settings");
  await label.getByText(/Could not check for updates/).waitFor();
  assert.equal(
    await page.getByRole("combobox", { name: "Update channel" }).innerText(),
    "Stable",
  );
  assert.ok(!(await commandList(page)).includes("install_update"));
  await page.evaluate(() => (window.check = "invalid"));
  await label.getByRole("button", { name: "Check", exact: true }).click();
  await label.getByText("Invalid update package.").waitFor();
  await page.evaluate(() => (window.check = "available"));
  await label.getByRole("button", { name: "Check", exact: true }).click();
  await label.getByText("Available version 1.5.1").waitFor();
  assert.deepEqual(
    await page.evaluate(() =>
      window.commands
        .filter((c) => c.name === "check_update")
        .map((c) => c.args.allowHidden),
    ),
    [false, true, true],
  );
  await label.getByRole("button", { name: "Install", exact: true }).click();
  assert.equal(
    await page.locator("dialog[open] .releaseChanges").innerText(),
    "Better comparisons.",
  );
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: "Install", exact: true })
    .click();
  await page.getByText("Update not installed", { exact: true }).waitFor();
  assert.match(
    await page.locator("dialog[open]").innerText(),
    /verify its signature/,
  );
  assert.equal(
    (await commandList(page)).filter((n) => n === "install_update").length,
    1,
  );
  await page.keyboard.press("Escape");
  await page.evaluate(() => (window.failTray = true));
  await toggle.click();
  await page.locator(".monitorSettings [role=alert]").waitFor();
  assert.ok(!(await toggle.isChecked()));
  await page.evaluate(() => (window.failTray = false));
  await toggle.check();
  await page.getByRole("switch", { name: "Windows notifications" }).check();
  await page.getByRole("combobox", { name: "Disk threshold" }).waitFor();
  await button("Show widget").click();
  await page.waitForFunction(() =>
    window.commands.some((c) => c.name === "monitor_show"),
  );
  // A failed native child-window launch opens the same monitor in the main view.
  await send("widget");
  await page.locator("dialog.widgetPreview .driveCapacity").waitFor();
  await assertTray(page);
  await page.locator(".widgetTop button[aria-label=Close]").click();
  await page.locator("dialog.widgetPreview").waitFor({ state: "detached" });
  await send("health");
  await page.locator(".loadSeries").first().waitFor();
  await page.getByText("Low disk space", { exact: true }).waitFor();
  await button("Read sensors").click();
  await page.getByText(/Windows did not report drive health/).waitFor();
  assert.equal(await page.locator(".loadSeries.gpu > b").innerText(), "—");
  await assertCenteredIcons(page, "desktop health");
  await button("Background items").click();
  await page.getByText(/Sections unavailable/).waitFor();
  await send("tasks");
  await page.getByPlaceholder(/Name or PID/i).waitFor();
  await nav("assistant");
  await page.getByText(/Low disk space/).waitFor();
  await page.evaluate(() =>
    window.events("monitor-notice", {
      kind: "removed",
      timestamp: Date.now(),
      drive: "",
      value: 1,
    }),
  );
  await page
    .locator(".line")
    .filter({ hasText: "Check for leftovers" })
    .first()
    .waitFor();
  assert.deepEqual(await page.evaluate(() => window.commandErrors), []);
  console.log(
    "Release UI: update errors, tray rollback, sensors, routing and advisory events PASS",
  );
  await page.close();
}
async function small() {
  const page = await openWindow(true);
  await page.locator(".trayWidget .driveCapacity").waitFor();
  await assertTray(page);
  await page.getByRole("button", { name: "Smart Scan", exact: true }).click();
  await page.getByRole("button", { name: "Scan", exact: true }).click();
  await page.getByRole("button", { name: "Stop", exact: true }).waitFor();
  await page.getByText(/42/).waitFor();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.waitForFunction(() =>
    window.commands.some(
      (c) =>
        c.name === "monitor_scan" &&
        c.args.command === "stop" &&
        c.args.id === "test-run",
    ),
  );
  await page
    .getByRole("button", { name: "Cache estimate", exact: true })
    .click();
  await page.locator(".widgetBottom > button").click();
  await page.getByText(/Partial/).waitFor();
  await page.locator(".widgetBottom > button").click();
  await page.waitForFunction(() =>
    window.commands.some(
      (c) => c.name === "monitor_open" && c.args.target === "clean",
    ),
  );
  const commands = await commandList(page);
  assert.deepEqual(
    commands.filter(
      (n) =>
        ![
          "plugin:window|theme",
          "system_locale",
          "monitor_sample",
          "monitor_open",
          "storage_sources",
          "monitor_quick",
          "monitor_scan",
        ].includes(n),
    ),
    [],
  );
  assert.deepEqual(await page.evaluate(() => window.commandErrors), []);
  console.log(
    "Release UI: compact window, missing telemetry and command scope PASS",
  );
  await page.close();
}
async function surface() {
  const page = await openWindow("surface");
  await page.getByText("Finish", { exact: true }).waitFor();
  await page.getByText(/8[012] s/).waitFor();
  assert.equal(
    await page
      .locator("dialog.screenCover")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(0, 0, 0)",
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(() =>
    window.commands.some((c) => c.name === "display_end"),
  );
  const names = await page.evaluate(() => window.commands.map((c) => c.name));
  assert.deepEqual(
    names.filter(
      (n) => !["system_locale", "display_ready", "display_end"].includes(n),
    ),
    [],
  );
  assert.equal(names.filter((n) => n === "display_end").length, 1);
  assert.deepEqual(await page.evaluate(() => window.commandErrors), []);
  console.log("Release UI display command scope and Esc PASS");
  await page.close();
}
async function inAppManagement() {
  const page = await openWindow(false);
  await page.locator(".nav:has(.badge-apps)").click();
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const sheet = page.locator("dialog.uninstall[open]");
  await button("Delete Classic Player").click();
  await sheet.locator(".warn").waitFor();
  assert.equal(await sheet.locator("button.danger").count(), 0);
  await page.keyboard.press("Escape");
  await button("Delete Sample Editor").click();
  await sheet.locator(".trace").first().waitFor();
  assert.equal(await sheet.locator(".personalTraces input:checked").count(), 0);
  assert.ok(await sheet.locator(".trace input").last().isChecked());
  assert.doesNotMatch(await sheet.innerText(), /[а-яё]/i);
  await button("Uninstall app").click();
  await sheet.getByText("App uninstalled", { exact: true }).waitFor();
  await button("Done").click();
  const sent = await page.evaluate(() =>
    window.commands.filter((c) => c.name === "uninstall"),
  );
  assert.deepEqual(sent, [
    {
      name: "uninstall",
      args: { token: "checked-owned", ids: ["0:0", "1"], verify: false },
    },
  ]);
  assert.deepEqual(await page.evaluate(() => window.commandErrors), []);
  assert.equal(page.context().pages().length, 1);
  console.log(
    "Release UI in-app uninstall, protected saves, no external fallback PASS",
  );
  await page.close();
}
async function nativeAppearance() {
  const page = await openWindow(false);
  await page.locator('.nav[data-module="settings"]').click();
  const mode = page.getByRole("combobox", { name: "Theme", exact: true });
  const expect = (theme, palette) =>
    page
      .locator(
        'html[data-theme="' + theme + '"][data-palette="' + palette + '"]',
      )
      .waitFor();
  await expect("dark", "windows");
  const group = page.getByRole("radiogroup", { name: "Color theme" });
  await group.getByRole("radio", { name: "Ocean" }).check();
  await expect("dark", "ocean");
  await group.getByRole("radio", { name: "Aurora" }).check();
  await expect("dark", "aurora");
  const notify = (scheme) =>
    page.evaluate(
      (value) => window.events("tauri://theme-changed", value),
      scheme,
    );
  await notify("light");
  await expect("light", "aurora");
  await mode.click();
  await page.getByRole("option", { name: "Light", exact: true }).click();
  await notify("dark");
  await expect("light", "aurora");
  await mode.click();
  await page
    .getByRole("option", { name: "System default", exact: true })
    .click();
  await expect("dark", "aurora");
  await page.reload();
  await expect("dark", "aurora");
  assert.deepEqual(await page.evaluate(() => window.commandErrors), []);
  console.log(
    "Release UI follows native appearance and preserves pinned mode PASS",
  );
  await page.close();
}
async function pagination() {
  const page = await openWindow(false);
  await page.evaluate(() => {
    window.longCatalog = Array.from({ length: 151 }, (_, i) => ({
      id: "app" + i,
      name: "Program " + (i + 1),
      version: "1",
      size: 5000 - i,
      publisher: "Fixture",
      block: "",
    }));
  });
  await page.locator('.nav[data-module="apps"]').click();
  const rows = page.locator(".appRow");
  const list = page.locator(".scroll:has(.appRow)");
  await rows.nth(69).waitFor({ state: "attached" });
  assert.equal(await rows.count(), 70);
  assert.equal(
    await page.getByRole("button", { name: "Show more", exact: true }).count(),
    0,
  );
  await rows.first().locator("input").check();
  await list.focus();
  await page.keyboard.press("End");
  await rows.nth(139).waitFor({ state: "attached" });
  assert.equal(await rows.count(), 140);
  assert.ok(await rows.first().locator("input").isChecked());
  assert.ok(
    await list.evaluate(
      (el) =>
        el === document.activeElement &&
        el.scrollTop > 2000 &&
        el.scrollHeight - el.scrollTop - el.clientHeight > 2000,
    ),
  );
  await page.setViewportSize({ width: 1200, height: 900 });
  const anchor = await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight - el.clientHeight - 120;
    for (let n = 0; n < 6; n++) el.dispatchEvent(new Event("scroll"));
    return el.scrollTop;
  });
  await rows.nth(150).waitFor({ state: "attached" });
  assert.equal(await rows.count(), 151);
  assert.ok(Math.abs((await list.evaluate((el) => el.scrollTop)) - anchor) < 2);
  assert.equal(await list.locator(".listEnd").count(), 0);
  await list.press("End");
  await page.waitForFunction(() => {
    const el = document.querySelector(".scroll:has(.appRow)");
    return Math.abs(el.scrollHeight - el.scrollTop - el.clientHeight) < 2;
  });
  assert.ok(
    await rows
      .last()
      .evaluate(
        (el) =>
          el.getBoundingClientRect().bottom <=
          el.closest(".scroll").getBoundingClientRect().bottom + 1,
      ),
  );
  assert.equal(
    new Set(
      await rows
        .locator(".inspectApp")
        .evaluateAll((buttons) => buttons.map((b) => b.title)),
    ).size,
    151,
  );
  assert.deepEqual(await page.evaluate(() => window.commandErrors), []);
  console.log(
    "Release UI automatic paging, retained selection, position and focus PASS",
  );
  await page.close();
}
async function diskDeletion() {
  const page = await openWindow(false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator(".nav:has(.badge-space)").click();
  const projects = page.locator(".driveRow").filter({ hasText: "Projects" });
  const modal = page.locator("dialog.diskAction[open]");
  const progress = modal.getByRole("progressbar");
  await projects.press("Delete");
  await modal.getByText("Checking contents…").waitFor();
  await modal.locator('[aria-valuenow="10"]').waitFor();
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "detached" });
  await projects.press("Delete");
  await modal.locator(".danger:enabled").waitFor();
  await page.evaluate(() => window.finishFirstRead());
  await page.waitForFunction(() =>
    window.commands.some(
      (c) => c.name === "disk_cancel_read" && c.args.request === 1,
    ),
  );
  assert.equal(await modal.locator(".diskPath").innerText(), "C:\\Projects");
  await modal.getByRole("button", { name: "Delete permanently" }).click();
  await modal.locator('[data-phase="deleting"]').waitFor();
  assert.equal(await progress.getAttribute("aria-valuenow"), "407");
  assert.equal(await progress.getAttribute("aria-valuemax"), "1024");
  assert.equal(await progress.getAttribute("aria-label"), "Deleting…");
  assert.equal(
    await progress
      .locator("i")
      .evaluate((el) => getComputedStyle(el).transitionDuration),
    "0s",
  );
  await page.keyboard.press("Escape");
  assert.ok(await modal.isVisible());
  await page.evaluate(() => window.finishWrite());
  await projects.waitFor({ state: "detached" });
  await modal.waitFor({ state: "detached" });
  await page.locator(".driveRow").filter({ hasText: "keep.txt" }).waitFor();
  assert.equal(
    (await commandList(page)).filter((n) => n === "disk_delete").length,
    1,
  );
  assert.deepEqual(await page.evaluate(() => window.commandErrors), []);
  console.log(
    "Release UI disk cancellation, late channel, fresh ticket and progress PASS",
  );
  await page.close();
}

try {
  await diskDeletion();
  await nativeAppearance();
  await pagination();
  await inAppManagement();
  await surface();
  await small();
  await main();
  assert.deepEqual(errors, []);
} catch (e) {
  console.error(errors.slice(0, 6));
  for (const page of browser.contexts().flatMap((c) => c.pages()))
    console.error((await page.locator("body").innerText()).slice(-510));
  throw e;
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
