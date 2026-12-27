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
    await page.goto(url);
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
  await click(/Все выбранные \(2\)/);
  await click("Удалить");
  assert.match(await sheet.innerText(), /Исландия/);
  await click("Отмена");
  await nav("Мои файлы");
  await page.getByRole("checkbox", { name: /ветку · Видео/ }).check();
  await click("Установщики");
  assert.ok(await button("Удалить").isDisabled());
  await snap("hidden");
  await click("Область проверки");
  await snap("coverage");
  await click("Готово");
  await click("Все файлы");
  await click(/Добавить в исключения · .*Videos$/);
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
  await click(/Снять защиту · .*Videos$/);
  await click("Снять защиту");
  await page.locator("dialog.sheet[open]").waitFor({ state: "detached" });
  await nav("Приложения");
  await click("Удалить Figma");
  await page.locator(".trace").first().waitFor();
  assert.equal(await page.locator(".trace input:checked").count(), 0);
  await page.locator(".trace input").first().check();
  assert.equal(await page.locator(".trace input:checked").count(), 1);
  await snap("opt-in");
  await click("Отмена");
  await click("Добавить в исключения · Figma");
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
  await page.getByRole("checkbox", { name: /ветку · Slay/ }).check();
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
  await sheet.getByText("Подключено").waitFor();
  await snap("libraries");
  await click(/Забыть путь ·/);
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
  await sheet.getByText(/В этом снимке нет кандидатов/).waitFor();
  await click("Готово");
  await page.getByPlaceholder("Программа или путь").fill("Epic Games");
  assert.match(await page.locator(".excludedFolder").innerText(), /Live Title/);
}

const scenarios = [safety, drives];
try {
  for (const s of scenarios) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(s.name))
      continue;
    await Promise.all([run(960, 640, "light", s), run(1160, 760, "dark", s)]);
  }
} finally {
  await browser.close();
  await vite.close();
}
if (errors.length) {
  console.error(errors);
  process.exitCode = 1;
}
