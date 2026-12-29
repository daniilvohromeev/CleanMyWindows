import { assertCenteredIcons } from "./geometry.mjs";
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
    locale: "ru-RU",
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
    await assertCenteredIcons(page, n);
    const back = page.locator(".top .plain");
    if (await back.count()) {
      const gaps = await back.evaluate((el) => {
        const b = el.getBoundingClientRect(),
          nav = el.parentElement.getBoundingClientRect();
        return [b.left - nav.left, b.top - nav.top, nav.right - b.right];
      });
      assert.ok(
        gaps[0] >= 17 && gaps[1] >= 9 && gaps[2] > 240,
        id + " back spacing " + gaps,
      );
    }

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
    const diskBubble = (name) =>
      page.locator('.volumeBubble[aria-label^="' + name + '"]').first();
    // Measuring only settled layouts missed collisions during the old
    // per-button animation. Check every rendered frame through navigation.
    await page.evaluate(() => {
      const stats = (window.lensFrames = {
        frames: 0,
        gap: Infinity,
        zoomed: 0,
        run: true,
      });
      function sample() {
        if (!stats.run) return;
        const plane = document.querySelector(".lensPlane");
        if (plane) {
          const rects = [...plane.querySelectorAll(".volumeBubble")].map((b) =>
            b.getBoundingClientRect(),
          );
          if (rects.length > 1) {
            stats.frames++;
            const scale = new DOMMatrix(
              getComputedStyle(plane).transform === "none"
                ? ""
                : getComputedStyle(plane).transform,
            ).a;
            if (scale > 1.02 || scale < 0.98) stats.zoomed++;
            for (let i = 0; i < rects.length; i++)
              for (let j = i + 1; j < rects.length; j++) {
                const a = rects[i],
                  b = rects[j];
                const gap =
                  Math.hypot(
                    (a.left + a.right - b.left - b.right) / 2,
                    (a.top + a.bottom - b.top - b.bottom) / 2,
                  ) -
                  (a.width + b.width) / 2;
                stats.gap = Math.min(stats.gap, gap);
              }
          }
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    const checkMap = async () => {
      await wait(740);
      const metrics = await page.locator(".bubbleField").evaluate((field) => {
        const area = field.getBoundingClientRect();
        const boxes = [...field.querySelectorAll(".volumeBubble")].map((b) =>
          b.getBoundingClientRect(),
        );
        return boxes.every(
          (b, i) =>
            b.x >= area.x - 1 &&
            b.right <= area.right + 1 &&
            b.top >= area.top - 1 &&
            b.bottom <= area.bottom + 1 &&
            boxes
              .slice(i + 1)
              .every(
                (t) =>
                  Math.hypot(
                    (b.x + b.right - t.x - t.right) / 2,
                    (b.top + b.bottom - t.top - t.bottom) / 2,
                  ) >=
                  (b.width + t.width) / 2 - 0.5,
              ),
        );
      });
      assert.ok(metrics, "Bubbles must stay visible and separated");
    };
    await checkMap();
    const tiny = page.locator(".volumeBubble.file").last();
    assert.equal(await tiny.locator("b").count(), 0);
    await tiny.hover();
    const info = page.getByRole("tooltip");
    await info.waitFor();
    assert.ok((await info.innerText()).includes("hiberfil.sys"));
    const geometry = await info.evaluate((el) => {
      const tip = el.getBoundingClientRect();
      const hit = document.querySelector(".volumeBubble.lit");
      const hovered = hit.getBoundingClientRect();
      const split = el.closest(".lensSplit").getBoundingClientRect();
      const gap = (r) =>
        Math.hypot(
          Math.max(
            tip.left - r.x - r.width / 2,
            0,
            r.x + r.width / 2 - tip.right,
          ),
          Math.max(
            tip.top - r.y - r.height / 2,
            0,
            r.y + r.height / 2 - tip.bottom,
          ),
        );
      return {
        outsideTarget: gap(hovered) >= hovered.width / 2 + 3,
        clearCentres: [...document.querySelectorAll(".volumeBubble")].every(
          (b) => gap(b.getBoundingClientRect()) > 0,
        ),
        inside:
          tip.left >= split.left &&
          tip.right <= split.right &&
          tip.top >= split.top &&
          tip.bottom <= split.bottom,
        static:
          !el.querySelector("button") &&
          !document.querySelector(".lensStatus") &&
          [...el.querySelectorAll("*")].every(
            (n) => n.scrollHeight <= n.clientHeight + 1 || !n.clientHeight,
          ),
      };
    });
    assert.ok(Object.values(geometry).every(Boolean), JSON.stringify(geometry));
    await info.hover();
    await wait(210);
    assert.ok(await info.isVisible());
    await page.keyboard.press("Escape");
    await info.waitFor({ state: "hidden" });
    await tiny.focus();
    await info.waitFor();
    assert.ok((await info.innerText()).includes("hiberfil.sys"));
    await diskBubble("Windows").hover();
    await page.getByRole("tooltip").waitFor();
    assert.equal(await page.locator(".driveRow.lit").count(), 1);
    await diskBubble("Windows").click();
    await page.locator(".driveRow").filter({ hasText: "System32" }).waitFor();
    await checkMap();
    await diskBubble("System32").click();
    await page
      .locator(".driveRow")
      .filter({ hasText: "DriverStore" })
      .waitFor();
    await click("Назад по истории");
    await click("Вперёд по истории");
    await page
      .locator(".driveRow")
      .filter({ hasText: "DriverStore" })
      .waitFor();
    await page.locator(".bubbleField").dblclick({ position: { x: 4, y: 4 } });
    await page.locator(".driveRow").filter({ hasText: "System32" }).waitFor();
    assert.equal(await button("Удалить").count(), 0);
    await click("На уровень выше");
    await page.getByPlaceholder("Поиск в папке").fill("projects");
    await wait(380);
    assert.equal(await page.locator(".driveRow").count(), 1);
    await page.locator(".driveRow").first().click();
    await page.locator(".volumeBubble.rest").waitFor();
    await checkMap();
    await page.locator(".volumeBubble.rest").click();
    await page.locator(".volumeBubble.rest").waitFor({ state: "detached" });
    assert.equal(await page.locator(".driveRow").count(), 10);
    await click("Назад по истории");
    await page.locator(".volumeBubble.rest").waitFor();
    for (const h of [height + 40, height + 190, 1050, 1440, 900, height]) {
      await page.setViewportSize({ width, height: h });
      await wait(96);
    }
    await checkMap();
    const stats = await page.evaluate(() => {
      window.lensFrames.run = false;
      return window.lensFrames;
    });
    console.log(id, stats);
    assert.ok(
      stats.frames > 10 && stats.zoomed > 0 && stats.gap >= 4,
      "Bubble collision or missing animation " + JSON.stringify(stats),
    );
    await click("К сводке");
    await page.locator(".module").last().click();
    await page.waitForSelector(".file");
    await page
      .locator(".file")
      .first()
      .click({ position: { x: 4, y: 23 } });
    await snap("duplicates");
    await click("Карта");
    await checkMap();
    await diskBubble("Видео").click();
    await page.locator(".driveRow").filter({ hasText: "Путешествия" }).click();
    await page.locator(".volumeBubble.file").first().click();
    await click("К списку");
    await click("Все файлы");
    const branch = (name) =>
      page
        .locator(".branchToggle")
        .filter({ has: page.locator("b").filter({ hasText: name }) })
        .first();
    const boxFor = (name) =>
      page.getByRole("checkbox", {
        name: "Выбрать ветку " + name,
        exact: true,
      });
    assert.ok(await boxFor("Видео").isChecked());
    await branch("Видео").click();
    await branch("Путешествия").click();
    assert.ok(
      await page
        .locator(".treeLeaf")
        .filter({ hasText: "Исландия.mp4" })
        .locator("input")
        .isChecked(),
    );
    await boxFor("Путешествия").uncheck();
    assert.ok(!(await boxFor("Видео").isChecked()));
    await click("Дубликаты");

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
    assert.equal(await page.locator(".fileTree > .treeGroup").count(), 6);
    await branch("Загрузки").click();
    await boxFor("Загрузки").check();
    assert.ok(
      await page
        .locator(".treeLeaf")
        .filter({ hasText: "Blender.msi" })
        .locator("input")
        .isChecked(),
    );
    await click("Снять выбор");
    for (const tab of ["Большие", "Давние", "Загрузки", "Установщики"]) {
      await click(tab);
      await page.locator(".treeBranch").first().waitFor();
    }
    await boxFor("Загрузки").check();
    await click("Все файлы");
    assert.ok(await boxFor("Загрузки").evaluate((el) => el.indeterminate));
    await click("Снять выбор");
    await click("Потеряшки");
    await click("Начать поиск");
    await page.locator(".orphan").first().waitFor();
    assert.equal(await page.locator(".orphan input:checked").count(), 0);
    const lostQuery = page.getByPlaceholder("Программа или путь");
    await lostQuery.fill("horizon forza");
    assert.equal(await page.locator(".orphan").count(), 1);
    await page.getByRole("button", { name: /Исключённые папки/ }).click();
    assert.match(
      await page.locator(".excludedFolder").innerText(),
      /Сохранения/,
    );
    assert.equal(await button("Удалить").count(), 0);
    await lostQuery.fill("Live Title");
    assert.match(
      await page.locator(".excludedFolder").innerText(),
      /процессом/,
    );
    await lostQuery.fill("Atelier");
    assert.match(
      await page.locator(".treeLeaf").innerText(),
      /Player-prev.log/,
    );
    await lostQuery.fill("relics.tmp");
    await boxFor("Slay the Spire").check();
    await lostQuery.fill("");
    assert.ok(
      await boxFor("Slay the Spire").evaluate((el) => el.indeterminate),
    );
    await click("Удалить");
    assert.equal(await page.locator(".branchReview small").count(), 1);
    await click("Отмена");
    await page.getByRole("combobox", { name: "Возраст потеряшек" }).click();
    await page.getByRole("option", { name: "От 7 дней" }).click();
    await click("Начать поиск");
    await page.locator(".orphan").first().waitFor();
    assert.equal(await page.locator(".orphan input:checked").count(), 0);
    await snap("leftovers");
    assert.equal(await page.locator(".treeLeaf").count(), 0);
    await branch("Slay the Spire").click();
    await branch("Cache").click();
    await branch("Textures").click();
    await boxFor("Textures").check();
    assert.ok(await boxFor("Cache").evaluate((el) => el.indeterminate));
    assert.ok(
      await boxFor("Slay the Spire").evaluate((el) => el.indeterminate),
    );
    assert.equal(await page.locator(".treeLeaf input:checked").count(), 2);
    await boxFor("Slay the Spire").check();
    await branch("Logs").click();
    assert.equal(await page.locator(".treeLeaf input:checked").count(), 5);
    await page.locator(".treeLeaf input").first().uncheck();
    assert.ok(await boxFor("Textures").evaluate((el) => el.indeterminate));
    await boxFor("Slay the Spire").check();
    await snap("leftoverTree");
    await click("Удалить");
    assert.equal(await page.locator(".branchReview small").count(), 5);
    await snap("leftoverReview");
    await click("Отмена");
    assert.equal(await page.locator(".orphan").count(), 7);
    await click("Удалить");
    await click("Удалить навсегда");
    await wait(1100);
    assert.equal(await page.locator(".orphan").count(), 6);
    await branch("SketchShelf").click();
    await boxFor("SketchShelf").check();
    assert.ok(await boxFor("Local › SketchShelf").isChecked());
    assert.ok(await boxFor("Roaming › SketchShelf").isChecked());
    await click("Удалить");
    assert.equal(await page.locator(".branchReview details").count(), 2);
    await click("Отмена");
    await nav("Быстродействие");
    await click("Автозагрузка");
    await snap("startup");
    await click("Отключить");
    await page
      .getByRole("dialog", { name: "Отключить?", exact: true })
      .getByRole("button", { name: "Отключить", exact: true })
      .click();
    await wait(100);
    assert.equal(await page.getByText("Отключено", { exact: true }).count(), 2);
    await click("Включить");
    await page
      .getByRole("dialog", { name: "Включить?", exact: true })
      .getByRole("button", { name: "Включить", exact: true })
      .click();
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
    await page
      .locator(".traceTabs")
      .getByRole("button", { name: /^Реестр\s+\d+$/ })
      .click();
    assert.equal(await page.locator(".trace").count(), 3);
    await page
      .locator(".traceTabs")
      .getByRole("button", { name: /^Связи\s+\d+$/ })
      .click();
    assert.equal(await page.locator(".trace").count(), 2);
    await page
      .locator(".traceTabs")
      .getByRole("button", { name: /^Все\s+\d+$/ })
      .click();
    await page.locator(".details").first().click();
    await snap("expanded");
    await page.locator(".trace input").last().uncheck();
    await snap("accept");
    await click("Отмена");
    assert.equal(await button("Удалить Figma").count(), 1);
    await click("Удалить Figma");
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
async function localizedDisk() {
  const page = await browser.newPage({
    locale: "en-US",
    viewport: { width: 960, height: 640 },
  });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (err) => errors.push(String(err)));
  const nav = async (name) =>
    page.locator(".nav").filter({ hasText: name }).click();
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const row = (name) => page.locator(".driveRow").filter({ hasText: name });
  const menu = page.locator(".lensMenu");
  try {
    await page.goto("http://127.0.0.1:1432");
    await nav("Settings");
    await page.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: "Русский" }).click();
    await button("Справка").waitFor();
    assert.equal(await page.locator("html").getAttribute("lang"), "ru");
    await page.reload();
    await nav("Настройки");
    await page.getByRole("combobox", { name: "Язык" }).click();
    await page.getByRole("option", { name: "Как в Windows" }).click();
    await nav("Disk Analysis");
    await row("Windows").click({ button: "right" });
    await menu.waitFor();
    assert.ok(await menu.locator(".diskRemove").isDisabled());
    assert.match(await menu.innerText(), /protected/);
    await page.keyboard.press("Escape");
    await page
      .locator('.volumeBubble[aria-label^="Projects"]')
      .click({ button: "right" });
    await menu.getByText("Details").click();
    assert.equal(await page.locator(".diskPath").innerText(), "C:\\Projects");
    await page.keyboard.press("Escape");
    await row("Projects").click();
    const first = row("Видеомонтаж");
    await first.focus();
    await page.keyboard.press("Delete");
    await page.locator(".diskAction .danger:enabled").waitFor();
    assert.ok(
      (await page.locator(".diskAction").innerText()).includes("Folders 1"),
    );
    assert.equal(
      await page.evaluate(() => document.activeElement.innerText),
      "Cancel",
    );
    await page.keyboard.press("Escape");
    await first.click({ button: "right" });
    await menu.locator(".diskRemove").click();
    await button("Delete permanently").click();
    await first.waitFor({ state: "detached" });
    await page.locator(".rowMore").filter({ visible: true }).last().click();
    await menu.waitFor();
    const box = await menu.boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 640);
    await menu.locator(".diskRemove").click();
    await page.getByRole("dialog", { name: "Delete file?" }).waitFor();
    await button("Delete permanently").click();
    await page
      .getByText(/Files 22$/)
      .first()
      .waitFor();
    await nav("Settings");
    await page.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: "Русский" }).click();
    await nav("Анализ диска");
    await row("Прототипы").waitFor();
    await nav("Настройки");
    await page.getByRole("combobox", { name: "Язык" }).click();
    await page.getByRole("option", { name: "English" }).click();
    await nav("History");
    await page.getByText("Disk deletion").first().waitFor();
    await nav("Settings");
    await page.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: "English" }).click();
    await page.reload();
    await nav("My Files");
    await button("Find leftovers").click();
    await button("Start search").click();
    await page.locator(".orphan").first().waitFor();
    await button("RenderKit").click();
    await button("Cache").click();
    assert.match(
      await page.locator(".treeLeaf").last().innerText(),
      /No matching EXE or process/,
    );
    assert.equal(await page.locator(".orphan input:checked").count(), 0);
    await page.getByRole("button", { name: /Excluded folders/ }).click();
    assert.equal(await page.locator(".excludedFolder").count(), 4);
    assert.match(
      await page.locator(".excludedFolder").first().innerText(),
      /Game saves/,
    );
    console.log("Language, leftover diagnostics and disk actions PASS");
  } catch (e) {
    errors.push(String(e));
    console.log(e.stack);
    console.log((await page.locator("body").innerText()).slice(-800));
  } finally {
    await page.close();
  }
}
async function updaterSettings() {
  const page = await browser.newPage({
    locale: "de-DE",
    viewport: { width: 960, height: 640 },
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (err) => errors.push(String(err)));
  const settings = () => page.locator(".nav[aria-label=Settings]").click();
  const select = async (name, value) => {
    await page.getByRole("combobox", { name, exact: true }).click();
    await page.getByRole("option", { name: value, exact: true }).click();
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  try {
    await page.goto("http://127.0.0.1:1432/?demoUpdate=1");
    await settings();
    assert.equal(
      await page.getByRole("combobox", { name: "Update channel" }).innerText(),
      "Stable",
    );
    await select("Automatic updates", "Install");
    await button("Cancel").click();
    assert.equal(
      await page.evaluate(() => localStorage.getItem("updates.mode")),
      null,
    );
    await select("Automatic updates", "Install");
    await button("Enable").click();
    assert.equal(
      await page.evaluate(() => localStorage.getItem("updates.mode")),
      "auto",
    );
    await select("Update frequency", "Weekly");
    await page.getByRole("switch", { name: "Check in the tray" }).check();
    assert.equal(
      await page.evaluate(() => localStorage.getItem("updates.interval")),
      "week",
    );
    assert.equal(
      await page.evaluate(() => localStorage.getItem("updates.tray")),
      "true",
    );
    await select("Automatic updates", "Manual");
    await select("Update channel", "Stable");
    await page.reload();
    await settings();
    assert.equal(
      await page
        .getByRole("combobox", { name: "Automatic updates" })
        .innerText(),
      "Manual",
    );
    assert.equal(
      await page.getByRole("combobox", { name: "Update channel" }).innerText(),
      "Stable",
    );
    await button("Check").click();
    await page.getByText("No new versions").waitFor();
    await select("Update channel", "Preview");
    await button("Check").click();
    await page.getByText("Available version 2.0.0").waitFor();
    await button("Install").click();
    await page
      .locator("dialog[open]")
      .getByText("Disk map and cloud review improvements.")
      .waitFor();
    await page
      .locator("dialog[open]")
      .getByRole("button", { name: /What's new 2.0.0/ })
      .waitFor();
    await button("Cancel").click();
    await button("Install").click();
    await page
      .locator("dialog[open]")
      .getByRole("button", { name: "Install" })
      .click();
    await page.getByText("Demo complete").waitFor();
    console.log("Update preferences, channels and simulated installation PASS");
  } catch (e) {
    errors.push(String(e));
    console.log(e.stack);
    console.log((await page.locator("body").innerText()).slice(-790));
  } finally {
    await page.close();
  }
}
await Promise.all([
  updaterSettings(),
  localizedDisk(),
  run(960, 640, "light"),
  run(1160, 760, "dark"),
]);
await browser.close();
await vite.close();
console.log(errors);
if (errors.length) process.exitCode = 1;
