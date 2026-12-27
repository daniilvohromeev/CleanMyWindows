import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Check the embedded PNG dimensions as well as the ICO directory entries.
const ico = readFileSync("src-tauri/icons/icon.ico");
const resolutions = new Set();
for (let i = 0; i < ico.readUInt16LE(4); i++) {
  const entry = 6 + i * 16,
    offset = ico.readUInt32LE(entry + 12);
  const size = ico[entry] || 256;
  assert.equal(ico.readUInt32BE(offset + 16), size);
  assert.equal(ico.readUInt32BE(offset + 20), size);
  resolutions.add(size);
}
for (const n of [
  16, 20, 24, 28, 32, 36, 40, 44, 48, 60, 64, 72, 80, 96, 128, 160, 192, 256,
]) {
  assert.ok(resolutions.has(n), "Missing Windows icon size " + n);
}

import { createServer } from "vite";
const vite = await createServer({
  server: { host: "127.0.0.1", port: 1432, strictPort: true },
});
await vite.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
let errors = [];
async function run(width, height, theme) {
  const page = await browser.newPage({
    colorScheme: theme,
    viewport: { width, height },
  });
  page.setDefaultTimeout(7500);
  const id = width + "-" + theme;
  page.on("pageerror", (err) => errors.push(String(err)));
  page.on("console", (m) => {
    if (["warning", "error"].includes(m.type()))
      errors.push(m.text().slice(0, 200));
  });
  const wait = (n) => page.waitForTimeout(n);
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const click = async (name) => button(name).click();
  const nav = async (name) =>
    page.locator(".nav").filter({ hasText: name }).click();
  const checkOrb = async (kind) => {
    const metrics = await page.locator(".orb." + kind).evaluate((button) => {
      const ring = button.parentElement.getBoundingClientRect();
      const bounds = button.getBoundingClientRect();
      const text = button.querySelector("span").getBoundingClientRect();
      const dx = (rect) =>
        rect.left + rect.width / 2 - ring.left - ring.width / 2;
      const dy = (rect) =>
        rect.top + rect.height / 2 - ring.top - ring.height / 2;
      return [dx(bounds), dy(bounds), dx(text), dy(text)];
    });
    assert.ok(
      metrics.every((offset) => Math.abs(offset) < 0.1),
      id + " " + kind + " offset " + metrics.join(","),
    );
  };
  const snap = async (n) => {
    await wait(790);

    const filteredIcons = await page.evaluate(() =>
      [...document.querySelectorAll("svg,.badge")]
        .filter(
          (el) =>
            el.getBoundingClientRect().width > 0 &&
            getComputedStyle(el).filter !== "none",
        )
        .map((el) => el.getAttribute("class")),
    );
    assert.deepEqual(filteredIcons, [], id + " " + n + " filtered icon");
    const bugs = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "aside,section,header,.tools,footer,.summary,.line,.tabs,.orb,.care,.orb span,.scrollContent,.choices,.nav.chosen,.choice,.uninstall",
        ),
      ]
        .filter(
          (e) =>
            e.scrollWidth > e.clientWidth + 2 ||
            e.scrollHeight > e.clientHeight + 2,
        )
        .map((e) => [
          e.className,
          e.scrollWidth - e.clientWidth,
          e.scrollHeight - e.clientHeight,
        ]),
    );
    assert.deepEqual(
      bugs,
      [],
      id + " " + n + " overflow: " + JSON.stringify(bugs),
    );
  };
  try {
    await page.goto("http://127.0.0.1:1432");
    await page.waitForSelector(".computer");
    await snap("home");
    for (const screen of [
      "Умная проверка",
      "Очистка",
      "Приватность",
      "Мои файлы",
      "Облако",
    ]) {
      await nav(screen);
      for (const h of [640, 798, 800, 860, 970, 1200, 1550]) {
        await page.setViewportSize({ width, height: h });
        await wait(40);
        const overlaps = await page.evaluate(() => {
          const rect = (css) =>
            document.querySelector(css).getBoundingClientRect();
          const parts = [".art svg", ".copy", ".orb"].map(rect);
          return parts.some(
            (a, i) =>
              a.top < 0 ||
              a.bottom > innerHeight + 1 ||
              parts
                .slice(i + 1)
                .some(
                  (b) =>
                    Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 &&
                    Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1,
                ),
          );
        });
        assert.equal(overlaps, false, screen + " " + width + "×" + h);
      }
    }
    await page.setViewportSize({ width, height });
    await nav("Умная проверка");
    await wait(820);
    await checkOrb("start");
    assert.equal(await page.getByText("Деморежим").count(), 1);
    assert.equal(await page.locator("select").count(), 0);
    assert.equal(
      await page.locator(".nav").filter({ hasText: "Хранилище" }).count(),
      0,
    );
    await nav("Настройки");
    await snap("settings");
    const themeChoice = page.getByRole("combobox", { name: "Тема оформления" });
    await themeChoice.click();
    await snap("menu");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    await themeChoice.click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
    await page.getByRole("combobox", { name: "Возраст" }).click();
    await snap("age");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".choices").count(), 0);
    await nav("Умная проверка");
    await click("Сканировать");
    await snap("scan");
    await checkOrb("stop");
    await page.waitForSelector(".complete");
    await checkOrb("review");
    await snap("care");
    await checkOrb("review");
    await button("Смотреть").hover();
    await wait(400);
    await checkOrb("review");
    assert.equal(
      await page.locator(".complete .module svg.gem .gemFace").count(),
      5,
    );
    assert.ok(
      await page
        .locator(".complete .module svg.gem")
        .evaluateAll((icons) =>
          icons.every(
            (icon) =>
              getComputedStyle(icon).filter === "none" &&
              getComputedStyle(icon).transform === "none",
          ),
        ),
    );
    await nav("Анализ диска");
    await page.locator(".driveRow").first().waitFor();
    await snap("disk");
    await page.locator(".driveRow").filter({ hasText: "Windows" }).click();
    await page.locator(".driveRow").filter({ hasText: "System32" }).waitFor();
    assert.equal(await button("Удалить").count(), 0);
    await click("На уровень выше");
    await page.getByPlaceholder("Поиск в папке").fill("projects");
    await wait(380);
    assert.equal(await page.locator(".driveRow").count(), 1);
    await click("К сводке");
    await page.locator(".module").last().click();
    await page.waitForSelector(".file");
    await page
      .locator(".file")
      .first()
      .click({ position: { x: 4, y: 23 } });
    await snap("duplicates");
    assert.equal(await page.locator(".file input:checked").count(), 1);
    assert.equal(await page.locator(".file input:disabled").count(), 1);
    const edges = await page.evaluate(() => {
      const row = document.querySelector(".file"),
        list = document.querySelector(".scrollBox"),
        rect = row.getBoundingClientRect(),
        edges = list.getBoundingClientRect();
      return [
        edges.left - rect.left,
        edges.right - rect.right,
        getComputedStyle(row).backgroundColor,
        getComputedStyle(row).paddingLeft,
        getComputedStyle(row).paddingRight,
      ];
    });
    assert.equal(edges[0], 0);
    assert.equal(edges[1], 0);
    assert.equal(edges[3], edges[4]);
    assert.notEqual(edges[2], "rgba(0, 0, 0, 0)");
    await click("Удалить");
    await snap("confirm");
    await click("Отмена");
    assert.equal(await page.locator(".file").count(), 4);
    await click("Удалить");
    await click("Удалить навсегда");
    await wait(280);
    await nav("Мои файлы");
    assert.equal(await page.locator(".file").count(), 8);
    await click("Потеряшки");
    await click("Начать поиск");
    await page.locator(".orphan").first().waitFor();
    assert.equal(await page.locator(".orphan input:checked").count(), 0);
    await page.locator(".orphan").first().click();
    await click("Удалить");
    await click("Отмена");
    assert.equal(await page.locator(".orphan").count(), 4);
    await click("Удалить");
    await click("Удалить навсегда");
    await wait(1100);
    assert.equal(await page.locator(".orphan").count(), 3);
    await nav("Быстродействие");
    await click("Автозагрузка");
    await snap("startup");
    await click("Отключить");
    await page.locator("dialog .danger").click();
    await wait(100);
    assert.equal(await page.getByText("Отключено", { exact: true }).count(), 2);
    await click("Включить");
    await page.locator("dialog .danger").click();
    await click("Убрать Discord");
    await click("Убрать из автозагрузки");
    await button("Убрать Discord").waitFor({ state: "detached" });
    await click("Диспетчер задач");
    await page.getByPlaceholder("Имя или PID").fill("Figma");
    await page.locator(".taskRow button").click();
    await click("Закрыть приложение");
    await page.getByText("Нет записей").waitFor();
    await nav("Приложения");
    await snap("apps");
    await page.getByRole("combobox", { name: "Сортировка" }).click();
    await snap("sort");
    await page.getByRole("option", { name: "По имени" }).click();
    await click("Удалить Figma");
    await snap("uninstall");
    await page.getByRole("button", { name: /Реестр ·/ }).click();
    assert.equal(await page.locator(".trace").count(), 3);
    await page.getByRole("button", { name: /Связи ·/ }).click();
    assert.equal(await page.locator(".trace").count(), 2);
    await page.getByRole("button", { name: /Все ·/ }).click();
    await page.locator(".details").first().click();
    await snap("expanded");
    await page.locator(".trace input").last().uncheck();
    await click("Продолжить");
    await snap("accept");
    await click("Назад");
    await click("Отмена");
    assert.equal(await button("Удалить Figma").count(), 1);
    await click("Удалить Figma");
    await click("Продолжить");
    await click("Удалить программу");
    await page.getByText("Программа удалена", { exact: true }).waitFor();
    await snap("done");
    await click("Готово");
    await button("Удалить Figma").waitFor({ state: "detached" });
    await nav("Помощник");
    await snap("assistant");
    await nav("Мои инструменты");
    await snap("tools");
    await nav("История");
    await snap("activity");
    await nav("Облако");
    await snap("cloudStart");
    await click("Сканировать");
    await page.waitForSelector(".file");
    await snap("cloud");
    await page.locator(".file input").first().check();
    await click("Только в облаке");
    await page.locator("dialog .accent").click();
    await wait(180);
    assert.equal(await page.locator(".file").count(), 2);
    console.log(id, "PASS");
  } catch (e) {
    console.log(
      id,
      e.message.slice(0, 800),
      e.stack?.split("at run").at(-1)?.slice(-190),
    );
    errors.push(e.message.slice(0, 90));
  } finally {
    await page.close();
  }
}
await Promise.all([run(960, 640, "light"), run(1160, 760, "dark")]);
await browser.close();
await vite.close();
console.log(errors);
if (errors.length) process.exitCode = 1;
