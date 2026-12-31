import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({
  server: { host: "127.0.0.1", port: 1459, strictPort: true },
});
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const url = "http://127.0.0.1:1459/";
const errors = [];
const names = ["Windows Blue", "Aurora", "Ocean", "Nordic", "Forest", "Sunset"];
const keys = ["windows", "aurora", "ocean", "nordic", "forest", "sunset"];
const modes = ["light", "dark"];

function track(page) {
  page.setDefaultTimeout(7500);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (e) => {
    if (["error", "warning"].includes(e.type()))
      errors.push(e.text().slice(0, 200));
  });
}
const appearance = (page, mode, palette) =>
  page
    .locator('html[data-theme="' + mode + '"][data-palette="' + palette + '"]')
    .waitFor();

// Compare computed artwork, including the SVG stops. A correct root data
// attribute alone does not catch a light-mode rule overriding a gradient.
function artwork(el) {
  const read = (n, key) => getComputedStyle(n).getPropertyValue(key).trim();
  return {
    wallpaper: read(el, "--welcome"),
    glass: [
      ...el.querySelectorAll('linearGradient[id$="displayTint"] stop'),
    ].map((n) => read(n, "stop-color")),
    edge: [...el.querySelectorAll('radialGradient[id$="case"] stop')].map((n) =>
      read(n, "stop-color"),
    ),
  };
}
async function audit(width, height, locale) {
  const ru = locale === "ru-RU";
  const context = await browser.newContext({
    viewport: { width, height },
    locale,
    colorScheme: "light",
    reducedMotion: ru ? "no-preference" : "reduce",
    deviceScaleFactor: ru ? 1.25 : 1,
  });
  const page = await context.newPage();
  track(page);
  const tray = await context.newPage();
  track(tray);
  const nav = (key) => page.locator('.nav[data-module="' + key + '"]').click();
  const group = page.getByRole("radiogroup", {
    name: ru ? "Цветовая тема" : "Color theme",
  });
  const option = (i) =>
    group.getByRole("radio", { name: names[i], exact: true });
  const modeChoice = page.getByRole("combobox", {
    name: ru ? "Тема оформления" : "Theme",
    exact: true,
  });
  const expectBoth = async (mode, palette) => {
    await Promise.all([
      appearance(page, mode, palette),
      appearance(tray, mode, palette),
    ]);
    const read = (p) =>
      p.evaluate(() =>
        getComputedStyle(document.documentElement)
          .getPropertyValue("--results")
          .trim(),
      );
    assert.equal(await read(page), await read(tray));
  };
  try {
    await page.goto(url);
    await tray.setViewportSize({ width: 386, height: 530 });
    await tray.goto(url + "?tray");
    await tray.locator(".trayWidget").waitFor();
    await expectBoth("light", "windows");
    await nav("settings");
    const samples = new Map();
    assert.equal(await page.locator(".palettePicker").count(), 1);
    assert.equal(await group.getByRole("radio").count(), 6);
    assert.ok(await option(0).isChecked());
    for (const mode of modes) {
      for (let i = 0; i < names.length; i++) {
        const sample = group
          .locator('.themeSample[data-theme="' + mode + '"]')
          .nth(i);
        samples.set(mode + keys[i], await sample.evaluate(artwork));
      }
    }
    const bounds = await group.evaluate((group) => {
      const rect = (el) => el.getBoundingClientRect();
      const issues = [];
      const ids = [...document.querySelectorAll("svg [id]")].map((el) => el.id);
      if (ids.length !== new Set(ids).size)
        issues.push("duplicate SVG paint definitions");
      const labels = [...group.querySelectorAll("label")];
      if (rect(group).height > 110) issues.push("picker taller than one row");
      const first = rect(labels[0]);
      for (const [i, label] of labels.entries()) {
        const r = rect(label),
          caption = label.querySelector(".themeName"),
          title = rect(caption);
        if (
          Math.abs(r.x + r.right - title.x - title.right) > 1 ||
          caption.scrollWidth > caption.clientWidth + 1
        )
          issues.push("caption " + i);
        if (r.width < 80 || r.height < 44 || Math.abs(r.top - first.top) > 1)
          issues.push("hit area " + i);
        for (const x of [0.15, 0.85]) {
          const hit = document.elementFromPoint(
            r.left + r.width * x,
            r.top + 20,
          );
          if (!hit.matches('input[type="radio"]'))
            issues.push("half is not selectable " + i);
        }
        const [light, dark] = [...label.querySelectorAll(".themeSample")];
        if (
          light.dataset.theme !== "light" ||
          dark.dataset.theme !== "dark" ||
          getComputedStyle(dark).clipPath === "none"
        )
          issues.push("pair " + i);
        const a = rect(light.querySelector("svg")),
          b = rect(dark.querySelector("svg"));
        if (
          Math.abs(a.x - b.x) > 0.1 ||
          Math.abs(a.y - b.y) > 0.1 ||
          a.width !== b.width ||
          a.height !== b.height
        )
          issues.push("monitor halves " + i);
        if (i && r.left - rect(labels[i - 1]).right < 9)
          issues.push("gap " + i);
      }
      return issues;
    });
    assert.deepEqual(bounds, []);
    const query = page.getByPlaceholder(
      ru ? "Поиск по настройкам" : "Search settings",
    );
    await query.fill("aUrOrA");
    await option(1).waitFor();
    await query.fill(ru ? "Язык" : "Language");
    await page.locator(".palettePicker").waitFor({ state: "hidden" });
    await query.fill("");
    await option(0).focus();
    await page.keyboard.press("ArrowRight");
    assert.ok(await option(1).isChecked());
    await expectBoth("light", "aurora");
    await option(4).check();
    await expectBoth("light", "forest");
    // Sample before the first paint. Waiting for the transition to finish
    // would miss bright-on-bright text during a system colour change.
    await page.evaluate(() => {
      window.themeChanges = [];
      const observer = new MutationObserver(() => {
        const entry = document.querySelector(".nav:not(.chosen)");
        const reference = document.createElement("span");
        reference.style.color = "var(--nav)";
        document.body.append(reference);
        window.themeChanges.push([
          document.documentElement.dataset.theme,
          getComputedStyle(entry).color === getComputedStyle(reference).color,
        ]);
        reference.remove();
      });
      observer.observe(document.documentElement, {
        attributeFilter: ["data-theme"],
      });
    });
    for (const colorScheme of ["dark", "light", "dark"]) {
      await Promise.all(
        [page, tray].map((p) => p.emulateMedia({ colorScheme })),
      );
      await expectBoth(colorScheme, "forest");
    }
    assert.deepEqual(await page.evaluate(() => window.themeChanges), [
      ["dark", true],
      ["light", true],
      ["dark", true],
    ]);
    assert.ok(await option(4).isChecked());
    await page.reload();
    await expectBoth("dark", "forest");
    await nav("settings");
    assert.ok(await option(4).isChecked());
    for (const mode of modes) {
      const other = mode === "light" ? "dark" : "light";
      await modeChoice.click();
      const label = ru
        ? mode === "light"
          ? "Светлая"
          : "Тёмная"
        : mode === "light"
          ? "Light"
          : "Dark";
      await page.getByRole("option", { name: label, exact: true }).click();
      await Promise.all(
        [page, tray].map((p) => p.emulateMedia({ colorScheme: other })),
      );
      const unique = new Set();
      for (const i of [1, 2, 3, 4, 5, 0]) {
        await option(i).check();
        await expectBoth(mode, keys[i]);
        assert.equal(await group.locator("input:checked").count(), 1);
        await nav("smart");
        const actual = await page.locator(".welcome").evaluate(artwork);
        assert.deepEqual(
          actual,
          samples.get(mode + keys[i]),
          mode + " " + keys[i],
        );
        assert.equal(actual.glass.length, 4);
        unique.add(actual.glass.join(","));
        await nav("settings");
      }
      assert.equal(unique.size, keys.length);
    }
    await page.evaluate(() =>
      localStorage.setItem("cmw.palette", "constructor"),
    );
    await page.reload();
    await expectBoth("dark", "windows");
    await tray.close();
    await page.evaluate(() => {
      localStorage.setItem("cmw.palette.light", "ocean");
      localStorage.setItem("cmw.palette.dark", "nordic");
      localStorage.removeItem("cmw.palette");
    });
    await page.reload();
    await appearance(page, "dark", "nordic");
    await page.waitForFunction(
      () => localStorage.getItem("cmw.palette") === "nordic",
    );
    await nav("settings");
    await modeChoice.click();
    await page
      .getByRole("option", { name: ru ? "Светлая" : "Light", exact: true })
      .click();
    await appearance(page, "light", "nordic");
    console.log(
      "PASS",
      locale,
      width,
      height,
      "previews, keyboard, mode changes, fallback, reload and tray",
    );
  } finally {
    await context.close();
  }
}

try {
  await Promise.all([audit(960, 880, "ru-RU"), audit(1200, 900, "en-US")]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
