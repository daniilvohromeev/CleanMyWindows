import {
  assertStorageRows,
  assertCenteredIcons,
  assertCloudColumns,
  assertTray,
} from "./geometry.mjs";
import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const url = "http://127.0.0.1:1439";
const vite = await createServer({
  server: { host: "127.0.0.1", port: 1439, strictPort: true },
});
await vite.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const errors = [];
const shots = process.env.CMW_SCREENSHOTS;
if (shots) mkdirSync(shots, { recursive: true });
async function run(width, height, scheme, scenario, lang = "ru") {
  const page = await browser.newPage({
    locale: lang === "ru" ? "ru-RU" : "en-US",
    colorScheme: scheme,
    viewport: { width, height },
    deviceScaleFactor: 1,
  });
  page.setDefaultTimeout(7500);
  const report = (text) => errors.push([scenario.name, width, text]);
  page.on("pageerror", (e) => report(e.message));
  page.on("console", (m) => {
    if (["warning", "error"].includes(m.type())) report(m.text().slice(0, 320));
  });
  const button = (name) =>
    page.getByRole("button", { name, exact: typeof name === "string" }).first();
  const click = (name) => button(name).click();
  const nav = (name) => page.locator(".nav").filter({ hasText: name }).click();
  const sheet = page.locator("dialog[open]").last();
  const snap = async (name) => {
    await page.waitForTimeout(460);
    const icons = await assertCenteredIcons(page, name);
    if (
      name === "tray" ||
      name === "tray-result" ||
      name === "tray-widget" ||
      name === "tray-widget-result"
    )
      await assertTray(page);
    if (name === "growth") {
      const pane = page.locator(".sheetContent");
      assert.ok(
        await pane.evaluate((el) => el.clientHeight >= el.scrollHeight - 1),
        "demo comparison must fit the dialog",
      );
    }
    if (name === "keep") {
      const shields = icons.filter((r) => r.id.includes("Оставить эту копию"));
      assert.ok(shields.length >= 2);
      console.log(
        "Shield centers",
        width,
        shields.map(({ dx, dy }) => [dx, dy]),
      );
    }
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          "aside,section,header,.tools,footer,.line,.tabs,.sheetHead,.buttons,.choice,.choiceBox,.nav.chosen,.actions",
        ),
      ]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 3)
        .map((el) => [
          el.className,
          el.scrollWidth - el.clientWidth,
          el.innerText.slice(0, 90),
        ]),
    );
    if (shots)
      await page.screenshot({
        path: shots + "/" + name + "-" + width + "-" + scheme + ".png",
      });
    assert.deepEqual(
      overflow,
      [],
      name + " horizontal overflow " + JSON.stringify(overflow),
    );
  };
  const field = (name) => page.getByRole("combobox", { name, exact: true });
  const choice = async (name, option) => {
    await field(name).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  try {
    await page.goto(scenario === preferences ? url + "/?missing=1" : url);
    await page.locator(".computer").waitFor();
    await scenario({
      page,
      button,
      click,
      nav,
      sheet,
      snap,
      field,
      choice,
      width,
      height,
      lang,
    });
    console.log("PASS", scenario.name, width, lang);
  } catch (e) {
    if (shots)
      await page.screenshot({
        path: shots + "/failure-" + scenario.name + "-" + width + ".png",
      });
    report(e.stack?.slice(0, 920) || String(e));
    console.log(
      "FAIL",
      scenario.name,
      (await page.locator("body").innerText()).slice(-660),
    );
  } finally {
    await page.close();
  }
}
async function safety({ page, button, click, nav, sheet, snap }) {
  await click("Сканировать");
  await click("Смотреть");
  await page.getByRole("checkbox", { name: /Исландия.mp4/ }).check();
  await page.locator(".tabs button").filter({ hasText: "Очистка" }).click();
  assert.ok(await button("Удалить").isDisabled());
  await page.locator(".file input").first().check();
  await click("Удалить");
  assert.doesNotMatch(await sheet.innerText(), /Исландия/);
  await click("Отмена");
  await click(/Все выбранные 2/);
  await click("Удалить");
  assert.match(await sheet.innerText(), /Исландия/);
  await click("Отмена");
  await nav("Мои файлы");
  await page.getByRole("checkbox", { name: /ветку Видео/ }).check();
  await click("Установщики");
  assert.ok(await button("Удалить").isDisabled());
  await page.locator("footer").getByText("Выбор скрыт фильтром").waitFor();
  await snap("hidden");
  await click("Область проверки");
  await snap("coverage");
  const totals = await sheet
    .locator(".scopeTable tr")
    .evaluateAll((rows) =>
      rows
        .slice(1)
        .reduce(
          (s, r) =>
            s.map(
              (v, i) =>
                v + Number(r.cells[i + 1].textContent.replace(/\s/g, "")),
            ),
          [0, 0],
        ),
    );
  const summary = await sheet
    .locator(".scanFigures")
    .first()
    .locator("b")
    .allTextContents();
  assert.deepEqual(
    totals,
    summary.slice(0, 2).map((s) => Number(s.replace(/\s/g, ""))),
  );
  assert.doesNotMatch(await sheet.innerText(), /Google Chrome/);
  assert.doesNotMatch(await sheet.innerText(), /Пропущено 0|Исключено 0/);
  await sheet.getByRole("columnheader", { name: "Проверено" }).waitFor();
  await click("Готово");
  await click("Все файлы");
  await click(/Добавить в исключения .*Videos$/);
  await snap("protect");
  await click("Защитить");
  await page
    .locator(".treeBranch")
    .filter({ hasText: "Videos" })
    .waitFor({ state: "detached" });
  assert.ok(await button("Удалить").isDisabled());
  await nav("Настройки");
  await page.locator(".guardSettings").scrollIntoViewIfNeeded();
  await snap("exclusions");
  await page.reload();
  await nav("Настройки");
  await click(/Снять защиту .*Videos$/);
  await click("Снять защиту");
  await page.locator("dialog.sheet[open]").waitFor({ state: "detached" });
  await nav("Приложения");
  await click("Удалить Figma");
  await page.locator(".trace").first().waitFor();
  assert.equal(await page.locator(".trace input:checked").count(), 8);
  await page.locator(".trace input").first().uncheck();
  assert.equal(await page.locator(".trace input:checked").count(), 7);
  await snap("review-selection");
  await click("Отмена");
  await click("Добавить в исключения Figma");
  await click("До выхода");
  await page.locator("dialog.sheet[open]").waitFor({ state: "detached" });
  assert.ok(await button("Удалить Figma").isDisabled());
  await page.reload();
  await nav("Приложения");
  assert.ok(await button("Удалить Figma").isEnabled());
  await nav("Анализ диска");
  const projects = page.locator(".driveRow").filter({ hasText: "Projects" });
  await projects.click({ button: "right" });
  await click("Добавить в исключения");
  await click("До выхода");
  await page.locator("dialog.sheet[open]").waitFor({ state: "detached" });
  await projects.click({ button: "right" });
  assert.ok(await page.locator(".diskRemove").isDisabled());
  await page.keyboard.press("Escape");
  await nav("Мои файлы");
  await click("Найти потеряшки");
  await click("Начать поиск");
  await page.getByRole("checkbox", { name: /ветку Slay/ }).check();
  await page.getByPlaceholder("Программа или путь").fill("relics.tmp");
  await click("Удалить");
  assert.equal(await sheet.locator(".branchReview small").count(), 1);
  await click("Отмена");
}
async function drives({ page, button, click, nav, sheet, snap, choice }) {
  await nav("Анализ диска");
  await page.locator(".driveRow").first().waitFor();
  await click("Выбрать диск или папку");
  await snap("drives");
  await sheet.locator(".drivePick").filter({ hasText: "Media" }).click();
  await page.locator(".driveRow").filter({ hasText: "Photos" }).waitFor();
  await snap("data-drive");
  await click("Поиск по всей карте");
  await page.getByPlaceholder("Имя файла или папки").fill("Road");
  await sheet.locator(".drivePick").first().waitFor();
  await snap("global");
  await sheet.locator(".drivePick").first().click();
  await page
    .locator(".driveRow")
    .filter({ hasText: "Road Trip.mp4" })
    .waitFor();
  assert.equal(await page.locator(".driveRow").count(), 1);
  await click("Выбрать диск или папку");
  await click("Выбрать папку");
  await sheet.locator(".locationEntry").first().click();
  await sheet.getByRole("button", { name: "Выбрать эту папку" }).click();
  await page.locator(".driveRow").filter({ hasText: "Game library" }).waitFor();
  await nav("Мои файлы");
  await click("Выбрать диск или папку");
  await sheet.locator(".drivePick").filter({ hasText: "USB SSD" }).click();
  await click("Сканировать");
  await page.locator(".treeBranch").first().waitFor();
  assert.match(await page.locator(".treeBranch").first().innerText(), /E:/);
  await snap("custom-files");
  await nav("Приложения");
  await click("Игры и библиотеки");
  await page.locator(".drivePick").filter({ hasText: "Racing" }).waitFor();
  await choice("Источник", "Игры");
  await snap("games");
  await page.locator(".drivePick").filter({ hasText: "Slay" }).click();
  assert.match(await sheet.innerText(), /Steam/);
  await click("Готово");
  await click(/Мои библиотеки/);
  await click("Выбрать папку");
  await sheet.locator(".locationEntry").first().click();
  await sheet.getByRole("button", { name: "Выбрать эту папку" }).click();
  await sheet.getByText("Подключено").waitFor();
  await snap("libraries");
  await click(/Забыть путь/);
  await click("Забыть путь");
  await sheet.getByText("Подключено").waitFor({ state: "detached" });
  await click("Готово");
  await nav("Мои файлы");
  await click("Потеряшки");
  await click("Начать поиск");
  await page.locator(".orphan").first().waitFor();
  await click("Область проверки");
  assert.match(await sheet.innerText(), /D:/);
  await click("Почему папка пропущена?");
  await sheet.locator(".locationEntry").first().click();
  await sheet.getByRole("button", { name: "Выбрать эту папку" }).click();
  await sheet.getByText(/В этом снимке нет кандидатов/).waitFor();
  await click("Готово");
  await page.getByPlaceholder("Программа или путь").fill("Epic Games");
  assert.match(await page.locator(".excludedFolder").innerText(), /Live Title/);
}

async function cloudFromMap({ page, nav, click, sheet, snap }) {
  await nav("Анализ диска");
  const users = page
    .locator(".driveRow")
    .filter({ has: page.getByText("Users", { exact: true }) });
  await users.click({ button: "right" });
  await click("Открыть облако");
  await sheet.locator(".cloudSource").first().waitFor();
  assert.equal(await sheet.locator(".cloudSource").count(), 2);
  assert.doesNotMatch(await sheet.innerText(), /Dropbox|OneDrive Studio/);
  await snap("cloud-from-map");
  await page.keyboard.press("Escape");
  await users.waitFor();
  await users.click({ button: "right" });
  await page
    .locator(".lensMenu")
    .getByRole("button", { name: "Сведения" })
    .click();
  await sheet.getByRole("button", { name: "Открыть облако" }).click();
  await sheet.locator(".cloudSource").filter({ hasText: "iCloud" }).click();
  await page
    .locator(".headingText")
    .getByText(/iCloud/)
    .waitFor();
  await click("К анализу диска");
  await users.waitFor();
}
async function pinPriority({ page, nav, click, choice, snap }) {
  await nav("Мои файлы");
  await click("Сканировать");
  await click("Дубликаты");
  const box = page
    .locator(".treeGroup")
    .filter({
      has: page.locator(".treeBranch").filter({ hasText: "Архив.zip" }),
    })
    .first();
  await box.locator(".treeLeaf").first().waitFor();
  assert.equal(await box.locator('[data-glyph="FileArchive"]').count(), 3);
  assert.ok(
    (await page
      .locator('.treeLeaf:has-text(".psd") [data-glyph="FileImage"]')
      .count()) > 0,
  );
  const pick = box.locator('.keepButton[aria-label*="Downloads"]');
  await pick.click();
  await choice("Какую копию оставить", "Оставить в документах");
  assert.ok(await pick.evaluate((el) => el.classList.contains("active")));
  const edges = () =>
    box
      .locator(".branchToggle > small, .branchToggle > b")
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().right),
      );
  const before = await edges();
  assert.equal(before.length, 2);
  await box.locator(".selectExtras").click();
  assert.equal(await box.locator(".treeLeaf input:checked").count(), 1);
  assert.deepEqual(
    await edges(),
    before,
    "Changing the group action moved the count or total",
  );
  assert.equal(
    await box.locator('.treeLeaf input[aria-label*="Downloads"]').isChecked(),
    false,
  );
  await snap("pinned-copy");
}
async function diskProgress({ page, nav, click, sheet, snap }) {
  await page.goto(url + "/?slowDisk");
  await page.evaluate(() => {
    window.diskEvents = [];
    window.addEventListener("cmw-timing", ({ detail }) => {
      if (detail.action.startsWith("disk_")) window.diskEvents.push(detail);
    });
  });
  await nav("Анализ диска");
  const row = (name) => page.locator(".driveRow").filter({ hasText: name });
  const projects = row("Projects");
  const review = async () => {
    await projects.click({ button: "right" });
    await page.locator(".lensMenu .diskRemove").click();
    await sheet.locator('[data-phase="review"] [aria-valuemax="33"]').waitFor();
  };
  const cancel = async () => {
    await sheet.getByRole("button", { name: "Отмена" }).click();
    await page.locator(".diskAction").waitFor({ state: "detached" });
    await page
      .getByText("Проверка отменена. Ничего не удалено.", { exact: true })
      .first()
      .waitFor();
  };
  await review();
  assert.ok(await sheet.locator(".danger").isDisabled());
  await snap("disk-check");
  await cancel();
  await row("Games").click();
  await click("Назад по истории");
  await review();
  await page.keyboard.press("Escape");
  await page.locator(".diskAction").waitFor({ state: "detached" });
  await review();
  await sheet.locator(".danger:enabled").waitFor();
  assert.equal(await sheet.locator(".diskPath").innerText(), "C:\\Projects");
  await snap("disk-confirm");
  await sheet.locator(".danger").evaluate((button) => {
    button.click();
    button.click();
  });
  await sheet.locator('[data-phase="checking"]').waitFor();
  await page.keyboard.press("Escape");
  await sheet.locator('[data-phase="deleting"]').waitFor();
  assert.equal(
    await sheet.getByRole("button", { name: "Удалить навсегда" }).count(),
    0,
  );
  await sheet.getByText(/Осталось около/).waitFor();
  const bar = sheet.getByRole("progressbar");
  const value = Number(await bar.getAttribute("aria-valuenow"));
  assert.equal(await bar.getAttribute("aria-valuemax"), "33");
  assert.ok(value > 0 && value < 33);
  await snap("disk-deleting");
  assert.ok(Number(await bar.getAttribute("aria-valuenow")) > value);
  await sheet.locator('[data-phase="refreshing"]').waitFor();
  await page.locator(".diskAction").waitFor({ state: "detached" });
  await projects.waitFor({ state: "detached" });
  await row("Windows").click();
  await row("System32").waitFor();
  const events = await page.evaluate(() => window.diskEvents);
  assert.equal(events.filter((e) => e.action === "disk_delete").length, 1);
  assert.equal(
    events.filter((e) => e.action === "disk_prepare_delete" && !e.ok).length,
    2,
  );
  assert.ok(!events.some((e) => e.action === "disk_page" && !e.ok));
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /Дождитесь завершения/,
  );
}

async function diskFailure({ page, nav, click, sheet, snap }) {
  await page.goto(url + "/?busyDisk");
  await nav("Анализ диска");
  const row = (name) => page.locator(".driveRow").filter({ hasText: name });
  await row("Projects").focus();
  await page.keyboard.press("Delete");
  await click("Удалить навсегда");
  await sheet.getByRole("alert").waitFor();
  assert.match(await sheet.innerText(), /Удалено 0 из 33/);
  assert.equal(await sheet.locator(".danger").count(), 0);
  await snap("disk-locked");
  await sheet.getByRole("button", { name: "Закрыть" }).click();
  await row("Projects").click();
  for (const name of ["Видеомонтаж", "Архив", "Прототипы"]) {
    await page.getByRole("checkbox", { name: "Выбрать ветку " + name }).check();
  }
  await click("Проверить выбор");
  await sheet.locator(".link").first().click();
  await sheet.locator(".danger:enabled").waitFor();
  assert.equal(await sheet.locator(".batchReview .line").count(), 2);
  await click("Удалить навсегда");
  await sheet.getByRole("alert").waitFor();
  assert.match(await sheet.innerText(), /Удалено 2 из 4/);
  assert.equal(
    await sheet.locator(".diskFailedPath").innerText(),
    "C:\\Projects\\Прототипы",
  );
  await row("Архив").waitFor({ state: "detached" });
  await snap("disk-partial");
  await page.keyboard.press("Escape");
  await row("Прототипы").click();
  await row("Материалы.zip").waitFor();
}

async function diskRefresh({ page, nav, click, sheet, snap }) {
  await page.goto(url + "/?changedDisk&deep");
  await page.evaluate(() => {
    window.mapCalls = [];
    window.addEventListener("cmw-timing", ({ detail }) =>
      window.mapCalls.push(detail.action),
    );
  });
  const calls = (action) =>
    page.evaluate(
      (name) => window.mapCalls.filter((n) => n === name).length,
      action,
    );
  await nav("Анализ диска");
  const row = (name) =>
    page
      .locator(".driveRow")
      .filter({ has: page.getByText(name, { exact: true }) });
  await row("Projects").click();
  for (let n = 1; n <= 4; n++) await row("Depth " + n).click();
  await row("Depth 5").press("Delete");
  await sheet.locator(".danger:enabled").click();
  await sheet.getByRole("alert").waitFor();
  assert.doesNotMatch(await sheet.innerText(), /анализ диска/i);
  await sheet.getByRole("button", { name: "Проверить папку" }).click();
  await sheet.getByText("Recent export.zip", { exact: true }).waitFor();
  assert.match(await sheet.innerText(), /Добавлено 1/);
  assert.match(await sheet.innerText(), /Файлов 151/);
  assert.equal(await calls("analyze_disk"), 1);
  assert.equal(await calls("disk_delete"), 1);
  await snap("disk-changes");
  await sheet.getByRole("button", { name: "Отмена" }).click();
  await row("Depth 5").click();
  await row("Recent export.zip").waitFor();
  await click("Проверить снова");
  await page.locator(".analysisProgress").waitFor();
  await row("Recent export.zip").waitFor();
  assert.equal(await calls("analyze_disk"), 2);
  await click("Назад по истории");
  await row("Depth 5").press("Delete");
  await sheet.locator(".danger:enabled").click();
  await sheet.waitFor({ state: "detached" });
  await row("Depth 5").waitFor({ state: "detached" });
  await page
    .locator(".lensTrail")
    .getByText("Depth 4", { exact: true })
    .waitFor();
  assert.equal(await calls("analyze_disk"), 2);
  assert.equal(await calls("disk_delete"), 2);
}
async function diskSearchRows({ page, nav, click, sheet }) {
  await page.goto(url + "/?deep");
  await nav("Анализ диска");
  await click("Поиск по всей карте");
  const search = sheet.locator(".pathInput"),
    list = sheet.locator(".sheetContent"),
    rows = sheet.locator(".drivePick");
  await search.fill("Data ");
  await rows.nth(49).waitFor({ state: "attached" });
  assert.equal(await rows.count(), 50);
  for (const n of [100, 150]) {
    const before = await list.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      return el.scrollTop;
    });
    await rows.nth(n - 1).waitFor({ state: "attached" });
    assert.equal(await rows.count(), n);
    assert.ok(
      Math.abs((await list.evaluate((el) => el.scrollTop)) - before) < 4,
    );
  }
  assert.equal(
    new Set(await rows.locator("b:first-child").allInnerTexts()).size,
    150,
  );
  await search.fill("Data 148.");
  await page.waitForFunction(
    () => document.querySelectorAll("dialog .drivePick").length === 1,
  );
  await rows.first().click();
  await page.locator(".driveRow").filter({ hasText: "Data 148.txt" }).waitFor();
}

async function diskLevel({ page, click, nav, snap, sheet }) {
  await page.goto(url + "/?deep");
  await nav("Анализ диска");
  const row = (t) =>
    page
      .locator(".driveRow")
      .filter({ has: page.getByText(t, { exact: true }) });
  await row("Users").waitFor();
  await row("Users").click({ button: "right" });
  await page
    .locator(".lensMenu")
    .getByRole("button", { name: "Сведения" })
    .click();
  await sheet.getByText(/Пропущены облачные/).waitFor();
  await page.keyboard.press("Escape");
  await row("Projects").click();
  for (let i = 1; i <= 10; i++) await row("Depth " + i).click();
  await row("Data 1.txt").waitFor();
  await click("Скрытые папки пути");
  await snap("path-menu");
  await page.getByRole("menuitem", { name: "Depth 3", exact: true }).click();
  await row("Depth 4").waitFor();
  await click("Назад по истории");
  await row("Data 1.txt").waitFor();
  await click("Выбрать всё на уровне");
  const bar = page.locator(".selectionBar");
  await bar.getByText(/150/).first().waitFor();
  await snap("level-selected");
  await click("Распределение места");
  await sheet.getByText(/без общих жёстких/).waitFor();
  assert.equal(await sheet.locator(".usageLine").count(), 4);
  await snap("space-breakdown");
  await click("Готово");
  await click("Проверить выбор");
  await sheet.locator(".batchReview .reviewPath").first().waitFor();
  assert.equal(await sheet.locator(".batchReview .line").count(), 150);
  await sheet.locator(".reviewPath").first().click();
  await sheet
    .locator(".locationEntry[aria-pressed=true]")
    .filter({ hasText: "Data 1.txt" })
    .waitFor();
  await sheet.getByRole("button", { name: "Готово" }).click();
  assert.equal(await sheet.locator(".batchReview .line").count(), 150);
  await click("Отмена");
  await bar.getByText(/150/).first().waitFor();
  await click("Снять выбор");
  await page.getByPlaceholder("Поиск в папке").fill("Data 147.");
  await row("Data 147.txt").waitFor();
  await click("Выбрать всё на уровне");
  assert.match(await bar.innerText(), /Выбрано 1 /);
}
async function fileFacts({ page, nav, click, choice, sheet, snap }) {
  await nav("Мои файлы");
  await click("Сканировать");
  await click("Обзор моих файлов");
  await snap("my-summary");
  assert.match(await sheet.innerText(), /Сравнить фотографии/);
  await click("Готово");
  await page
    .getByRole("button", { name: "Загрузки", exact: true })
    .last()
    .click();
  await choice("Сортировка", "По имени");
  await page.getByRole("checkbox", { name: /Blender.msi/ }).check();
  await click("Сменить направление");
  assert.ok(
    await page.getByRole("checkbox", { name: /Blender.msi/ }).isChecked(),
  );
  await click("Снять выбор");
  await click("Фильтры файлов");
  await choice("Группировка", "Диапазоны размера");
  await choice("Вид даты", "Метка доступа Windows");
  await snap("age-filters");
  await click("Применить");
  await page.locator(".treeBranch").filter({ hasText: "От 1 ГБ" }).waitFor();
  await snap("size-bands");
  await click("Дубликаты");
  await click(/Выбрать лишние Архив/);
  assert.equal(await page.locator(".treeLeaf input:checked").count(), 1);
  await choice("Порядок групп", "По имени");
  assert.equal(await page.locator(".treeLeaf input:checked").count(), 1);
  await choice("Давность копий", "За 3 месяца");
  assert.equal(await page.locator(".treeBranch").count(), 1);
  await snap("duplicates-new");
  await click("Снять выбор");
  await click("Загрузки");
  await choice("Источник загрузки", "Microsoft Edge 1");
  await snap("downloads-by-app");
  await choice("Источник загрузки", "Telegram Web 1");
  await page.locator(".branchToggle").first().click();
  assert.equal(await page.locator(".treeLeaf").count(), 1);
  await snap("messenger-downloads");
  await click("Установщики");
  await page.locator(".treeBranch").first().waitFor();
  await page.locator(".branchToggle").first().click();
  await snap("setups");
  assert.match(
    await page.locator(".treeLeaf").first().innerText(),
    /Установлена версия/,
  );
}
async function frames({ page, click, nav, sheet, snap }) {
  await nav("Мои файлы");
  await click("Сканировать");
  await click("Дубликаты");
  const first = page.locator(".treeLeaf").first();
  await first.focus();
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu");
  await menu.waitFor();
  await snap("file-menu");
  await page.keyboard.press("Escape");
  assert.ok(await first.evaluate((el) => document.activeElement === el));
  await first.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Сведения" }).click();
  await sheet.locator(".propertyList").waitFor();
  assert.match(await sheet.innerText(), /Метка доступа/);
  await snap("file-data");
  await page.keyboard.press("Escape");
  await first.click({ button: "right" });
  await menu.getByRole("menuitem", { name: /Удалить/ }).click();
  await sheet.getByText(/Удалить выбранные файлы/).waitFor();
  await click("Отмена");
  assert.equal(await page.locator(".treeLeaf input:checked").count(), 0);
  await click("Похожие");
  await click("Сравнить фотографии");
  await page.locator(".photoTile").first().waitFor();
  await click("Выбрать лишние");
  assert.equal(await page.locator(".photoTile input:checked").count(), 2);
  await page.locator(".photoTile").nth(2).click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Оставить этот кадр" }).click();
  await page.locator(".seriesTitle .link").click();
  await click("Выбрать лишние");
  assert.ok(!(await page.locator(".photoTile input").nth(2).isChecked()));
  assert.ok(await page.locator(".photoTile input").first().isChecked());
  await snap("photo-pick");
  await click("Действия с серией 1");
  await menu.getByRole("menuitem", { name: "Добавить в исключения" }).click();
  await click("До выхода");
  await page.locator(".photoTile").first().waitFor({ state: "detached" });
}
async function media({ page, click, button, nav, sheet, snap, choice }) {
  await nav("Мои файлы");
  await click("Сканировать");
  await page.locator(".treeBranch").first().waitFor();
  await click("Фильтры файлов");
  await sheet.getByRole("button", { name: "Изображения" }).click();
  await sheet.getByLabel("До, МБ").fill("21");
  await snap("file-filters");
  await click("Применить");
  assert.equal(await page.locator(".treeBranch").count(), 1);
  await page
    .locator(".branchToggle")
    .filter({ hasText: "Изображения" })
    .click();
  await page.locator(".branchToggle").filter({ hasText: "Alpine" }).click();
  assert.equal(await page.locator(".treeLeaf").count(), 3);
  await page.locator(".treeLeaf").first().focus();
  await page.keyboard.press("Space");
  await sheet.locator(".look img").waitFor();
  await snap("quicklook");
  await page.keyboard.press("ArrowRight");
  await sheet.locator(".look img").waitFor();
  await page.keyboard.press("Escape");
  await click("Дубликаты");
  await snap("duplicates");
  await choice("Какую копию оставить", "Оставить в документах");
  assert.equal(await page.locator(".keepButton.active").count(), 2);
  const keep = page.locator(".keepButton").filter({ visible: true }).first();
  await keep.click();
  await snap("keep");
  await page.locator(".keepButton.active").first().hover();
  await assertCenteredIcons(page, "keep-hover");
  if (shots)
    await page
      .locator(".treeGroup")
      .first()
      .screenshot({
        path: shots + "/shield-" + page.viewportSize().width + ".png",
      });
  await click("Похожие");
  await click("Сравнить фотографии");
  await page.locator(".thumb img").last().waitFor();
  assert.equal(await page.locator(".photoTile input:checked").count(), 0);
  await page.locator(".photoTile input").nth(1).check();
  await page.locator(".photoTile input").nth(2).check();
  assert.ok(await page.locator(".photoTile input").first().isDisabled());
  await snap("similar");
  await click("Удалить");
  assert.equal(await sheet.locator(".review small").count(), 2);
  await click("Отмена");
  await nav("Анализ диска");
  const row = (s) => page.locator(".driveRow").filter({ hasText: s });
  const mark = (name) =>
    page.getByRole("checkbox", {
      name: "Выбрать ветку " + name,
      exact: true,
    });
  await row("Projects").click();
  await mark("Архив").check();
  await click("На уровень выше");
  await mark("Games").check();
  await mark("Projects").check();
  await snap("map-marked");
  await click("Проверить выбор");
  await sheet.locator(".batchReview .line").first().waitFor();
  assert.equal(await sheet.locator(".batchReview .line").count(), 2);
  await snap("multi-review");
  await sheet.getByRole("button", { name: /Снять выбор .*Games/ }).click();
  await sheet.locator(".batchReview .line").first().waitFor();
  assert.equal(await sheet.locator(".batchReview .line").count(), 1);
  await click("Удалить навсегда");
  await row("Projects").waitFor({ state: "detached" });
  assert.equal(await row("Games").count(), 1);
}

async function mailbox({ page, nav, click, snap, sheet, choice }) {
  await page.goto(url + "/?mailError");
  await nav("Мои инструменты");
  await click("Открыть Gmail");
  await click("Подключить Gmail");
  await click("Открыть пример");
  const rows = page.locator(".mailRow");
  await rows.first().waitFor();
  await snap("mail-inbox");
  await page
    .locator(".scroll:has(.mailRow)")
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await page.getByText("Artists digest 5", { exact: true }).waitFor();
  assert.equal(await rows.count(), 15);
  const box = (name) => page.getByRole("checkbox", { name, exact: true });
  assert.ok(await box("Project dates").isDisabled());
  await click("Открыть Winter collection");
  await click("Прочитать текст");
  await sheet.locator(".mailBody").waitFor();
  assert.equal(await sheet.locator("img").count(), 0);
  await snap("mail-text");
  await click("Готово");
  await click("Подборки");
  await snap("mail-collections");
  assert.equal(await rows.filter({ hasText: "Winter collection" }).count(), 1);
  await click("Отправители");
  await box("Выбрать отправителя news@studio.test").check();
  await click("Письма отправителя news@studio.test");
  assert.equal(await page.locator(".nestedMail input:checked").count(), 3);
  await snap("mail-sender");
  assert.equal(await page.locator(".nestedMail .plain").count(), 0);
  assert.equal(await page.locator(".nestedMail .text small").count(), 0);
  assert.equal(
    await page.locator(".mailAuthor").filter({ hasText: "3 письма" }).count(),
    1,
  );
  const sender = page
    .locator(".mailAuthor")
    .filter({ hasText: "news@studio.test" });
  await sender
    .getByRole("button", { name: "Защитить отправителя news@studio.test" })
    .click();
  assert.equal(await page.locator(".nestedMail input:checked").count(), 0);
  await sender
    .getByRole("button", { name: "Снять защиту отправителя news@studio.test" })
    .click();
  await click("Письма");
  await box("Winter collection").check();
  await box("New workshop").check();
  const search = page.getByPlaceholder("Тема или отправитель");
  await search.fill("Winter");
  await page.locator(".mailFooter .danger").click();
  assert.match(await sheet.innerText(), /Winter collection/);
  assert.doesNotMatch(await sheet.innerText(), /New workshop/);
  await snap("mail-hidden");
  await click("Отмена");
  await search.fill("");
  await page.locator(".mailFooter .soft").first().click();
  await sheet.locator(".reviewConsent input").check();
  await sheet.locator(".buttons .soft.accent").click();
  await sheet.getByText(/лимит сервиса/i).waitFor();
  await snap("mail-retry");
  await click(/Проверить повторно 1/);
  await sheet.locator(".reviewConsent input").check();
  await sheet.locator(".buttons .soft.accent").click();
  await sheet.getByText("Выполнено").waitFor();
  await click("Готово");
  await click("Размеры вложений");
  await click(/Проверить размеры/);
  await page.getByText(/Размеры вложений проверены/).waitFor();
  await search.fill("Collection.pdf");
  assert.ok((await rows.count()) > 0 && (await rows.count()) < 15);
  await click("Открыть Research bulletin");
  await sheet.getByText("Collection.pdf").waitFor();
  await snap("mail-attachments");
  await click("Готово");
  await search.fill("");
  await click("Фильтры писем");
  await choice("Размеры вложений", "От 10 МБ");
  await snap("mail-attachment-filter");
  await click("Применить");
  assert.equal(await rows.count(), 2);
  await click("Черновики");
  assert.equal(await rows.count(), 1);
  assert.equal(await rows.locator("input").count(), 0);
  await snap("mail-drafts");
  await click("Корзина");
  await rows.filter({ hasText: "Old invitation" }).waitFor();
  assert.equal(await rows.count(), 1);
  assert.equal(await rows.locator("input").count(), 0);
  assert.equal(await page.locator(".mailFooter .danger").count(), 0);
  await snap("gmail-trash");
  await click("Спам");
  assert.equal(await rows.count(), 1);
  await box("Prize").check();
  await page.locator(".mailFooter .danger").click();
  await click("Отмена");
  await click("Снять выбор");
  await click("Подписки");
  await snap("mail-subscriptions");
  await sender.getByRole("button", { name: "Отписка", exact: true }).click();
  await sheet.getByRole("checkbox").first().check();
  await sheet.getByRole("checkbox").last().check();
  await click("Открыть в Gmail");
  await sheet.getByText(/Отписка ожидает/).waitFor();
  await snap("mail-subscription-review");
  await click("Готово");
  await nav("История");
  const history = await page.locator("body").innerText();
  assert.doesNotMatch(
    history,
    /studio.test|Winter collection|Collection\.pdf|Old invitation|alex1@|New workshop|<img/,
  );
  assert.ok(
    (await page.locator(".activityRow").filter({ hasText: "Gmail" }).count()) >
      0,
  );
}
async function mailEnglish({ page, nav, click, snap }) {
  await nav("Settings");
  await click("Manage accounts");
  await click("Connect Gmail");
  await click("Open example");
  await page.locator(".mailRow").first().waitFor();
  await click("Subscriptions");
  await snap("mail-subscriptions-en");
  await click("Mail filters");
  await snap("mail-filters-en");
  assert.ok(
    !/[а-яё]/i.test(await page.locator("body").innerText()),
    await page.locator("body").innerText(),
  );
}
async function remotePages({ page, nav, click }) {
  await page.goto(url + "/?drivePageError&mailPageStop");
  await page.evaluate(() => {
    window.reads = { online_drive: 0, mail_read: 0 };
    window.addEventListener("cmw-timing", ({ detail }) => {
      if (Object.hasOwn(window.reads, detail.action))
        window.reads[detail.action]++;
    });
  });
  const calls = () => page.evaluate(() => window.reads);
  await nav("Облако");
  await click("Через интернет");
  await click("Подключить Dropbox");
  await click("Открыть пример");
  const remote = page.locator(".onlineRow");
  await page.getByText(/Нет ответа сервиса/).waitFor();
  assert.equal(await remote.count(), 5);
  await page.waitForTimeout(360);
  assert.equal((await calls()).online_drive, 2);
  await click("Повторить");
  await remote.filter({ hasText: "Remote only.txt" }).waitFor();
  assert.equal((await calls()).online_drive, 3);
  assert.equal(await remote.count(), 6);
  await nav("Мои инструменты");
  await click("Открыть Gmail");
  await click("Подключить Gmail");
  await click("Открыть пример");
  await page.locator(".mailRow").first().waitFor();
  const choice = page.getByRole("checkbox", {
    name: "Winter collection",
    exact: true,
  });
  await choice.check();
  await page
    .locator(".scroll:has(.mailRow)")
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await page
    .locator(".mailProgress")
    .getByRole("button", { name: "Продолжить" })
    .waitFor();
  await page.waitForTimeout(360);
  assert.deepEqual(await calls(), { online_drive: 3, mail_read: 2 });
  await page
    .locator(".mailProgress")
    .getByRole("button", { name: "Продолжить" })
    .click();
  await page.getByText("Artists digest 5", { exact: true }).waitFor();
  assert.ok(await choice.isChecked());
  assert.equal((await calls()).mail_read, 3);
  assert.equal(await page.locator(".mailRow").count(), 15);
}
async function onlineDrive({ page, nav, click, button, snap, sheet, choice }) {
  await nav("Облако");
  await click("Через интернет");
  await snap("connect-cloud");
  await click("Подключить Google Drive");
  await click("Отмена");
  assert.equal(await page.locator(".connection").count(), 3);
  await click("Подключить Dropbox");
  await click("Открыть пример");
  await page.locator(".onlineRow").first().waitFor();
  assert.equal(
    await page.getByText("Показать ещё", { exact: true }).count(),
    0,
  );
  await page
    .locator(".onlineRow")
    .filter({ hasText: "Remote only.txt" })
    .waitFor();
  assert.equal(await page.locator(".onlineRow").count(), 6);
  const columns = await page.locator(".onlineRow").evaluateAll((rows) =>
    rows.map((row) => {
      const edge = (node) => Math.round(node.getBoundingClientRect().right);
      return [
        edge(row.querySelector(":scope > b")),
        row.querySelector(".onlineInfo") &&
          edge(row.querySelector(".onlineInfo")),
      ];
    }),
  );
  assert.equal(
    new Set(columns.map((r) => r[0])).size,
    1,
    "sizes align when an action is absent",
  );
  assert.equal(
    new Set(columns.map((r) => r[1]).filter(Boolean)).size,
    1,
    "details controls align for shared and owned files",
  );
  await snap("dropbox");
  await page
    .locator(".onlineRow")
    .filter({ hasText: "Projects" })
    .locator(".launchDetail")
    .click();
  await page
    .locator(".remoteTrail")
    .getByRole("button", { name: "Projects" })
    .waitFor();
  assert.equal(await page.locator(".onlineRow").count(), 1);
  await click("Dropbox");
  await page
    .locator(".onlineRow")
    .filter({ hasText: "Shared plan.pdf" })
    .waitFor();
  assert.equal(await button(/Удалить везде Shared/).count(), 0);
  await click("Удалить везде Studio backup.zip");
  assert.ok(await sheet.locator(".danger").isDisabled());
  await snap("cloud-remote-confirm");
  await click("Отмена");
  await page
    .locator(".onlineRow")
    .filter({ hasText: "Remote only.txt" })
    .waitFor();
  assert.equal(await page.locator(".onlineRow").count(), 6);
  await click("Удалить везде Studio backup.zip");
  await sheet.getByRole("checkbox").check();
  await sheet.locator(".danger").click();
  await page.getByText("Провайдер подтвердил удаление файла.").waitFor();
  await click("Аккаунты");
  await click("Подключить OneDrive");
  await click("Открыть пример");
  await page
    .locator(".onlineRow")
    .filter({ hasText: "Studio backup.zip" })
    .waitFor();
  await click("Сведения Logo.png");
  await sheet.getByText("На этом ПК", { exact: true }).waitFor();
  await click("Готово");
  await click("Аккаунты");
  await page
    .locator(".connection")
    .filter({ hasText: "alex1@" })
    .getByRole("button", { name: "Отключить" })
    .click();
  await sheet.getByRole("button", { name: "Отключить" }).click();
  await page
    .locator(".connection")
    .filter({ hasText: "alex1@" })
    .waitFor({ state: "detached" });
  assert.equal(
    await page.locator(".connection").filter({ hasText: "alex2@" }).count(),
    1,
  );
  await nav("История");
  await choice("Источник истории", "Dropbox 1 Облачный оригинал");
  assert.ok(!(await page.locator("body").innerText()).includes("backup.zip"));
  assert.ok(!(await page.locator("body").innerText()).includes("alex1@"));
  assert.match(
    await page.locator(".summary.activity").innerText(),
    /Удалено в облаке\s+1/,
  );
  await snap("cloud-remote-log");
}
async function accountOverlap({ page, nav, click, sheet, snap }) {
  await page.goto(url + "/?overlapCloud");
  await nav("Облако");
  await click("Выбрать облачную папку");
  await sheet.getByText("Общая папка, только чтение").nth(1).waitFor();
  await sheet
    .locator(".cloudSource")
    .filter({ hasText: "OneDrive Рабочий" })
    .click();
  await page.getByText(/Папки нескольких аккаунтов/).waitFor();
  assert.equal(await page.locator(".line.file input").count(), 0);
  assert.equal(await page.locator("footer .accent").count(), 0);
  await snap("cloud-overlap");
}
async function residentCloud({ page, nav, click, sheet, snap }) {
  await page.goto(url + "/?smallLocal");
  await nav("Облако");
  await click("Сканировать");
  await page.locator(".line.file input").first().check();
  await page.locator("footer").getByText("На ПК 512 МБ").waitFor();
  await click("Карта OneDrive");
  await page.locator(".lens footer").getByText("На ПК 512 МБ").waitFor();
  await click("Только в облаке");
  await sheet.getByText("На ПК 512 МБ").waitFor();
  await sheet.locator(".accent").click();
  await click("К списку");
  await page
    .locator(".cloudReceipt")
    .filter({ hasText: "Подтверждено 512 МБ" })
    .waitFor();
  await click("Выбрать облачную папку");
  await sheet
    .locator(".cloudSource")
    .filter({ hasText: "OneDrive Рабочий" })
    .click();
  await page
    .locator(".file")
    .filter({ hasText: "OneDrive Studio" })
    .first()
    .waitFor();
  assert.equal(await page.locator(".cloudReceipt").count(), 0);
  assert.equal(await page.locator(".line.file:has(.cloudStatus)").count(), 3);
  await nav("История");
  await page
    .locator(".activityRow")
    .filter({ hasText: "Подтверждено" })
    .first()
    .click();
  assert.match(await sheet.innerText(), /Запрошено 512 МБ/);
  assert.match(await sheet.innerText(), /Подтверждено 512 МБ/);
  await snap("cloud-physical");
}
async function cloudSources({ page, nav, click, button, snap, sheet, choice }) {
  await nav("Облако");
  await click("Выбрать облачную папку");
  await sheet.locator(".cloudSource").first().waitFor();
  await snap("cloud-accounts");
  await sheet
    .locator(".cloudSource")
    .filter({ hasText: "OneDrive Рабочий" })
    .click();
  const files = page.locator(".line.file:has(.cloudStatus)");
  await files.first().waitFor();
  assert.equal(await files.count(), 3);
  assert.match(await files.first().innerText(), /OneDrive Studio/);
  await click("Карта OneDrive");
  await page.locator(".driveRow").filter({ hasText: "Documents" }).waitFor();
  assert.match(await page.locator(".lensHeading").innerText(), /Файлов 3/);
  await snap("cloud-map-local");
  await click("К списку");
  await choice("Подборка облачных файлов", "Без доступа 180 дней");
  assert.equal(await files.count(), 1);
  assert.match(await files.first().innerText(), /Проект/);
  await click("Карта OneDrive");
  assert.match(await page.locator(".lensHeading").innerText(), /Файлов 1/);
  await click("К списку");
  await choice("Подборка облачных файлов", "Все размеры и даты");
  await choice("Состояние OneDrive", "Все файлы 6");
  await click("Карта OneDrive");
  await page
    .locator(".driveRow")
    .filter({ hasText: "Documents" })
    .click({ button: "right" });
  await click("Выбрать файлы папки");
  await page
    .locator(".toast")
    .filter({ hasText: /пропущены.*1/i })
    .waitFor();
  assert.match(await page.locator(".lens footer").innerText(), /Выбрано 1/);
  await click("Снять выбор");
  await click("Выбрать всё на уровне");
  assert.match(await page.locator(".lens footer").innerText(), /Выбрано 3/);
  await click("Снять выбор");
  await click("К списку");
  await click("Выбрать облачную папку");
  await sheet.locator(".cloudSource").filter({ hasText: "Dropbox" }).click();
  await files.filter({ hasText: "Dropbox" }).first().waitFor();
  assert.equal(await files.locator("input:enabled").count(), 0);
  assert.equal(await button("Только в облаке").count(), 0);
  await snap("cloud-readonly");
  await click("Выбрать облачную папку");
  await click("Указать папку вручную");
  await click("Выбрать папку");
  await sheet.locator(".locationEntry").first().click();
  await sheet.getByRole("button", { name: "Выбрать эту папку" }).click();
  await files.filter({ hasText: "Projects" }).first().waitFor();
  assert.match(await files.first().innerText(), /Projects/);
  assert.equal(await files.locator("input:enabled").count(), 0);
}
async function onedrive({ page, nav, click, button, choice, snap }) {
  await nav("Облако");
  await click("Сканировать");
  await page.locator(".file").first().waitFor();
  assert.equal(await page.locator(".file").count(), 3);
  await page
    .locator(".line.file")
    .filter({ hasText: "Панорама" })
    .getByRole("button", { name: /Быстрый просмотр/ })
    .click();
  await page.locator("dialog[open] img").first().waitFor();
  await snap("cloud-thumbnail");
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: "Закрыть", exact: true })
    .click();
  await choice("Состояние OneDrive", "Все файлы 6");
  assert.equal(await page.locator(".file input:disabled").count(), 3);
  await snap("onedrive-status");
  await assertCloudColumns(page);
  if (shots)
    await page
      .locator(".line.file:has(.cloudStatus)")
      .filter({ hasText: "Не подтверждено" })
      .screenshot({
        path: shots + "/status-" + page.viewportSize().width + ".png",
      });
  await page.getByRole("combobox", { name: "Состояние OneDrive" }).click();
  assert.ok(
    await page
      .locator(".choices [role=option]")
      .evaluateAll((rows) =>
        rows.every((r) => r.scrollWidth <= r.clientWidth + 1),
      ),
  );
  await page.keyboard.press("Escape");
  await page.locator(".tools input[type=checkbox]").first().check();
  assert.equal(await page.locator(".file input:checked").count(), 3);
  await click("Снять выбор");
  await click("Карта OneDrive");

  await page.locator(".driveRow").filter({ hasText: "Documents" }).click();
  await page.locator(".driveRow").filter({ hasText: "Presentation" }).click();
  assert.ok(await button("Только в облаке").isDisabled());
  await page.locator(".driveRow").filter({ hasText: "Проект" }).click();
  assert.ok(await button("Только в облаке").isEnabled());
  await snap("onedrive-map");
  await click("Только в облаке");
  assert.match(await page.locator("dialog[open]").innerText(), /Проект/);
  assert.doesNotMatch(
    await page.locator("dialog[open]").innerText(),
    /Presentation/,
  );
  await click("Отмена");
  await click("К списку");
  assert.equal(await page.locator(".file input:checked").count(), 1);
}

async function upgrades({ page, nav, click, choice, sheet, snap }) {
  await page.goto(url + "/?upgradeError");
  await nav("Приложения");
  await click("Обновления WinGet");
  await click("Проверить");
  await page.locator(".upgradeRow").last().waitFor();
  await click("Свойства Example Editor");
  await sheet.getByRole("button", { name: "Копировать ссылку" }).waitFor();
  assert.match(await sheet.locator(".versionPair").innerText(), /3\.4\.1/);
  assert.equal((await sheet.innerText()).match(/3\.4\.1/g)?.length, 1);
  await snap("package-info");
  await click("Готово");
  await click(/Неточные совпадения/);
  assert.match(await sheet.innerText(), /Неизвестная версия/);
  await click("Готово");
  await choice("Сортировка", "По версии");
  await click("Выбрать видимые");
  const find = page.getByPlaceholder("Поиск программ");
  await find.fill("Example Editor");
  await page.getByText("Скрыто фильтром 2").waitFor();
  await click("Обновить выбранные 1");
  assert.doesNotMatch(await sheet.innerText(), /Example Viewer|Third App/);
  await sheet
    .getByRole("button", { name: "Установить 1", exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  await find.fill("");
  await click("Обновить выбранные 3");
  await click("Установить 3");
  await sheet.getByRole("button", { name: "Повторить оставшиеся 1" }).waitFor();
  assert.equal(await sheet.getByText("Версия подтверждена").count(), 2);
  await snap("queue-failure");
  await click("Повторить оставшиеся 1");
  await sheet.getByText("Версия подтверждена").nth(2).waitFor();
  assert.equal(await sheet.getByText("Версия подтверждена").count(), 3);
  await click("Готово");
  assert.equal(await page.locator(".upgradeRow").count(), 0);
  await page.goto(url + "/?ignore");
  await nav("Приложения");
  await click("Обновления WinGet");
  await click("Проверить");
  await click(/Добавить в исключения Example Editor/);
  await choice("Какие версии скрывать", "Только версия 3.4.1");
  await click("Защитить");
  await page
    .locator(".upgradeRow")
    .filter({ hasText: "Example Editor" })
    .waitFor({ state: "detached" });
  assert.equal(await page.locator(".upgradeRow").count(), 1);
  await nav("Настройки");
  await page
    .locator(".guardSettings")
    .getByText(/Example.Editor 3.4.1/)
    .waitFor();
}
async function missingNotice({ page, nav, click, snap }) {
  await nav("Помощник");
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("demo-monitor", {
        detail: {
          drive: "Slay the Spire",
          value: 1,
          kind: "removed",
          target: "test-owner",
          id: "a".repeat(64),
          timestamp: Date.now(),
        },
      }),
    ),
  );
  await page.getByRole("button", { name: /^Сообщения/ }).click();
  const notice = page
    .locator(".noticeLine")
    .filter({ hasText: "Slay the Spire" });
  await notice.getByRole("button", { name: "Открыть" }).click();
  await page.locator(".focusedOwner").getByText("Slay the Spire").waitFor();
  await click("Начать поиск");
  await page.locator(".orphan").first().waitFor();
  assert.equal(await page.locator(".orphan").count(), 1);
  await snap("lost-from-alert");
  await click("К помощнику");
  await notice.waitFor();
}
async function vendor({ page, nav, click, snap, sheet, button }) {
  await page.goto(url + "/?chromeUpgrade");
  await nav("Приложения");
  await button("Свойства Photos").waitFor();
  await click("Свойства Google Chrome");
  await click("Проверить обновления");
  await button("Обновить Google Chrome").waitFor();
  await snap("vendor-lookup");
  await page
    .locator(".upgradeRow")
    .filter({ hasText: "Google Chrome" })
    .waitFor();
  await click("Установленные");
  await button("Свойства Photos").waitFor();
  await click("Свойства Google Chrome");
  await sheet.getByText("Обновления WinGet").waitFor();
  assert.equal(await sheet.getByText("Открыть в браузере").count(), 0);
  await sheet.getByRole("button", { name: "Открыть", exact: true }).click();
  await page
    .locator(".upgradeRow")
    .filter({ hasText: "Google Chrome" })
    .waitFor();
  assert.equal(await page.locator(".upgradeRow").count(), 1);
}
async function appReturn({ page, nav, click, button, choice, field, snap }) {
  await page.goto(url + "/?similar-owner");
  await nav("Приложения");
  await button("Свойства Photos").waitFor();
  await choice("Сортировка", "По имени");
  await page.getByPlaceholder("Поиск программ").fill("Figma");
  await page
    .getByRole("checkbox", { name: "В очередь Figma", exact: true })
    .check();
  await click("Свойства Figma");
  await click("Проверить остатки");
  await click("Начать поиск");
  await page
    .getByText("Для этой программы подходящих остатков не найдено")
    .waitFor();
  assert.equal(await page.locator(".orphan").count(), 0);
  assert.equal(
    await page.locator(".lostViews,footer:visible,.empty svg").count(),
    0,
  );
  assert.equal(await button(/Прежние установки/).count(), 0);
  await snap("focused-leftovers");
  await click("Все программы");
  await page.locator(".orphan").filter({ hasText: "Figma Legacy" }).waitFor();
  await click("К программам");
  await button("Свойства Figma").waitFor();
  await page.locator(".appRow input:checked").waitFor();
  assert.equal(
    await page.getByPlaceholder("Поиск программ").inputValue(),
    "Figma",
  );
  assert.equal(await field("Сортировка").innerText(), "По имени");
  assert.equal(await page.locator(".appRow").count(), 1);
  await snap("restored-apps");
  await page.getByPlaceholder("Поиск программ").fill("");
  await choice("Источник", "Steam");
  await click("Свойства Slay the Spire II");
  await click("Проверить остатки");
  await click("К программам");
  await button("Свойства Slay the Spire II").waitFor();
  assert.equal(await field("Источник").innerText(), "Steam");
  assert.equal(await page.locator(".appRow").count(), 1);
}
async function catalog({ page, nav, click, snap, choice, button, sheet }) {
  await nav("Приложения");
  await button("Свойства Photos").waitFor();
  assert.equal(
    await page.locator(".appRow").filter({ hasText: "Figma" }).count(),
    1,
  );
  assert.ok(await button("Удалить Shared Runtime").isDisabled());
  await snap("apps-all");
  await choice("Источник", "Steam");
  await click("Свойства Slay the Spire II");
  await snap("launcher");
  await sheet.getByRole("button", { name: "Закрыть", exact: true }).click();
  assert.equal(await page.locator(".appRow").count(), 1);
  await choice("Источник", "Все источники");
  await choice("Сортировка", "По издателю");
  assert.ok((await page.locator(".appPublisher").count()) > 4);
  await click("Свойства Figma");
  assert.match(await sheet.innerText(), /Нет истории/);
  assert.doesNotMatch(await sheet.innerText(), /Общие 0|Пропущено 0/);
  await snap("app-properties");
  assert.ok(
    await sheet
      .locator(".installSize > div")
      .evaluateAll(
        (els) =>
          els.length === 3 &&
          els.every(
            (el) =>
              el.querySelector("b").getBoundingClientRect().top >=
              el.querySelector("small").getBoundingClientRect().bottom + 3,
          ),
      ),
  );
  await sheet.getByRole("button", { name: "Закрыть", exact: true }).click();
  await choice("Сортировка", "По имени");
  for (const name of ["Blender", "Discord", "Figma"])
    await page
      .getByRole("checkbox", { name: "В очередь " + name, exact: true })
      .check();
  await click("Проверить очередь 3");
  await snap("app-queue");
  await click("Перейти к проверке");
  await page.locator(".trace").first().waitFor();
  assert.equal(await sheet.locator("h2").innerText(), "Blender");
  await click("Удалить программу");
  await sheet.getByText("Программа удалена", { exact: true }).waitFor();
  await click("Готово");
  await click("Перейти к проверке");
  await page.locator(".trace").first().waitFor();
  assert.equal(await sheet.locator("h2").innerText(), "Discord");
  await click("Отмена");
  await button("Удалить Figma").waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await click("Удалить Photos");
  await sheet.getByText("Данные пакета", { exact: true }).waitFor();
  await sheet.locator(".trace .details").click();
  assert.equal(await sheet.getByRole("checkbox").count(), 0);
  await sheet.getByText(/thumbnails.db/).waitFor();
  await snap("package-removal");
  await click("Удалить программу");
  await sheet.getByText("Программа удалена", { exact: true }).waitFor();
  await click("Готово");
  await button("Удалить Photos").waitFor({ state: "detached" });
  await click("Компоненты");
  await click("Проверить Центр обновления Windows");
  await page.getByText("Windows 11", { exact: true }).waitFor();
  await snap("app-components");
  await click(/Studio Reverb/);
  await snap("vst-details");
}
async function operation({ page, nav, click, sheet, snap, choice }) {
  await nav("Настройки");
  await page.getByRole("switch", { name: "Временная диагностика" }).check();
  await nav("Облако");
  await click("Сканировать");
  await page.locator(".file input").first().check();
  await click("Только в облаке");
  await page.locator("dialog[open] .accent").click();
  const receipt = page.locator(".cloudReceipt");
  await receipt.waitFor();
  assert.match(await receipt.innerText(), /Подтверждено 0 Б.*Ожидают 1/);
  await page.waitForFunction(() =>
    document
      .querySelector(".cloudReceipt")
      ?.innerText.match(/Подтверждено [1-9]/),
  );
  await snap("receipt");
  await nav("Настройки");
  await click("Посмотреть отчёт");
  const diagnostics = JSON.parse(await sheet.locator("pre").innerText());
  assert.ok(
    diagnostics.events.some((e) => e.action === "cloud_receipts" && e.ok),
  );
  assert.doesNotMatch(JSON.stringify(diagnostics), /Alex|Горы|Users/);
  await click("Отмена");
  await page.reload();
  await nav("История");
  await choice("Хранить историю", "30 дней");
  await page.locator(".activityRow").first().click();
  assert.match(await sheet.innerText(), /Подтверждено [1-9]/);
  await snap("operation");
  assert.doesNotMatch(await sheet.innerText(), /[a-f0-9]{8}-[a-f0-9]{4}-/i);
  assert.equal(await sheet.getByRole("combobox").count(), 0);
  await click("Экспорт отчёта");
  await click("Сохранить JSON");
  await sheet.getByText("Documents", { exact: true }).click();
  await snap("location-save");
  await sheet.getByRole("button", { name: "Отмена" }).click();
  const report = JSON.parse(await sheet.locator("pre").innerText());
  assert.equal(report.rows[0].status, "ok");
  assert.ok(report.confirmed > 0);
  assert.doesNotMatch(JSON.stringify(report), /Users|Alex|Горы/);
  await click("Отмена");
  await click("Готово");
  await click("Очистить историю");
  await page.locator("dialog[open] .accent").click();
  await page.reload();
  await nav("История");
  assert.equal(await page.locator(".activityRow").count(), 0);
}
async function traceSelection({ page, nav, click, sheet, snap, choice }) {
  await nav("Приложения");
  await click("Удалить Figma");
  await click(/Почему пропущено/);
  await sheet.getByText("У задания несколько действий").waitFor();
  assert.equal(await sheet.getByRole("checkbox").count(), 0);
  await snap("protected-links");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("dialog.uninstall[open]").count(), 1);
  await page.locator(".allTraces input").uncheck();
  const trace = page.locator(".trace").nth(1);
  await trace.locator(".details").click();
  assert.equal(await trace.locator(".traceChoice input").count(), 3);
  await trace.locator(".traceDirectory input").first().check();
  await trace.locator(".traceChoice input").nth(1).uncheck();
  assert.equal(await trace.locator(".traceChoice input:checked").count(), 1);
  assert.ok(
    await trace
      .locator(".line input")
      .first()
      .evaluate((el) => el.indeterminate),
  );
  await snap("trace-choose");
  assert.ok(await trace.locator(".traceChoice input").first().isChecked());
  assert.equal(await page.locator(".traceChoice input:checked").count(), 1);
  await click("Удалить программу");
  await page.getByText("Программа удалена", { exact: true }).waitFor();
  await choice("Исход удаления", "Удалено CleanMyWindows 1");
  assert.match(await sheet.innerText(), /data_1/);
  assert.doesNotMatch(await sheet.innerText(), /data_2/);
  await choice("Исход удаления", "Изменилось после проверки 1");
  assert.match(await sheet.innerText(), /session.log/);
  await snap("trace-result");
  await click("Готово");
}
async function scope({ page, click, nav, sheet, snap, choice }) {
  await click("Состав проверки");
  await click(/Источники Приватность/);
  await snap("scan-options");
  await sheet
    .getByRole("checkbox", { name: "Приватность", exact: true })
    .uncheck();
  await click("Сохранить");
  await page.reload();
  await click("Сканировать");
  await page.locator(".complete .planCheck").last().waitFor();
  const disabled = page.locator(".module").nth(1);
  assert.match(await disabled.innerText(), /Отключено/);
  assert.equal(await disabled.locator("input").isDisabled(), true);
  await snap("scan-off");
  await click(/План действий/);
  assert.doesNotMatch(await sheet.innerText(), /Chrome|Firefox|Приватность/);
  await click("Отмена");
  await click("Смотреть");
  const first = page.locator(".file input:enabled").first();
  await first.check();
  await click("Проверить снова");
  await sheet.getByText("Начать новую проверку?").waitFor();
  await page.keyboard.press("Escape");
  assert.ok(await first.isChecked());
  await click(/Добавить в исключения Все выбранные файлы/);
  await choice("Область исключения", "Очистка");
  await snap("batch-protect");
  await click("Защитить");
  await nav("Настройки");
  await click(/Сбросить список/);
  await click("Отмена");
  assert.equal(
    (await page.locator(".guardSettings .line b").count()) >= 2,
    true,
  );
  await click(/Сбросить список/);
  await click("Снять защиту");
  await page
    .locator(".guardSettings .line")
    .nth(1)
    .waitFor({ state: "detached" });
}
async function continuation({ page, click, sheet, snap }) {
  await page.goto(url + "/?partial=1");
  await click("Сканировать");
  await page.locator(".complete").waitFor();
  await snap("partial");
  await click(/План действий/);
  assert.match(await sheet.innerText(), /Неполный результат/);
  await click("Отмена");
  await click("Смотреть");
  // The summary also has a scan limit notice. Wait for the list itself
  // on both sides of the transition before comparing row counts.
  const files = page.locator(".panel .file");
  await files.first().waitFor();
  await page.locator(".panel .scanLimit").waitFor();
  const count = await files.count();
  await click("Продолжить проверку");
  await page.locator(".complete").waitFor();
  await click("Смотреть");
  await files.first().waitFor();
  assert.equal(await page.locator(".scanLimit").count(), 0);
  assert.equal(await files.count(), count);
}
async function continueViews({ page, nav, click, snap, sheet }) {
  await page.goto(url + "/?partial=1");
  await click("Сканировать");
  await page.locator(".complete").waitFor();
  await click(/План действий/);
  await sheet.getByRole("button", { name: "Продолжить проверку" }).click();
  await page.locator(".complete").waitFor();
  await page.locator(".scanLimit").waitFor({ state: "detached" });
  await page.goto(url + "/?partial=2");
  await click("Сканировать");
  await page.locator(".complete").waitFor();
  await nav("Мои файлы");
  await click("Карта");
  await snap("partial-file-map");
  await click("Продолжить проверку");
  await page.locator(".lens").waitFor();
  await page.getByText("Неполный результат").waitFor({ state: "detached" });
  await click("К списку");
  await click("К сводке");
  await page.locator(".complete").waitFor();
}
async function draft({ page, click, sheet }) {
  await click("Сканировать");
  await page.locator(".complete").waitFor();
  await click("Смотреть");
  const file = page
    .locator(".file")
    .filter({ hasText: "preview.tmp" })
    .first()
    .locator("input")
    .first();
  await file.waitFor();
  assert.equal(await file.isChecked(), false);
  await file.check();
  await file.uncheck();
  await click("К сводке");
  const open = async () => {
    await click(/План действий/);
    await sheet.locator(".planBlock summary").first().click();
  };
  const item = sheet
    .locator('details input[aria-label*="preview.tmp"]')
    .first();
  await open();
  assert.equal(await item.isChecked(), false);
  await item.check();
  await click("Отмена");
  await click("Смотреть");
  assert.equal(await file.isChecked(), true);
  await click("К сводке");
  await open();
  await item.uncheck();
  await click("Отмена");
  await open();
  assert.equal(await item.isChecked(), false);
  await click("Проверить выбор");
  assert.doesNotMatch(await sheet.innerText(), /preview\.tmp/);
}
async function care({ page, nav, click, sheet, snap, choice }) {
  await nav("Настройки");
  await page.getByRole("switch", { name: "Обновления WinGet" }).check();
  await nav("Умная проверка");
  await click("Сканировать");
  await page.locator(".complete .planCheck").last().waitFor();
  assert.equal(await page.locator(".planCheck:checked").count(), 2);
  assert.match(await page.locator(".module").nth(3).innerText(), /2/);
  await page
    .getByRole("checkbox", { name: /Добавить в план Приложения/ })
    .check();
  await page
    .getByRole("checkbox", { name: /Добавить в план Мои файлы/ })
    .check();
  await snap("action-plan");
  await click(/План действий/);
  assert.equal(await sheet.locator(".versionPair").count(), 2);
  assert.equal(
    await sheet.locator(".planBlock:last-child input:checked").count(),
    0,
  );
  await sheet.locator("summary").filter({ hasText: "Дубликаты" }).click();
  assert.equal(
    await sheet.locator("details input[aria-label*=Downloads]:checked").count(),
    0,
  );
  await sheet.locator(".planBlock:last-child input").first().check();
  await snap("plan-edit");
  await click("Проверить выбор");
  assert.match(await sheet.innerText(), /Example.Editor/);
  assert.doesNotMatch(
    await sheet.innerText(),
    /Glacier|Путешествия|Example.Viewer|discord/,
  );
  await snap("plan-confirm");
  await click("Выполнить план");
  await sheet.getByText("Итоги плана").waitFor();
  await click("Готово");
  await page.locator(".module").nth(3).click();
  // View Transitions swap the DOM after capturing the original panel.
  await page.locator(".versionPair").first().waitFor();
  assert.equal(await page.locator(".versionPair").count(), 1);
  await click("Обновить Example Viewer");
  await snap("package-confirm");
  await click("Отмена");
  await nav("Умная проверка");
  await click("Полная проверка");
  await click("Сканировать");
  await page.locator(".complete .planCheck").last().waitFor();
  await page.locator(".module").last().click();
  await page.getByText(/Проверены только загрузки/).waitFor();
}
async function permissions({ page, nav, click, snap, choice, sheet }) {
  await nav("Приватность");
  await click("Управление приватностью");
  await page.locator(".permissionRow").first().waitFor();
  await page
    .getByRole("switch", { name: "Сравнивать при следующих проверках" })
    .check();
  const access = page
    .locator(".permissionRow")
    .filter({ hasText: "Photo Studio" });
  await access.getByText("Разрешено").waitFor();
  await click("Отозвать доступ Photo Studio");
  await sheet.getByRole("button", { name: "Отозвать доступ" }).click();
  await access.getByText("Запрещено").waitFor();
  await page.waitForFunction(
    () => localStorage.getItem("cmw.access.v1") !== null,
  );
  assert.match(await access.innerText(), /Запрещено/);
  assert.equal(
    await page.getByText("Доступ появился после предыдущей проверки").count(),
    0,
  );
  await click("Вернуть доступ Photo Studio");
  await sheet.getByRole("button", { name: "Вернуть доступ" }).click();
  await access.getByText("Разрешено").waitFor();
  await page.getByText("Доступ появился после предыдущей проверки").waitFor();
  await snap("privacy-access");
  await choice("Категория доступа", "Геолокация");
  await page.locator(".empty").filter({ hasText: "Нет данных" }).waitFor();
  await click("Недавние");
  await page.locator(".recentRow").first().waitFor();
  assert.equal(await page.locator(".recentRow button:disabled").count(), 1);
  await click("Убрать из списка");
  await snap("remove-recent");
  await click("Отмена");
  assert.equal(await page.locator(".recentRow").count(), 3);
  await click("Убрать из списка");
  await sheet.getByRole("button", { name: "Убрать из списка" }).click();
  await page
    .locator(".recentRow")
    .filter({ hasText: "Notes.txt" })
    .waitFor({ state: "detached" });
  await click("Wi-Fi");
  await page.getByText("Подключено", { exact: true }).waitFor();
  await snap("saved-networks");
  assert.equal(
    await page.getByRole("button", { name: /^Забыть сеть / }).count(),
    1,
  );
  await click("Забыть сеть Home");
  await click("Отмена");
  await click("Забыть сеть Home");
  await sheet.getByRole("button", { name: "Забыть сеть" }).click();
  await page.getByText("Home", { exact: true }).waitFor({ state: "detached" });
  await page.getByText("Studio", { exact: true }).waitFor();
  await click("Данные браузера");
  await click("Настроить");
  await click("Подготовить");
  await page.locator(".pairCode").waitFor();
  await snap("browser-link");
  await click("Отключить");
  await sheet.getByRole("button", { name: "Отключить" }).click();
  await page.getByText("Расширение не подключено").waitFor();
}
async function assets({ page, click, nav, choice, sheet, snap }) {
  await nav("Мои инструменты");
  await click("Открыть Системные данные");
  await page.getByText("thumbcache_256.db", { exact: true }).waitFor();
  const available = page.getByRole("checkbox", { name: /thumbcache_256/ });
  assert.ok(
    await page.getByRole("checkbox", { name: /thumbcache_1024/ }).isDisabled(),
  );
  await available.check();
  await snap("managed-thumbnails");
  await page.getByRole("button", { name: /^Удалить / }).click();
  await sheet.getByRole("button", { name: "Удалить навсегда" }).click();
  await available.waitFor({ state: "detached" });
  await page.getByText("thumbcache_1024.db", { exact: true }).waitFor();
  await choice("Что проверить", "Проверка настроек");
  await page.getByText("Синтаксическая ошибка JSON").waitFor();
  await snap("settings-check");
  await click("Сведения Cursor");
  await sheet.getByText(/Строка 7/).waitFor();
  await sheet.getByText(/Timeline/).waitFor();
  assert.equal(await sheet.locator(".danger").count(), 0);
  await snap("settings-history");
  await click("Открыть папку");
  await sheet.getByText("settings.json", { exact: true }).waitFor();
  await snap("location-review");
  await sheet.locator(".locationEntry").filter({ hasText: "Archive" }).click();
  await sheet.locator(".locationPath").filter({ hasText: "Archive" }).waitFor();
  await click("На уровень выше");
  await sheet.locator(".locationPath").filter({ hasText: "User" }).waitFor();
  await sheet.getByRole("button", { name: "Готово" }).click();
  await sheet.getByText(/Строка 7/).waitFor();
  await click("Готово");
  await choice("Что проверить", "Резервные копии устройств");
  await page.getByText("Последняя успешная копия").waitFor();
  assert.equal(await page.locator(".bulkRow input").count(), 0);
  await snap("device-copies");
  await choice("Что проверить", "Вложения почты");
  await choice("Почтовый источник", "Outlook 17F4K6T3");
  assert.equal(await page.locator(".bulkRow").count(), 1);
  await click(/Быстрый просмотр Report/);
  await sheet.locator("pre").waitFor();
  await page.keyboard.press("Escape");
  await choice("Что проверить", "Кэш проекта");
  await click("Выбрать папку");
  await sheet.locator(".locationEntry").first().click();
  await sheet.getByRole("button", { name: "Выбрать эту папку" }).click();
  await page.locator(".bulkRow input").first().check();
  await snap("build-data");
  await click(/Удалить 21/);
  assert.doesNotMatch(await sheet.innerText(), /work-products/);
  await click("Отмена");
  await click(/Удалить 21/);
  await click("Удалить навсегда");
  await sheet.waitFor({ state: "detached" });
  await nav("История");
  await click("Сводка по месяцам");
  const project = sheet.locator(".line").filter({ hasText: "Кэш проекта" });
  await project.waitFor();
  assert.match(await project.innerText(), /21 МБ/);
  await click("Готово");
  await nav("Очистка");
  await click("Сканировать");
  await click("Кэш ИИ");
  assert.match(
    await page.locator(".cleanupGroup").first().innerText(),
    /Claude/,
  );
  await page.locator(".cleanupGroup .bulkRow input").first().check();
  await click("Все файлы");
  assert.equal(
    await page.locator(".cleanupGroup .file input:checked").count(),
    1,
  );
  await snap("cleanup-tree");
}
async function storageTools({ page, nav, click, sheet, snap, choice }) {
  await nav("Мои инструменты");
  await click("Открыть Корзина Windows");
  await click("Содержимое корзины");
  await page.locator(".binItem").first().waitFor();
  assert.equal(await page.locator(".binItem").count(), 2);
  await page.locator(".binItem input").first().check();
  await snap("bin-files");
  await click("Удалить навсегда");
  assert.match(await sheet.innerText(), /Downloads/);
  assert.doesNotMatch(await sheet.innerText(), /Documents/);
  await sheet.getByRole("button", { name: "Удалить навсегда" }).click();
  await click("Готово");
  assert.equal(await page.locator(".binItem").count(), 1);
  assert.match(await page.locator(".binItem").innerText(), /Documents/);
  await nav("Мои инструменты");
  await click("Открыть Модели Ollama");
  await click("LM Studio");
  await choice("Сортировка", "По имени");
  await page.locator(".modelRow").first().waitFor();
  assert.equal(await page.locator(".modelRow").count(), 2);
  await click(/Свойства Sample-8B-Q4/);
  await choice("Контекст, токенов", "8 192");
  await snap("model-estimate");
  await click("Готово");
  await page.locator(".modelRow input").first().check();
  await page.locator(".modelRow input").nth(1).check();
  await click("Проверить очередь");
  await snap("model-select");
  await click("Удалить навсегда");
  await click("Отмена");
  await click("Готово");
  assert.equal(await page.locator(".modelRow").count(), 1);
  assert.match(await page.locator(".modelRow").innerText(), /Q8_0/);
}
async function careTools({ page, nav, click, sheet, snap, choice }) {
  await nav("Приватность");
  await click("Сканировать");
  await choice("Профиль браузера", "Google Chrome Profile 1");
  assert.equal(await page.locator(".file").count(), 1);
  await snap("profiles");
  await click(/Что это за данные/);
  assert.match(await sheet.innerText(), /Пароли/);
  await click("Готово");
  await nav("Очистка");
  await click("Сканировать");
  await page.locator(".file").first().waitFor();
  const locked = page.locator(".file").filter({ hasText: "discord" });
  assert.ok(await locked.locator("input").isDisabled());
  await snap("cleanup-rules");
  await nav("Мои инструменты");
  await click("Открыть Среды разработки и ИИ");
  await page.locator(".resourceDetail summary").first().click();
  await snap("resources");
  await nav("Мои инструменты");
  await click("Открыть Модели Ollama");
  const active = page.getByRole("button", { name: "Удалить sample-chat:7b" });
  await active.waitFor();
  assert.ok(await active.isDisabled());
  await click("Свойства sample-code:3b");
  await sheet
    .getByText("Общие слои останутся при удалении одной версии.")
    .waitFor();
  await snap("model-layers");
  await click("Готово");
  await click("Удалить sample-code:3b");
  await snap("model-review");
  await click("Отмена");
  await nav("Мои инструменты");
  await click("Открыть Корзина Windows");
  await click(/Очистить C:/);
  assert.match(await sheet.innerText(), /удалены навсегда/);
  await click("Отмена");
  await nav("Мои инструменты");
  await click("Открыть Обновления WinGet");
  await click("Проверить");
  await page.locator(".versionPair").first().waitFor();
  await snap("packages");
}

async function surfaces({ page, nav, click, field, snap }) {
  await nav("Анализ диска");
  const projects = page.locator(".driveRow").filter({ hasText: "Projects" });
  await projects.waitFor();
  await page.getByRole("checkbox", { name: "Выбрать ветку Projects" }).check();
  await assertStorageRows(page);
  await projects.click({ button: "right" });
  await snap("folder-menu");
  const checkMenu = async () => {
    const bounds = await page.locator(".popupSurface").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [
        r.left,
        r.top,
        innerWidth - r.right,
        innerHeight - r.bottom,
        ...Array.from(
          el.querySelectorAll("button,[role=option]"),
          (item) => item.clientWidth - item.scrollWidth + 8,
        ),
      ];
    });
    assert.ok(
      bounds.every((x) => x >= 7),
      JSON.stringify(bounds),
    );
  };
  await checkMenu();
  const r = await projects.boundingBox();
  const m = await page.locator(".lensMenu").boundingBox();
  assert.ok(m.y + m.height <= r.y || m.y >= r.y + r.height);
  await page.keyboard.press("ArrowDown");
  assert.ok(await page.locator(".lensMenu button:focus").count());
  await page.keyboard.press("Escape");
  assert.ok(await projects.evaluate((el) => el === document.activeElement));
  await click("Выбрать диск или папку");
  await snap("source-picker");
  await click("Отмена");
  await nav("Настройки");
  await field("Тема оформления").click();
  await snap("theme-menu");
  await checkMenu();
  await page.keyboard.press("End");
  assert.equal(await page.locator(".choices .highlight").innerText(), "Тёмная");
  await page.keyboard.press("Escape");
  await page.getByRole("switch", { name: "Анимации" }).uncheck();
  await field("Тема оформления").click();
  await checkMenu();
  assert.equal(
    await page
      .locator(".choices")
      .evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  await page.keyboard.press("Escape");
  await nav("Мои файлы");
  await click("Сканировать");
  const tree = page
    .locator(".branchToggle")
    .filter({ has: page.locator(".folderGlyph") })
    .first();
  await tree.click();
  await tree.locator(".folderGlyph[data-open]").waitFor();
  await snap("folder-tree");
}

async function upkeep({ page, nav, click, snap, sheet }) {
  await nav("Быстродействие");
  await click("Обслуживание");
  const scan = page
    .locator(".upkeepTask")
    .filter({ hasText: "Умная проверка" });
  await scan.getByRole("button", { name: "Пропустить" }).click();
  assert.equal(await scan.count(), 0);
  await click(/Отложенные/);
  await scan.getByRole("button", { name: "Вернуть" }).click();
  await snap("upkeep-week");
  await scan.getByRole("button", { name: "Открыть" }).click();
  await click("Сканировать");
  await page.locator(".complete").waitFor();
  await nav("Быстродействие");
  await click("Обслуживание");
  await page.locator(".upkeepStorage").first().waitFor();
  assert.equal(await scan.count(), 0);
  assert.equal(await page.locator(".upkeepJob").count(), 3);
  await snap("upkeep-space");
  await click("Перестроить индекс");
  assert.match(await sheet.innerText(), /нагрузка на диск/);
  await snap("indexing");
  await sheet.getByRole("button", { name: "Запустить" }).click();
  await sheet.waitFor({ state: "detached" });
  await click("Запустить Оптимизация дисков");
  await sheet.getByRole("button", { name: "Запустить" }).click();
  await page
    .locator(".upkeepJob")
    .filter({ hasText: "ScheduledDefrag" })
    .getByText("Работает")
    .waitFor();
  assert.ok(
    await page
      .locator(".upkeepJob")
      .filter({ hasText: "StartComponentCleanup" })
      .getByRole("button")
      .isDisabled(),
  );
  await page.locator(".upkeepStorage").first().getByRole("button").click();
  await page.locator(".file").first().waitFor();
}
async function launchItems({ page, nav, click, snap, choice, sheet }) {
  await nav("Быстродействие");
  await click("Автозагрузка");
  await page.locator(".loginRow").first().waitFor();
  const checkbox = (name) => page.getByRole("checkbox", { name, exact: true });
  assert.equal(await checkbox("Windows Security").isDisabled(), true);
  await checkbox("Discord").check();
  await checkbox("OneDrive").check();
  await click("Отбор и сортировка");
  await choice("Сортировка", "В обратном порядке");
  await choice("Область запуска", "Мой профиль");
  await choice("Источник", "Run");
  assert.ok(await checkbox("Discord").isChecked());
  await snap("launch-filters");
  await page.locator(".launchFooter .accent").click();
  assert.equal(await sheet.locator(".launchReview").count(), 2);
  assert.match(await sheet.innerText(), /скрыта фильтром/);
  await click("Отмена");
  await click("Сбросить");
  await choice("Состояние", "Сломанные");
  assert.equal(await page.locator(".loginRow").count(), 1);
  assert.match(await page.locator(".loginRow").innerText(), /Steam/);
  await choice("Состояние", "Не проверены");
  assert.ok(await checkbox("Microsoft Edge").isDisabled());
  await click("Сбросить");
  await click("Подробнее Discord");
  assert.match(await sheet.innerText(), /Discord Inc/);
  await snap("launch-info");
  await click("Готово");
  await page.locator(".launchFooter .accent").click();
  await sheet.locator(".accent").click();
  await sheet.locator(".launchReview").first().getByText("Выполнено").waitFor();
  await click("Готово");
  assert.equal(
    await page.locator(".launchState").filter({ hasText: "Отключено" }).count(),
    3,
  );
  await click("Фоновые элементы");
  await click("Подробнее Steam Client Service");
  assert.match(await sheet.innerText(), /Remote Procedure Call/);
  await snap("service-detail");
  await click("Готово");
  await click("Охват проверки");
  await snap("service-coverage");
  await click("Готово");
  await choice("Тип запуска", "Мои задания");
  await checkbox("Выбрать доступные записи").check();
  await page.locator(".launchFooter .accent").click();
  await sheet.locator(".accent").click();
  await sheet.getByText("Задание изменилось").waitFor();
  assert.equal(
    await sheet
      .locator(".launchReview")
      .filter({ hasText: "Выполнено" })
      .count(),
    1,
  );
  await snap("service-result");
  await click("Готово");
  await page
    .locator(".bgItem")
    .filter({ hasText: "Studio Updates" })
    .getByRole("button", { name: "Включить", exact: true })
    .click();
  await sheet.locator(".accent").click();
  await sheet.getByText("Выполнено").waitFor();
  await click("Готово");
  assert.equal(
    await page
      .locator(".bgItem")
      .filter({ hasText: "Готово к запуску" })
      .count(),
    2,
  );
}
async function externalDrive({ page, nav, click, snap, sheet, choice }) {
  await page.goto(url + "/?veto");
  await nav("Быстродействие");
  await click("Состояние ПК");
  const device = page.locator(".driveCapacity").filter({ hasText: "USB SSD" });
  await device.click();
  await snap("external-drive");
  await click("Извлечь");
  await click("Безопасно извлечь");
  await sheet.getByText(/Устройство занято/).waitFor();
  await snap("eject-busy");
  await click("Отмена");
  await click(/Проверить временные файлы/);
  await sheet.locator("input").check();
  await click(/Удалить 1/);
  await snap("external-temp");
  await click("Отмена");
  await click("Назад");
  await click("Отмена");
  await device.click();
  await sheet.getByRole("button", { name: "Анализ диска" }).click();
  await page
    .locator(".driveRow")
    .filter({ hasText: "Document backup.zip" })
    .waitFor();
  await nav("Настройки");
  await page
    .getByRole("switch", { name: "Монитор в трее", exact: true })
    .check();
  await click("Показать виджет");
  await page.locator(".trayWidget .driveCapacity").click();
  await page.locator(".widgetUsage").filter({ hasText: "Профили" }).waitFor();
  await snap("widget-drive");
  await choice("Том в виджете", "D: Media");
  await page
    .locator(".volumeInfo .widgetLine")
    .filter({ hasText: "Корзина Windows" })
    .click();
  await page.getByRole("checkbox", { name: /Выбрать диск D:/ }).waitFor();
  assert.equal(
    await page.getByRole("checkbox", { name: /Выбрать диск C:/ }).count(),
    0,
  );
  await snap("widget-drive-bin");
}
async function devices({ nav, page, click, snap, choice, sheet }) {
  await nav("Настройки");
  const toggle = (name) => page.getByRole("switch", { name, exact: true });
  await toggle("Монитор в трее").check();
  await toggle("История датчиков").check();
  await toggle("Напоминать о проверке").check();
  await choice("Период напоминания", "Каждые 2 недели");
  await page
    .locator(".monitorSettings")
    .getByRole("button", { name: "Настроить", exact: true })
    .click();
  await choice("Заполнение корзины", "Только в приложении");
  await choice("Порог корзины", "10 ГБ");
  await choice("Низкий заряд аксессуаров", "Только в приложении");
  await snap("notification-kinds");
  assert.ok(
    await sheet
      .locator(".monitorChannel .choice")
      .evaluateAll((els) =>
        els.every(
          (e) =>
            e.scrollWidth <= e.clientWidth + 1 &&
            getComputedStyle(e).whiteSpace === "nowrap",
        ),
      ),
  );
  await click("Готово");
  await nav("Быстродействие");
  await click("Состояние ПК");
  await click("Прочитать датчики");
  await page.locator(".sensorRow").filter({ hasText: "Notebook" }).click();
  assert.match(await sheet.innerText(), /244/);
  await snap("battery-cycles");
  const valuesRight = await sheet
    .locator(".sensorDatum b")
    .evaluateAll((els) =>
      els.map((e) => Math.round(e.getBoundingClientRect().right)),
    );
  assert.equal(new Set(valuesRight).size, 1);
  const clipped = await sheet
    .locator(".sheetContent")
    .evaluate((el) => el.scrollHeight - el.clientHeight);
  assert.ok(clipped <= 1, "battery history behind footer " + clipped);
  await click("Готово");
  await page.locator(".sensorRow").filter({ hasText: "Base" }).click();
  assert.match(await sheet.innerText(), /Циклы зарядки\s+0/);
  assert.match(await sheet.innerText(), /Нет данных/);
  await click("Готово");
  await page.locator(".sensorRow").filter({ hasText: "CPU Package" }).click();
  await choice("Порог предупреждения", "89 °C");
  await snap("sensor-threshold");
  await click("Готово");
  await page.locator(".sensorRow").filter({ hasText: "NVMe" }).click();
  await sheet.locator(".sensorHistory").waitFor();
  await choice("Порог предупреждения", "67 °C");
  const chart = sheet.getByRole("slider", { name: "Изменение показаний" });
  await chart.focus();
  await page.keyboard.press("Home");
  assert.match(await chart.getAttribute("aria-valuetext"), /33 °C/);
  await page.keyboard.press("ArrowRight");
  assert.match(await chart.getAttribute("aria-valuetext"), /41 °C/);
  await snap("disk-temperature");
  await page.keyboard.press("End");
  assert.match(await chart.getAttribute("aria-valuetext"), /38 °C/);
  const thresholds = await page.evaluate(
    () => JSON.parse(localStorage.getItem("monitoring-v1")).thresholds,
  );
  assert.equal(thresholds["b".repeat(64)], 67);
  assert.ok(Object.values(thresholds).includes(89));
  await click("Готово");
  await click("Показать устройства");
  await page.locator(".peripheral").last().scrollIntoViewIfNeeded();
  await snap("peripherals");
  assert.match(await page.locator(".peripheral").first().innerText(), /0%/);
  assert.match(
    await page.locator(".peripheral").last().innerText(),
    /Нет данных/,
  );
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("demo-monitor", {
        detail: {
          drive: "Studio Mouse",
          value: 12,
          kind: "accessory",
          target: "f".repeat(64),
          id: "a".repeat(64),
          timestamp: Date.now(),
        },
      }),
    ),
  );
  await nav("Помощник");
  await click("Отложить");
  await click("На неделю");
  await page.locator(".noticeLine").waitFor({ state: "detached" });
  await page.reload();
  await nav("Настройки");
  const values = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("monitoring-v1")),
  );
  assert.equal(values.reminderDays, 14);
  assert.equal(values.binGb, 10);
  assert.ok(values.snoozed["a".repeat(64)] > Date.now());
  assert.equal(values.thresholds["a".repeat(64)], 89);
  await page
    .locator(".monitorSettings")
    .getByRole("button", { name: "Настроить", exact: true })
    .click();
  await sheet.getByText(/Studio Mouse/).scrollIntoViewIfNeeded();
  await snap("snoozed");
  await sheet.getByRole("button", { name: "Вернуть", exact: true }).click();
  await sheet.getByText(/Studio Mouse/).waitFor({ state: "detached" });
  await click("Готово");
  await click("Очистить историю датчиков");
  await click("Очистить и выключить");
  await page.locator("dialog[open]").waitFor({ state: "detached" });
  assert.equal(await toggle("История датчиков").isChecked(), false);
}
async function readings({ nav, page, click, snap, sheet }) {
  await nav("Быстродействие");
  await click("Состояние ПК");
  await page.locator(".driveCapacity").first().waitFor();
  await page.locator(".loadSeries.cpu").click();
  await sheet.locator(".consumer").first().waitFor();
  assert.match(await sheet.innerText(), /Ядро Windows/);
  await snap("cpu-detail");
  await click("Готово");
  await page.locator(".loadSeries.ram").click();
  await sheet.locator(".processGroup summary").first().click();
  await snap("memory-detail");
  await sheet.locator(".processGroup .consumer").last().click();
  await page
    .locator(".taskRow")
    .filter({ hasText: "8854" })
    .waitFor({ state: "detached" });
  await page.getByText("Этот процесс уже завершён").waitFor();
  assert.equal(await page.locator(".taskRow").count(), 0);
  await click("Все процессы");
  await page.locator(".taskRow").first().waitFor();
  await click("Состояние ПК");
  await page.locator(".metricLink").first().click();
  await sheet.locator(".manualSpeed").waitFor();
  assert.ok(await sheet.locator(".manualSpeed .accent").isDisabled());
  await snap("speed-consent");
  await sheet.locator("input").check();
  await click("Начать измерение");
  await sheet.locator(".transferResult").waitFor();
  assert.match(await sheet.innerText(), /24 мс/);
  await sheet.locator(".transferResult").scrollIntoViewIfNeeded();
  await snap("speed-result");
  await click("Готово");
  await page.locator(".metricLink").last().click();
  await sheet.locator(".consumer").first().waitFor();
  await snap("energy-load");
  await click("Готово");
  await page.locator(".loadSeries.cpu").click();
  await sheet.locator(".consumer").filter({ hasText: "Figma.exe" }).click();
  await page.locator(".taskRow").filter({ hasText: "Figma.exe" }).waitFor();
  assert.equal(await page.locator(".taskRow").count(), 1);
}
async function health({ nav, page, click, snap, choice }) {
  await nav("Быстродействие");
  await click("Состояние ПК");
  await page.locator(".loadSeries").last().waitFor();
  await page.locator(".driveCapacity").first().waitFor();
  await snap("health");
  await click("Прочитать датчики");
  await page.getByText("CPU Package").scrollIntoViewIfNeeded();
  await snap("sensors");
  assert.match(await page.locator("body").innerText(), /Износ 4%/);
  await click("Фоновые элементы");
  await page.locator(".bgItem").first().waitFor();
  await snap("background");
  await choice("Тип запуска", "Задания");
  assert.equal(await page.locator(".bgItem").count(), 4);
  await page.getByPlaceholder("Имя или путь").fill("OneDrive");
  assert.equal(await page.locator(".bgItem").count(), 1);
  await click("Состояние ПК");
  await page.locator(".driveCapacity").filter({ hasText: "Media" }).click();
  await page.locator(".driveRow").filter({ hasText: "Photos" }).waitFor();
  await nav("Помощник");
  await snap("suggestions");
  await nav("История");
  await choice("Период", "За 7 дней");
  await snap("history-filtered");
}

async function tray({ page, nav, click, choice, snap }) {
  await nav("Настройки");
  const toggle = (name) => page.getByRole("switch", { name, exact: true });
  const enable = async (name) => {
    await toggle(name).check();
    await page.waitForFunction(
      () =>
        ![
          ...document.querySelectorAll(".monitorSettings input[role=switch]"),
        ].some((s) => s.disabled),
    );
  };
  assert.ok(!(await toggle("Монитор в трее").isChecked()));
  await enable("Монитор в трее");
  await enable("Оставлять в трее при закрытии");
  await toggle("Запускать монитор при входе").click();
  await click("Отмена");
  assert.ok(!(await toggle("Запускать монитор при входе").isChecked()));
  await toggle("Запускать монитор при входе").click();
  await page
    .locator("dialog[open]")
    .getByRole("button", { name: "Включить", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector('[aria-label="Запускать монитор при входе"]')
        ?.checked,
  );
  await toggle("Запускать монитор при входе").click();
  await page.waitForFunction(
    () =>
      !document.querySelector('[aria-label="Запускать монитор при входе"]')
        .checked,
  );
  await enable("Уведомления Windows");
  await choice("Порог памяти", "85%");
  await choice("Порог диска", "20 ГБ");
  await enable("Замечать удалённые программы");
  await toggle("Монитор в трее").scrollIntoViewIfNeeded();
  await snap("monitor-settings");
  await click("Показать виджет");
  await page.locator(".trayWidget .driveCapacity").waitFor();
  await snap("tray");
  await page.locator(".trayWidget .accent").click();
  await page.getByText("Посмотреть файлы").waitFor();
  await snap("tray-result");
  await page
    .locator(".trayWidget .widgetLine")
    .filter({ hasText: "Диспетчер задач" })
    .click();
  await page.getByPlaceholder("Имя или PID").waitFor();
  await page.reload();
  await nav("Настройки");
  assert.ok(await toggle("Монитор в трее").isChecked());
  assert.equal(
    await page.getByRole("combobox", { name: "Порог памяти" }).innerText(),
    "85%",
  );
  await toggle("Монитор в трее").uncheck();
  await toggle("Оставлять в трее при закрытии").waitFor({ state: "detached" });
  assert.ok(
    !JSON.parse(
      await page.evaluate(() => localStorage.getItem("monitoring-v1")),
    ).minimize,
  );
}

async function growth({ page, nav, click, snap, sheet }) {
  await nav("Анализ диска");
  await click("Изменения на диске");
  await snap("growth-consent");
  await click("Включить и сохранить снимок");
  await sheet.getByText(/Первый снимок готов/).waitFor();
  await click("Готово");
  await click("Проверить снова");
  await click("Изменения на диске");
  await sheet.locator(".growthDelta").first().waitFor();
  await snap("growth");
  await click("Заняли меньше");
  assert.ok(
    (await sheet.locator(".growthDelta").first().innerText()).startsWith("−"),
  );
  await click("Все изменения");
  await sheet.locator(".drivePick").filter({ hasText: "Projects" }).click();
  await page.locator(".lensHeading").filter({ hasText: "Projects" }).waitFor();
  await nav("Настройки");
  await click("Очистить снимки дисков");
  await snap("growth-clear");
  await click("Очистить и выключить");
  await page.locator("dialog[open]").waitFor({ state: "detached" });
  assert.ok(
    !(await page.getByRole("switch", { name: "История дисков" }).isChecked()),
  );
}

async function preferences({ page, nav, click, snap, sheet, choice }) {
  await sheet.getByText("WinGet", { exact: true }).waitFor();
  await snap("availability");
  await click("Готово");
  await nav("Мои файлы");
  await page.keyboard.press("Control+,");
  const q = page.getByPlaceholder("Поиск по настройкам");
  await q.waitFor();
  assert.ok(await q.evaluate((el) => document.activeElement === el));
  await snap("settings-groups");
  await q.fill("исключения");
  await page.getByRole("button", { name: "Исключить путь" }).waitFor();
  await snap("settings-find-exclusion");
  await q.fill("трей");
  await page
    .getByRole("switch", { name: "Монитор в трее", exact: true })
    .waitFor();
  await snap("settings-find-tray");
  assert.equal(
    await page.locator(".settingsGroup:visible .line:visible").count(),
    1,
  );
  await page.keyboard.press("Escape");
  await page.locator(".welcome").waitFor();
  await nav("Настройки");
  await choice("Раздел настроек", "Подключения и Проводник");
  const menu = page.getByRole("switch", { name: "Команда в Проводнике" });
  await menu.click();
  await snap("explorer-command");
  await click("Отмена");
  assert.equal(await menu.isChecked(), false);
  await menu.click();
  await sheet.locator(".accent").click();
  await page.waitForFunction(
    () =>
      document.querySelector('[aria-label="Команда в Проводнике"]')?.checked,
  );
  await menu.click();
  await choice("Раздел настроек", "Помощь");
  await click(/Системная очистка/);
  await page
    .getByRole("button", { name: "Сканировать", exact: true })
    .waitFor();
  assert.equal(await sheet.count(), 0);
  await nav("Настройки");
  await choice("Раздел настроек", "Данные приложения");
  await click("Проверить данные");
  assert.equal(await sheet.locator(".danger").isDisabled(), true);
  await click("Полный сброс");
  await snap("profile-reset");
  await click("Отмена");
  await page.goto(url + "/?review=exe");
  await sheet.getByText(/Unfamiliar.exe/).waitFor();
  await snap("explorer-file");
  assert.equal(await sheet.locator(".danger").count(), 0);
  await page.goto(url + "/?review=folder");
  await click("Открыть обзор папки");
  await page.locator(".driveRow").filter({ hasText: "Game library" }).click();
  await page.locator(".driveRow").filter({ hasText: "Notes.log" }).waitFor();
}
async function advisor({ page, nav, click, snap, sheet }) {
  await nav("Помощник");
  const broken = page
    .locator(".adviceRow")
    .filter({ hasText: "Автозагрузка без программы" });
  await broken.waitFor();
  await snap("advisor-idle");
  await broken.getByRole("button", { name: "Проверить" }).click();
  await page.locator(".loginRow").filter({ hasText: "Steam" }).waitFor();
  assert.equal(await page.locator(".loginRow").count(), 1);
  await click("К помощнику");
  await broken.locator(".plain").click();
  assert.equal(await sheet.getByText("Пояснить с Ollama").count(), 0);
  await click("На неделю");
  await click("Скрытые советы");
  await page.getByText("Автозагрузка без программы", { exact: true }).waitFor();
  await click("Вернуть");
  await click("Рекомендации");
  await broken.waitFor();
  await nav("Настройки");
  await page
    .getByRole("switch", { name: "Локальные пояснения Ollama" })
    .click();
  await sheet.locator(".accent").click();
  await nav("Помощник");
  await broken.locator(".plain").click();
  await click("Пояснить с Ollama");
  await click("Получить пояснение");
  await sheet.locator(".modelAnswer").waitFor();
  await snap("advisor-explain");
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    for (const [id, kind, drive] of [
      ["a", "accessory", "Mouse"],
      ["b", "temperature", "CPU Package"],
    ])
      window.dispatchEvent(
        new CustomEvent("demo-monitor", {
          detail: {
            drive,
            value: 19,
            kind,
            target: id.repeat(64),
            id: id.repeat(64),
            timestamp: Date.now(),
          },
        }),
      );
  });
  await page.getByRole("button", { name: /^Сообщения/ }).click();
  await page
    .locator(".noticeLine")
    .last()
    .getByRole("button", { name: "Прочитать" })
    .click();
  await snap("messages");
  await page.reload();
  await nav("Помощник");
  await page.getByRole("button", { name: /^Сообщения/ }).click();
  assert.equal(await page.locator(".noticeLine").count(), 2);
  assert.equal(await page.locator(".noticeRead").count(), 1);
  await page
    .locator(".noticeLine")
    .first()
    .getByRole("button", { name: "Скрыть предупреждение" })
    .click();
  assert.equal(await page.locator(".noticeLine").count(), 1);
  await nav("Умная проверка");
  await click("Сканировать");
  await page.locator(".complete .module").last().waitFor();
  await nav("Помощник");
  await page
    .locator(".adviceRow")
    .filter({ hasText: "Временные файлы" })
    .waitFor();
  await snap("advisor-scan");
  await nav("История");
  await click("Сводка по месяцам");
  await sheet.getByText("Время выполнения").scrollIntoViewIfNeeded();
  await snap("monthly");
  await sheet
    .getByRole("button", { name: /Открыть отчёт Умная проверка/ })
    .click();
  await sheet.getByRole("button", { name: "Экспорт отчёта" }).waitFor();
  await click("Готово");
}
async function smartTray({ page, nav, click, snap }) {
  await nav("Настройки");
  await page
    .getByRole("switch", { name: "Монитор в трее", exact: true })
    .check();
  await click("Показать виджет");
  await page
    .locator(".widgetModes")
    .getByRole("button", { name: "Умная проверка" })
    .click();
  await snap("widget-smart");
  await page.locator(".widgetBottom .accent").click();
  await page.locator(".orb.stop").waitFor();
  await page.locator(".complete .module").last().waitFor();
  assert.equal(await page.locator(".complete .module").count(), 5);
}
async function widget({ page, snap, width }) {
  await page.setViewportSize({ width: 386, height: 530 });
  await page.goto(url + "/?tray");
  await page.locator(".trayWidget .driveCapacity").waitFor();
  await snap("tray-widget");
  await page.locator(".loadSeries.ram").click();
  await page.locator(".widgetDetail .processGroup summary").first().click();
  await page.locator(".widgetDetail .consumer").first().waitFor();
  assert.ok(
    !(
      await page.locator(".widgetDetail .consumer").first().innerText()
    ).includes("Code.exe"),
  );
  await snap("tray-memory-detail");
  await page.keyboard.press("Escape");
  await page.locator(".loadSeries.cpu").click();
  await page.locator(".widgetDetail .consumer").first().waitFor();
  await snap("tray-cpu-detail");
  await page.keyboard.press("Escape");
  await page.locator(".trayWidget .accent").click();
  await page.getByText("Review files").waitFor();
  await snap("tray-widget-result");
  await page.setViewportSize({ width, height: 760 });
  await page.locator(".widgetTop button[aria-label=Settings]").click();
  await page.getByRole("switch", { name: "Tray monitor" }).waitFor();
}

async function international({ page, nav, click, snap, choice }) {
  await nav("Performance");
  await click("PC health");
  await click("Read sensors");
  await page.getByText("CPU Package").waitFor();
  await snap("pc-health-en");
  await click("Background items");
  await choice("Launch type", "Services");
  await snap("services-en");
  await nav("Disk Analysis");
  await click("Disk changes");
  await click("Enable and save snapshot");
  await page.getByText(/first snapshot is ready/i).waitFor();
  await click("Done");
  await nav("Settings");
  await page.getByRole("switch", { name: "Tray monitor" }).check();
  await page.getByRole("switch", { name: "Windows notifications" }).check();
  await snap("monitor-en");
  const untranslated = await page.locator("body").innerText();
  assert.ok(!/[а-яё]/i.test(untranslated), untranslated);
}

async function displays({ page, nav, click, snap, sheet }) {
  await nav("Мои инструменты");
  await click("Открыть Протирка экрана");
  await sheet.getByText("2", { exact: true }).waitFor();
  await snap("screen-confirm");
  await click("Затемнить экраны");
  const cover = page.locator("dialog.screenCover");
  await cover.waitFor();
  assert.ok(
    await cover.evaluate(
      (el) => el.clientWidth === innerWidth && el.clientHeight === innerHeight,
    ),
  );
  assert.ok(
    await cover.evaluate((el) => {
      const css = getComputedStyle(el);
      return (
        css.backgroundColor === "rgb(0, 0, 0)" &&
        css.backgroundImage === "none" &&
        css.animationName === "none" &&
        css.borderRadius === "0px"
      );
    }),
    "The wiping surface must stay black in either theme",
  );
  await snap("screen-dark");
  await page.keyboard.press("Escape");
  await cover.waitFor({ state: "detached" });
  await click("Открыть Протирка экрана");
  await click("Затемнить экраны");
  await click("Завершить");
  await cover.waitFor({ state: "detached" });
  await page.clock.install();
  await click("Открыть Протирка экрана");
  await click("Затемнить экраны");
  await cover.waitFor();
  await page.clock.fastForward(121000);
  await cover.waitFor({ state: "detached" });
}
async function pendingProviders({ page, nav, click, snap }) {
  await page.goto(url + "/?delayed");
  const release = async () => {
    await page.waitForFunction(
      () => !!document.documentElement.dataset.waitingFixture,
    );
    await page.evaluate(() => window.dispatchEvent(new Event("fixture-ready")));
  };
  await nav("Быстродействие");
  const pending = async () => {
    await page
      .getByText("Получаем сведения…", { exact: true })
      .first()
      .waitFor();
    assert.doesNotMatch(
      await page.locator("section").first().innerText(),
      /Нет записей|Нет совпадений/,
    );
    await release();
    await page
      .getByText("Получаем сведения…", { exact: true })
      .first()
      .waitFor({ state: "detached" });
  };
  await click("Автозагрузка");
  await pending();
  await click("Фоновые элементы");
  await pending();
  await nav("Приватность");
  await click("Управление приватностью");
  await pending();
  await nav("Приложения");
  await click("Игры и библиотеки");
  await page.getByText("Проверяем библиотеки и пакеты Windows…").waitFor();
  await snap("waiting-games");
  await release();
  await page.locator(".drivePick").first().waitFor();
}
async function contextualHelp({ page, click, nav, sheet, choice, snap }) {
  await nav("Мои файлы");
  await click("Найти потеряшки");
  await click("Начать поиск");
  await page.getByPlaceholder("Программа или путь").fill("Private test name");
  await page.keyboard.press("F1");
  await sheet.getByText(/Почему папка пропущена/).waitFor();
  await snap("lost-help");
  await click("Обратная связь");
  const box = sheet.getByRole("combobox", { name: "Тема обращения" });
  await box.waitFor();
  assert.match(await box.innerText(), /потеряшках/);
  const text = await sheet.locator(".feedbackDetails").innerText();
  assert.deepEqual(await sheet.locator(".feedbackDetails dt").allInnerTexts(), [
    "Версия",
    "Язык",
    "Раздел",
    "Размер окна",
  ]);
  assert.ok(
    !text.includes("Private") &&
      !text.includes("Users") &&
      !text.includes("AppData"),
  );
  await choice("Тема обращения", "Уязвимость");
  await sheet.getByText("Закрытая форма GitHub").waitFor();
  await snap("private-feedback");
  await click("Закрытая форма GitHub");
  await sheet.getByText(/ссылка на GitHub отключена/).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(
    await page.getByPlaceholder("Программа или путь").inputValue(),
    "Private test name",
  );
  await nav("Облако");
  await click("Справка");
  await sheet.getByText(/Оригинал остаётся в OneDrive/).waitFor();
  await snap("cloud-help");
}
async function helpEnglish({ page, nav, click, snap, sheet }) {
  await nav("My Files");
  await page.keyboard.press("F1");
  await sheet.getByText(/Recycle Bin/).waitFor();
  await click("Feedback");
  await sheet.locator(".feedbackDetails").waitFor();
  await snap("feedback-en");
  assert.ok(!/[а-яё]/i.test(await sheet.innerText()));
}
async function monitorRecovery({ page, nav, click, button, snap }) {
  await page.goto(url + "/?power=absent");
  await nav("Быстродействие");
  await click("Состояние ПК");
  await page.getByText("Windows не обнаружила батарею").waitFor();
  assert.equal(await button("Повторить замер").count(), 0);
  await page.evaluate(() =>
    history.replaceState(null, "", "/?power=unavailable"),
  );
  await page.getByText(/Служба сведений о питании/).waitFor();
  await page.evaluate(() => history.replaceState(null, "", "/?monitorError"));
  await click("Повторить замер");
  await page
    .getByText(/Последний успешный замер/)
    .first()
    .waitFor();
  await snap("monitor-recovery");
  await click("Что делать");
  await page.getByText(/При сбое проверьте доступность/).waitFor();
  await page.keyboard.press("Escape");
  await page.evaluate(() => history.replaceState(null, "", "/"));
  await click("Повторить замер");
  await page.locator(".monitorIssue").first().waitFor({ state: "detached" });
  await page.locator(".metricLink").filter({ hasText: "81%" }).waitFor();
}
async function shortcuts({ page, nav, click, snap, button }) {
  await nav("Мои инструменты");
  const search = page.getByPlaceholder("Поиск инструментов");
  await search.fill("давние");
  await click("К проверке Давние файлы");
  await page.locator(".welcome").getByText("Давние").waitFor();
  await click("Сканировать");
  await page.locator(".personalTabs .on").getByText("Давние").waitFor();
  await page.locator("time.scanTime").waitFor();
  await snap("tool-files");
  await click("К инструментам");
  assert.equal(await search.inputValue(), "давние");
  assert.ok(
    await button("Открыть Давние файлы").evaluate(
      (el) => el === document.activeElement,
    ),
  );
  await search.fill("Фоновые");
  await click("Открыть Фоновые элементы");
  await page.locator(".tabs .on").getByText("Фоновые элементы").waitFor();
  await click("К инструментам");
  assert.equal(await search.inputValue(), "Фоновые");
  await search.fill("");
  const end = page.locator("[data-tool=updatesConfig]");
  await end.scrollIntoViewIfNeeded();
  const top = await end.evaluate((el) => el.closest(".scroll").scrollTop);
  await end.click();
  await page.locator(".settingsGroup:visible").first().waitFor();
  await page.keyboard.press("Escape");
  await end.waitFor();
  await page.waitForTimeout(300);
  assert.ok(await end.evaluate((el) => el === document.activeElement));
  assert.ok(
    Math.abs(
      (await end.evaluate((el) => el.closest(".scroll").scrollTop)) - top,
    ) < 5,
  );
  await search.fill("Windows");
  await button("Открыть Центр обновления Windows").waitFor();
  await snap("tool-search");
  assert.ok(
    await page.locator(".utilityHeading .search").evaluate((el) => {
      const host = el.getBoundingClientRect(),
        clear = el.querySelector("button").getBoundingClientRect(),
        icon = el.querySelector(":scope>svg").getBoundingClientRect();
      return Math.abs(icon.left - host.left - (host.right - clear.right)) <= 2;
    }),
  );
}
async function keyboard({ page, nav, click, sheet, button, snap }) {
  await nav("Мои файлы");
  await click("Сканировать");
  await click("Дубликаты");
  const tree = page.getByRole("tree");
  const branch = tree.locator(".treeGroup").first();
  const heading = branch.locator(".branchToggle").first();
  await heading.focus();
  const press = (key) => page.keyboard.press(key);
  await press("ArrowLeft");
  assert.equal(await branch.getAttribute("aria-expanded"), "false");
  await press("ArrowRight");
  assert.equal(await branch.getAttribute("aria-expanded"), "true");
  await press("ArrowRight");
  assert.ok(
    await branch
      .locator(".treeLeaf")
      .first()
      .evaluate((el) => el.contains(document.activeElement)),
  );
  await press("ArrowLeft");
  assert.ok(await heading.evaluate((el) => document.activeElement === el));
  await press("End");
  assert.ok(
    await tree
      .locator(".treeLeaf,.treeBranch")
      .last()
      .evaluate((el) => el.contains(document.activeElement)),
  );
  await press("Home");
  await press("ArrowDown");
  await press("ArrowDown");
  await press("Control+Space");
  assert.equal(await tree.locator(".treeLeaf input:checked").count(), 1);
  await snap("keyboard-selection");
  const remove = button("Удалить");
  for (
    let i = 0;
    i < 60 && !(await remove.evaluate((el) => document.activeElement === el));
    i++
  )
    await press("Tab");
  assert.ok(await remove.evaluate((el) => document.activeElement === el));
  await press("Enter");
  await sheet.getByText("Удалить выбранные файлы?").waitFor();
  await press("Escape");
  await sheet.waitFor({ state: "detached" });
  assert.equal(await tree.locator(".treeLeaf input:checked").count(), 1);
  assert.ok(await remove.evaluate((el) => document.activeElement === el));
}

async function silentRemoval({ page, nav, click, sheet, snap, button }) {
  await page.goto(url + "/?personalTrace");
  await nav("Приложения");
  await click("Удалить Figma");
  await sheet.locator(".trace").nth(2).locator(".details").click();
  const personal = sheet.locator(".personalTraces input");
  const save = sheet.getByRole("checkbox", { name: /Dashboard\.fig/ });
  assert.equal(await save.isChecked(), false);
  const pick = sheet.getByRole("checkbox", { name: /^Служебные данные/ });
  await pick.uncheck();
  assert.match(await sheet.innerText(), /Выбрано 0 из 14/);
  await pick.check();
  assert.equal(await save.isChecked(), false);
  assert.match(await sheet.innerText(), /Выбрано 13 из 14/);
  assert.match(await sheet.locator(".traceTabs .on").innerText(), /Все\s+14/);
  assert.ok(
    await sheet
      .getByRole("checkbox", { name: "Preferences", exact: true })
      .isChecked(),
  );
  await personal.check();
  assert.ok(await save.isChecked());
  assert.match(await sheet.innerText(), /Выбрано 14 из 14/);
  await personal.uncheck();
  await snap("protected-saves");
  await click("Удалить программу");
  await sheet.getByText("Программа удалена", { exact: true }).waitFor();
  await sheet.getByText("Оставлено по выбору", { exact: true }).waitFor();
  await click("Готово");
  for (const key of ["interactiveOnly", "cancelUninstall", "delayedRemoval"]) {
    await page.goto(url + "/?" + key);
    await nav("Приложения");
    await click("Удалить Figma");
    await sheet.locator(".trace").first().waitFor();
    assert.equal(await button("Продолжить").count(), 0);
    if (key === "interactiveOnly") {
      await sheet.getByText(/не поддерживает удаление без окон/).waitFor();
      assert.equal(await button("Удалить программу").count(), 0);
      await snap("unsupported-removal");
    } else {
      assert.equal(await sheet.locator(".trace input:checked").count(), 8);
      await click("Удалить программу");
      if (key === "delayedRemoval") {
        await sheet.getByText(/Проверяем, завершилось ли/).waitFor();
        await snap("waiting-removal");
        await sheet.getByText("Программа удалена", { exact: true }).waitFor();
        assert.match(
          await sheet.innerText(),
          /Дополнительно удалено объектов 9/,
        );
        await snap("complete-removal");
      } else {
        await sheet
          .getByRole("alert")
          .getByText(/отменено/)
          .or(sheet.locator("[role=alert]"))
          .first()
          .waitFor();
        assert.match(await sheet.innerText(), /отменено/);
      }
    }
    await click("Готово");
    if (key === "delayedRemoval")
      await button("Удалить Figma").waitFor({ state: "detached" });
    else await button("Удалить Figma").waitFor();
  }
}
async function internalTools({ page, nav, click, snap, sheet, button }) {
  await nav("Мои инструменты");
  await click("Открыть Микрофон");
  await page.locator(".permissionRow").filter({ hasText: "Chat" }).waitFor();
  await click("К инструментам");
  await click("Открыть Геолокация");
  await page.locator(".empty").filter({ hasText: "Нет данных" }).waitFor();
  await click("К инструментам");
  await click("Открыть Камера");
  await page
    .locator(".permissionRow")
    .filter({ hasText: "Photo Studio" })
    .waitFor();
  await click("К инструментам");
  await click("Открыть Память устройства");
  await sheet.locator(".drivePick").first().waitFor();
  await snap("device-storage");
  await click("Миниатюры Windows");
  await page.getByText("thumbcache_256.db", { exact: true }).waitFor();
  await click("К инструментам");
  await click("Открыть Центр обновления Windows");
  await button("Установить Windows 11").waitFor();
  await snap("system-updates");
  assert.equal(await button("Установить Windows Feature Pack").count(), 0);
  await click("Установить Windows 11");
  const approve = sheet.getByRole("button", { name: "Установить" });
  assert.ok(await approve.isDisabled());
  await sheet.getByRole("checkbox").check();
  await snap("system-terms");
  await approve.click();
  await sheet.getByText(/Для завершения перезагрузите/).waitFor();
  await click("Готово");
  await button("Установить Windows 11").waitFor({ state: "detached" });
  await click("К инструментам");
  await click("Открыть Microsoft Store");
  await click("Установить Photos");
  await snap("store-updates");
  await click("Отмена");
  await click("Установить Photos");
  await sheet.getByRole("button", { name: "Установить", exact: true }).click();
  await sheet.getByText("Обновление установлено", { exact: true }).waitFor();
  await click("Готово");
  await page.getByText("Доступных обновлений нет", { exact: true }).waitFor();
  assert.equal(page.context().pages().length, 1);
}
const scenarios = [
  internalTools,
  silentRemoval,
  displays,
  pendingProviders,
  contextualHelp,
  helpEnglish,
  monitorRecovery,
  shortcuts,
  keyboard,
  preferences,
  advisor,
  smartTray,
  externalDrive,
  devices,
  readings,
  mailbox,
  mailEnglish,
  onlineDrive,
  remotePages,
  accountOverlap,
  residentCloud,
  cloudSources,
  upkeep,
  launchItems,
  widget,
  international,
  health,
  tray,
  growth,
  surfaces,
  upgrades,
  missingNotice,
  vendor,
  appReturn,
  catalog,
  operation,
  traceSelection,
  scope,
  continuation,
  continueViews,
  draft,
  care,
  permissions,
  assets,
  storageTools,
  careTools,
  safety,
  drives,
  cloudFromMap,
  pinPriority,
  diskLevel,
  diskRefresh,
  diskSearchRows,
  diskProgress,
  diskFailure,
  fileFacts,
  frames,
  media,
  onedrive,
];
try {
  for (const s of scenarios) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(s.name))
      continue;
    const lang =
      s === helpEnglish ||
      s === widget ||
      s === international ||
      s === mailEnglish
        ? "en"
        : "ru";
    await Promise.all([
      run(960, 880, "light", s, lang),
      run(1200, 900, "dark", s, lang),
    ]);
  }
} finally {
  await browser.close();
  await vite.close();
}
if (errors.length) {
  console.error(errors);
  process.exitCode = 1;
}
