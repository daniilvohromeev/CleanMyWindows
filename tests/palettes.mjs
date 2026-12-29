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
  const group = (mode) =>
    page.getByRole("radiogroup", {
      name: ru
        ? mode === "light"
          ? "Светлая тема"
          : "Тёмная тема"
        : mode === "light"
          ? "Light theme"
          : "Dark theme",
    });
  const option = (mode, i) =>
    group(mode).getByRole("radio", { name: names[i], exact: true });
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
    for (const mode of modes) {
      assert.equal(await group(mode).getByRole("radio").count(), 6);
      assert.ok(await option(mode, 0).isChecked());
      for (let i = 0; i < names.length; i++) {
        const sample = group(mode).locator(".themeSample").nth(i);
        samples.set(mode + keys[i], await sample.evaluate(artwork));
      }
    }
    const bounds = await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".paletteOptions")];
      const rect = (el) => el.getBoundingClientRect();
      const names = [...document.querySelectorAll(".paletteNames span")];
      const issues = [];
      const ids = [...document.querySelectorAll("svg [id]")].map((el) => el.id);
      if (ids.length !== new Set(ids).size)
        issues.push("duplicate SVG paint definitions");
      for (const row of rows) {
        const items = [...row.querySelectorAll("label")].map(rect);
        for (const [i, r] of items.entries()) {
          const caption = rect(names[i]);
          const hit = document.elementFromPoint(
            r.x + r.width / 2,
            r.y + r.height / 2,
          );
          if (
            Math.abs(r.x + r.right - caption.x - caption.right) > 1 ||
            names[i].scrollWidth > names[i].clientWidth + 1
          )
            issues.push("label " + i);
          if (
            r.width < 60 ||
            r.height < 44 ||
            !hit.matches('input[type="radio"]')
          )
            issues.push("hit area " + i);
          if (i && r.left - items[i - 1].right < 9)
            issues.push("column gap " + i);
        }
      }
      if (rect(rows[1]).top - rect(rows[0]).bottom < 9) issues.push("row gap");
      return issues;
    });
    assert.deepEqual(bounds, []);
    const query = page.getByPlaceholder(
      ru ? "Поиск по настройкам" : "Search settings",
    );
    await query.fill("aUrOrA");
    await option("dark", 1).waitFor();
    await query.fill(ru ? "Язык" : "Language");
    await page.locator(".palettePicker").waitFor({ state: "hidden" });
    await query.fill("");
    await option("dark", 0).focus();
    await page.keyboard.press("ArrowRight");
    assert.ok(await option("dark", 1).isChecked());
    await expectBoth("light", "windows");
    await option("light", 4).check();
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
      await expectBoth(
        colorScheme,
        colorScheme === "dark" ? "aurora" : "forest",
      );
    }
    assert.deepEqual(await page.evaluate(() => window.themeChanges), [
      ["dark", true],
      ["light", true],
      ["dark", true],
    ]);
    assert.ok(await option("light", 4).isChecked());
    await page.reload();
    await expectBoth("dark", "aurora");
    await nav("settings");
    assert.ok(await option("light", 4).isChecked());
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
      const inactive = await group(other).locator("input:checked").inputValue();
      const unique = new Set();
      for (const i of [1, 2, 3, 4, 5, 0]) {
        await option(mode, i).check();
        await expectBoth(mode, keys[i]);
        assert.equal(
          await group(other).locator("input:checked").inputValue(),
          inactive,
        );
        assert.equal(await group(mode).locator("input:checked").count(), 1);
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
      localStorage.setItem("cmw.palette.dark", "constructor"),
    );
    await page.reload();
    await expectBoth("dark", "windows");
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
