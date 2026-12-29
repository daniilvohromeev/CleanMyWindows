import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import {
  assertCenteredIcons,
  assertCloudColumns,
  assertStorageRows,
} from "./geometry.mjs";

const server = await createServer({
  server: { host: "127.0.0.1", port: 1447, strictPort: true },
});
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const errors = [];
const shots = process.env.CMW_LAYOUT_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const cases = [
  ["ru", "light", 960, 880, 1],
  ["en", "dark", 960, 880, 1.25],
  ["ru", "dark", 1200, 900, 1.5],
  ["en", "light", 1200, 900, 2],
  // Also cover the independent embedded viewer at earlier canvas sizes.
  ["ru", "light", 960, 640, 1],
  ["en", "dark", 960, 640, 1.25],
  ["ru", "dark", 1024, 768, 1.5],
  ["en", "light", 1160, 760, 2],
  ["ru", "dark", 960, 1250, 1.25],
  ["en", "light", 1490, 650, 1.5],
  ["ru", "light", 1440, 900, 2],
  ["en", "dark", 960, 1200, 1],
];
async function audit([
  language,
  colorScheme,
  width,
  height,
  deviceScaleFactor,
]) {
  const ru = language === "ru";
  const key = [language, colorScheme, width, height, deviceScaleFactor].join(
    "-",
  );
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme,
    locale: ru ? "ru-RU" : "en-US",
    deviceScaleFactor,
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(7500);
  let count = 0,
    current = "start";
  page.on("pageerror", (err) => errors.push([key, current, err.message]));
  page.on("console", (m) => {
    if (["warning", "error"].includes(m.type()))
      errors.push([key, current, m.text().slice(0, 200)]);
  });
  const button = (r, e) =>
    page.getByRole("button", { name: ru ? r : e, exact: true }).first();
  const click = (r, e) => button(r, e).click();
  const nav = (id) => page.locator(".nav:has(.badge-" + id + ")").click();
  const combo = (r, e) =>
    page.getByRole("combobox", { name: ru ? r : e, exact: true });
  const frame = () =>
    page.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r(true))),
        ),
    );
  async function snap(name, keep = false) {
    current = name;
    await frame();
    await assertCenteredIcons(page, name);
    const violations = await page.evaluate(() => {
      const problems = [];
      const visible = (selector) =>
        Array.from(document.querySelectorAll(selector)).filter(
          (el) => el.getClientRects().length && el.clientWidth,
        );
      const id = (el) =>
        [el.className, el.ariaLabel || el.textContent.trim().slice(0, 52)].join(
          " ",
        );
      for (const el of visible(".settingsAbout, .settingsEmpty")) {
        const panel = el.closest(".scrollBox").getBoundingClientRect();
        const inset = parseFloat(
          getComputedStyle(el).getPropertyValue("--inset"),
        );
        const title = el.querySelector("h3");
        const text = el.querySelector("p") ?? el;
        const range = document.createRange();
        range.selectNodeContents(text);
        const copy = range.getBoundingClientRect();
        const offsets = [copy.left - panel.left];
        if (title) {
          const version = el.querySelector("small").getBoundingClientRect();
          offsets.push(
            title.getBoundingClientRect().left - panel.left,
            panel.right - version.right,
          );
        }
        if (
          !offsets.every((x) => Math.abs(x - inset) <= 0.5) ||
          copy.right > panel.right - inset + 0.5 ||
          copy.bottom > el.getBoundingClientRect().bottom - inset + 0.5 ||
          (name === "settings-end" && copy.bottom > panel.bottom - inset + 0.5)
        )
          problems.push(["settings text insets", offsets, copy.toJSON()]);
      }
      for (const el of visible(
        "aside,main,.stage,.panel,.tabs,.tools,.headingText,header,footer,.line,.sheetHead,.buttons,.nav.chosen,.choice,.popupSurface,.popupSurface button,.popupSurface [role=option],.loadGraphs,.loadSeries,.driveCapacity,.widgetLine,.lensNav,.lensEntry,.summary,.branchToggle,.dupNote,.updateSettings,.healthCaption,.complete .module,.planCheck,.orb,.top",
      )) {
        const x = el.scrollWidth - el.clientWidth;
        const y = el.scrollHeight - el.clientHeight;
        if (x > 2 || (y > 2 && !el.matches(".popupSurface")))
          problems.push([id(el), x, y]);
      }
      for (const el of visible(
        ".popupSurface,dialog[open],.top .plain,.nav,.orb,.loadGraphs,.panel footer,.panel > header,.panel > .tabs,.panel > .tools",
      )) {
        const r = el.getBoundingClientRect();
        if (
          r.left < -0.5 ||
          r.top < -0.5 ||
          r.right > innerWidth + 0.5 ||
          r.bottom > innerHeight + 0.5
        )
          problems.push(["outside", id(el), r.toJSON()]);
      }
      for (const el of visible(
        ".scrollBox .line:has(button.plain),.scrollBox .line:has(.choice)",
      )) {
        const cs = getComputedStyle(el);
        if (
          Math.abs(parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) >
          0.2
        )
          problems.push(["padding", id(el), cs.padding]);
      }
      for (const el of visible(".choices,.lensMenu")) {
        if (getComputedStyle(el).animationName !== "none")
          problems.push(["motion", id(el)]);
      }
      const ctx = document.createElement("canvas").getContext("2d");
      for (const field of visible("input[placeholder]")) {
        const style = getComputedStyle(field, "::placeholder");
        ctx.font =
          style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
        const margin =
          parseFloat(style.paddingLeft || "0") +
          parseFloat(style.paddingRight || "0");
        const room =
          field.clientWidth - margin - ctx.measureText(field.placeholder).width;
        if (!field.value && room < 1)
          problems.push(["placeholder", field.placeholder, room]);
      }
      for (const card of visible(".complete .module")) {
        const art = card.querySelector(".gem").getBoundingClientRect();
        const bounds = card.getBoundingClientRect();
        const title = card
          .querySelector(".moduleTitle")
          .getBoundingClientRect();
        const view = card.querySelector(".inspect").getBoundingClientRect();
        const gaps = [
          art.left - title.right,
          bounds.right - art.right,
          art.top - bounds.top,
          view.top - art.bottom,
          bounds.bottom - view.bottom,
          bounds.right - view.right,
        ];
        if (Math.min(...gaps) < 5)
          problems.push(["card", title.width, card.innerText, gaps]);
        for (const node of card.querySelectorAll(".reading span")) {
          const text = document.createRange();
          text.selectNodeContents(node);
          for (const line of text.getClientRects()) {
            if (
              line.right > view.left - 3 &&
              line.bottom > view.top &&
              line.top < view.bottom
            )
              problems.push(["inspect", card.innerText]);
            if (
              line.right > art.left - 3 &&
              line.top < art.bottom &&
              line.bottom > art.top
            )
              problems.push(["art", card.innerText]);
          }
        }
      }

      return problems;
    });
    if (violations.length) errors.push([key, name, violations.slice(0, 8)]);
    if (
      shots &&
      ((keep && width === 960 && height === 880) || violations.length)
    )
      await page.screenshot({ path: shots + "/" + key + "-" + name + ".png" });
    count++;
  }
  try {
    await page.goto("http://127.0.0.1:1447/");
    await page.locator(".computer").waitFor();
    await snap("home", true);
    for (const id of [
      "apps",
      "tools",
      "history",
      "assistant",
      "speed",
      "settings",
    ]) {
      await nav(id);
      await snap(id, true);
      if (id === "apps") {
        await click("Удалить Figma", "Delete Figma");
        const rows = page.locator(".trace .details");
        await rows.first().waitFor();
        await page.locator(".trace input").first().check();
        await snap("trace", true);
        await rows.first().click();
        await page.locator(".traceDetails").first().waitFor();
        await snap("trace-expanded");
        await click("Отмена", "Cancel");
      }
    }
    await combo("Тема оформления", "Theme").click();
    await snap("theme", true);
    await page.keyboard.press("Escape");
    const settings = page.locator(".settingsHeader input");
    const about = page.locator(".settingsAbout");
    await about.scrollIntoViewIfNeeded();
    await snap("settings-end", true);
    await settings.fill(ru ? "О программе" : "About");
    await snap("settings-about");
    assert.ok(await about.isVisible());
    assert.equal(await page.locator(".settingsGroup .line:visible").count(), 0);
    await settings.fill(ru ? "Обратная связь" : "Feedback");
    await snap("settings-feedback");
    assert.ok(await about.isHidden());
    await settings.fill("no-such-setting-123");
    await page.locator(".settingsEmpty").waitFor();
    await snap("settings-no-matches");
    await settings.clear();
    await nav("files");
    await page.locator(".orb.start").click();
    await page.locator(".branchToggle").first().waitFor();
    await page.locator(".branchToggle").first().click();
    await snap("folders", true);
    await click("Дубликаты", "Duplicates");
    await combo("Какую копию оставить", "Copy to keep").click();
    await snap("duplicate-menu", true);
    await page
      .getByRole("option", {
        name: ru ? "Оставить в документах" : "Keep in Documents",
      })
      .click();
    await snap("copies", true);
    await page.locator(".keepButton").first().click();
    await snap("shield", true);
    await nav("cloud");
    await page.locator(".orb.start").click();
    await combo("Состояние OneDrive", "OneDrive status").click();
    await page
      .getByRole("option", { name: ru ? /Все файлы/ : /All files/ })
      .click();
    await snap("cloud", true);
    await assertCloudColumns(page);
    await nav("space");
    await page.locator(".lensEntry").first().waitFor();
    await snap("map", true);
    await assertStorageRows(page);
    const item = page.locator(".driveRow").filter({ hasText: "Projects" });
    await item.focus();
    await page.keyboard.press("Shift+F10");
    await page.locator(".lensMenu").waitFor();
    await snap("context", true);
    await page.keyboard.press("Escape");
    assert.ok(await item.evaluate((el) => el === document.activeElement));
    await page
      .locator(".volumeBubble")
      .filter({ hasText: "Users" })
      .first()
      .click();
    await page.locator(".lensHeading").filter({ hasText: "Users" }).waitFor();
    await snap("inside");
    await nav("speed");
    await click("Состояние ПК", "PC health");
    await page.locator(".driveCapacity").first().waitFor();
    await snap("health", true);
    await click("Фоновые элементы", "Background items");
    await page.locator(".bgItem").first().waitFor();
    await snap("services");
    await nav("smart");
    await page.locator(".orb.start").click();
    await page.locator(".complete .module").last().waitFor();
    await snap("review", true);
    await page.locator(".orb.review").click();
    await page.locator(".file").first().waitFor();
    await snap("clean", true);
    console.log(key, count, "screens");
  } catch (e) {
    errors.push([key, current, e.stack.slice(0, 620)]);
    if (shots)
      await page.screenshot({ path: shots + "/failure-" + key + ".png" });
  } finally {
    await page.close();
  }
}
try {
  for (let i = 0; i < cases.length; i += 2)
    await Promise.all(cases.slice(i, i + 2).map(audit));
} finally {
  await browser.close();
  await server.close();
}
if (errors.length) {
  console.log(JSON.stringify(errors, null, 2));
  process.exitCode = 1;
} else console.log("Layout and keyboard checks PASS");
