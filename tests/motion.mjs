import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";

const server = await createServer({
  server: { host: "127.0.0.1", port: 1452, strictPort: true },
});
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const errors = [];

async function navigation(page, compact) {
  const issues = await page.evaluate((compact) => {
    const problems = [];
    const one = (q) => document.querySelector(q);
    const rail = one("aside");
    const rect = (el) => el.getBoundingClientRect();
    for (const n of [rail, one("aside nav")]) {
      if (
        n.scrollHeight > n.clientHeight + 1 ||
        ["auto", "scroll"].includes(getComputedStyle(n).overflowY)
      )
        problems.push("scrolling " + n.tagName);
    }
    const items = [...document.querySelectorAll("aside .nav")];
    if (items.length !== 12) problems.push("item count");
    for (const [i, n] of items.entries()) {
      const r = rect(n);
      const icon = rect(n.querySelector(".badge"));
      const id = n.dataset.module;
      if (
        r.top < 0 ||
        r.bottom > innerHeight ||
        r.left < 0 ||
        r.right > rect(rail).right ||
        n.scrollWidth > n.clientWidth + 1 ||
        n.scrollHeight > n.clientHeight + 1
      )
        problems.push(id + " outside");
      if (
        Math.abs(r.height - 50) > 0.2 ||
        (compact && Math.abs(r.width - 52) > 0.2)
      )
        problems.push(id + " size");
      if (
        i &&
        i !== 8 &&
        Math.abs(r.top - rect(items[i - 1]).bottom - 10) > 0.2
      )
        problems.push(id + " spacing");
      if (i === 8 && r.top - rect(items[i - 1]).bottom < 9.9)
        problems.push("group gap");
      if (
        (compact &&
          Math.abs(icon.left + icon.right - r.left - r.right) > 0.5) ||
        Math.abs(icon.top + icon.bottom - r.top - r.bottom) > 0.5
      )
        problems.push(id + " centre");
      const label = n.querySelector(".navname");
      if (!compact && label.scrollWidth > label.clientWidth + 1)
        problems.push(id + " text");
      const mark = n.querySelector(".jobMark");
      if (mark) {
        const m = rect(mark);
        if (
          m.right > rect(rail).right ||
          m.top < 0 ||
          m.bottom > innerHeight ||
          (!compact && m.left < rect(label).right)
        )
          problems.push(id + " mark");
        if (
          !document.getElementById(n.getAttribute("aria-describedby"))
            ?.textContent
        )
          problems.push(id + " status");
      }
    }
    return problems;
  }, compact);
  assert.deepEqual(issues, []);
}

// Checking settled screenshots alone misses collisions as a row changes height.
function observeBoard() {
  const monitor = document.querySelector(".welcome .computer");
  const stats = (window.scanFrames = {
    count: 0,
    ratios: {},
    continuity: 0,
    drawings: 0,
    issues: [],
    progress: [],
    stop: false,
  });
  const overlaps = (a, b) =>
    a.left < b.right - 1 &&
    a.right > b.left + 1 &&
    a.top < b.bottom - 1 &&
    a.bottom > b.top + 1;
  function tick() {
    if (stats.stop) return;
    const board = document.querySelector(".board");
    if (board) {
      stats.count++;
      if (monitor.isConnected) {
        stats.continuity++;
        if (
          !monitor.closest("[inert]") ||
          document.querySelectorAll(".orb").length !== 1
        )
          stats.issues.push("departing home retained an active control");
      }
      if (
        document.getAnimations().some((a) => a.animationName === "dockDrawing")
      )
        stats.drawings++;
      const phase = board.dataset.active || "ready";
      const full = board.getBoundingClientRect();
      const bounds = [];
      for (const module of board.querySelectorAll(".module")) {
        const box = module.getBoundingClientRect();
        const key = module.dataset.section;
        if (
          phase === "clean" &&
          ["apps", "speed"].includes(key) &&
          !module.classList.contains("waiting")
        )
          stats.issues.push([phase, key, "serial walkthrough skipped waiting"]);
        const rect = (s) => module.querySelector(s).getBoundingClientRect();
        const title = rect(".moduleTitle"),
          info = rect(".reading"),
          art = rect(".gem");
        const issue = (name) => {
          if (stats.issues.length < 10) stats.issues.push([phase, key, name]);
        };
        if (bounds.some((b) => overlaps(box, b))) issue("intersecting panels");
        bounds.push(box);
        if (
          overlaps(title, art) ||
          overlaps(title, info) ||
          overlaps(info, art)
        )
          issue("text and art");
        for (const child of [title, info, art])
          if (
            child.left < box.left - 0.51 ||
            child.right > box.right + 0.51 ||
            child.top < box.top - 0.51 ||
            child.bottom > box.bottom + 0.51
          )
            issue("outside");
        // The animated title can create a stacking context. Its checkbox
        // must always win the hit test over the full-panel review button.
        const check = module.querySelector(".planCheck");
        if (check && !check.disabled) {
          const c = check.getBoundingClientRect();
          if (
            document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2) !==
            check
          )
            issue("checkbox covered");
        }
        if (phase === key) {
          const prev = stats.ratios[key] ?? [0, 0];
          stats.ratios[key] = [
            Math.max(prev[0], box.width / full.width),
            Math.max(prev[1], box.height / full.height),
          ];
        }
      }
      const ring = document.querySelector(".scanRing");
      if (ring) {
        const r = ring.getBoundingClientRect(),
          b = ring.closest(".orb").getBoundingClientRect();
        if (
          Math.abs(r.left + r.right - b.left - b.right) > 0.5 ||
          Math.abs(r.top + r.bottom - b.top - b.bottom) > 0.5
        )
          stats.issues.push(["ring centre"]);
        const value = parseFloat(
          ring.querySelector("circle").getAttribute("stroke-dasharray"),
        );
        if (value < (stats.progress.at(-1) ?? 0))
          stats.issues.push(["backwards progress"]);
        if (value !== stats.progress.at(-1)) stats.progress.push(value);
      }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

async function audit(width, height, colorScheme, locale, reduced) {
  const page = await browser.newPage({
    viewport: { width, height },
    locale,
    colorScheme,
    reducedMotion: reduced ? "reduce" : "no-preference",
    deviceScaleFactor: reduced ? 1.25 : 1,
  });
  page.setDefaultTimeout(9000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (e) => {
    if (e.type() === "error" || e.type() === "warning")
      errors.push(e.text().slice(0, 200));
  });
  const nav = (id) => page.locator('.nav[data-module="' + id + '"]');
  const status = async (id, value) =>
    assert.equal(await nav(id).getAttribute("data-status"), value);
  const settle = async (t = 620) => {
    await page.mouse.move(2, 2);
    await page.waitForTimeout(reduced ? 80 : t);
  };
  const running = () =>
    page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === "running")
        .map((a) => a.animationName || a.transitionProperty || "other"),
    );
  const closed = () =>
    page.waitForFunction(
      () => !document.documentElement.hasAttribute("data-drill"),
    );
  try {
    await page.addInitScript(() => localStorage.setItem("winget", "true"));
    await page.goto("http://127.0.0.1:1452/");
    await page.locator(".orb.start").waitFor();
    await settle(820);
    await navigation(page, false);
    await page.evaluate(observeBoard);
    await page.locator(".orb.start").click();
    await page.locator(".checking .scanRing").waitFor();
    await settle();
    await navigation(page, true);
    await status("smart", "working");
    if (reduced) assert.deepEqual(await running(), []);
    await page.locator(".complete .orb.review").waitFor();
    await settle(750);
    const frames = await page.evaluate(() => {
      window.scanFrames.stop = true;
      return window.scanFrames;
    });
    assert.deepEqual(frames.issues, []);
    assert.equal(
      frames.continuity > 0,
      !reduced,
      "home must retire after the panels arrive",
    );
    assert.equal(
      frames.drawings > 0,
      !reduced,
      "the original illustrations should move into place",
    );
    assert.ok(frames.count > 20 && frames.progress.length > 3);
    assert.deepEqual(Object.keys(frames.ratios), [
      "clean",
      "privacy",
      "speed",
      "apps",
      "files",
    ]);
    for (const [k, [w, h]] of Object.entries(frames.ratios)) {
      assert.ok(
        w > (["apps", "files"].includes(k) ? 0.59 : 0.5) && h > 0.6,
        k + " did not open " + w + " " + h,
      );
    }
    await status("smart", "ready");
    await status("clean", null);
    const chosen = page.locator('[data-section="apps"] .planCheck');
    await chosen.check();
    await chosen.uncheck();
    const card = page.locator('[data-section="clean"] .moduleOpen');
    await card.focus();
    await page.evaluate(() => {
      const stats = (window.drillFrames = {
        expand: 0,
        return: 0,
        issues: [],
        stop: false,
      });
      function tick() {
        if (stats.stop) return;
        const html = document.documentElement;
        const phase = html.dataset.drill;
        if (phase) {
          const style = (selector) =>
            getComputedStyle(html, "::view-transition-" + selector);
          const box = parseFloat(style("group(cmw-pane)").width);
          if (box > 0) {
            stats[phase]++;
            const incoming = Number(style("new(cmw-pane)").opacity);
            const outgoing = Number(style("old(cmw-pane)").opacity);
            if (Math.min(incoming, outgoing) > 0.02)
              stats.issues.push("double exposure");
            if (!(parseFloat(style("group(cmw-art)").width) > 0))
              stats.issues.push("no shared drawing");
          }
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    await page.keyboard.press("Enter");
    await page.locator(".panel .file").first().waitFor();
    if (!reduced)
      await page.waitForSelector('html[data-drill="expand"]', {
        state: "attached",
      });
    else assert.deepEqual(await running(), []);
    await closed();
    assert.ok(
      await page
        .locator(".top .plain")
        .first()
        .evaluate((n) => n === document.activeElement),
    );
    await page.keyboard.press("Enter");
    await card.waitFor();
    if (!reduced)
      await page.waitForSelector('html[data-drill="return"]', {
        state: "attached",
      });
    await closed();
    assert.ok(await card.evaluate((n) => n === document.activeElement));
    const flight = await page.evaluate(() => {
      window.drillFrames.stop = true;
      return window.drillFrames;
    });
    assert.deepEqual(flight.issues, []);
    for (const direction of ["expand", "return"])
      assert.equal(
        flight[direction] > 1,
        !reduced,
        "card continuity " + direction,
      );
    await page.locator(".planActions .accent").click();
    const dlg = page.locator("dialog[open]").last();
    await dlg.locator(".buttons .soft").last().click();
    await dlg.locator(".buttons .soft").last().click();
    await dlg.locator(".workRunning").waitFor();
    await status("smart", "working");
    await dlg.locator(".workDone").waitFor();
    await settle(700);
    for (const id of ["smart", "clean", "privacy"]) await status(id, "done");
    await navigation(page, true);
    assert.ok(await dlg.locator(".workReceipt b").innerText());
    if (reduced) assert.deepEqual(await running(), []);
    await dlg.locator(".buttons button").last().click();
    await dlg.waitFor({ state: "detached" });
    assert.equal(await page.locator(".complete .planCheck:checked").count(), 0);
    assert.ok(await page.locator(".planActions .accent").isDisabled());
    await nav("smart").click();
    await settle();
    await navigation(page, false);
    // A scan continues when a different section is opened. Its completion
    // must not steal focus or start a second scan.
    await page.locator(".orb.start").click();
    await page.locator(".checking .board").waitFor();
    await nav("speed").click();
    await status("smart", "working");
    await page
      .locator('.nav[data-module="smart"][data-status="ready"]')
      .waitFor();
    assert.equal(await nav("speed").getAttribute("aria-current"), "page");
    await nav("smart").click();
    await card.waitFor();
    if (!reduced) {
      await card.click();
      await page.locator(".panel .file").first().waitFor();
      // Interrupt a fold with a second tile before either animation settles.
      await page.waitForSelector('html[data-drill="expand"]', {
        state: "attached",
      });
      await page
        .locator(".top .plain")
        .first()
        .evaluate((n) => n.click());
      await card.waitFor();
      await page.waitForSelector('html[data-drill="return"]', {
        state: "attached",
      });
      await page
        .locator('[data-section="privacy"] .moduleOpen')
        .evaluate((n) => n.click());
      // All browser caches were already removed by the plan. The
      // resulting empty panel must still open and own the navigation.
      await page
        .locator('.shell[data-page="privacy"] .panel header')
        .first()
        .waitFor();
      assert.equal(await nav("privacy").getAttribute("aria-current"), "page");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await closed();
      await page.waitForFunction(() => document.querySelector(".shell.still"));
      assert.deepEqual(await running(), []);
    }
    if (!reduced) await page.emulateMedia({ reducedMotion: "no-preference" });
    await nav("cloud").click();
    await page.locator(".orb.start").click();
    await page.locator(".localScan").waitFor();
    await settle(750);
    const centres = await page.evaluate(() =>
      [".localScan b", ".orb.stop", ".running .art"].map((sel) => {
        const r = document.querySelector(sel).getBoundingClientRect();
        return r.x + r.width / 2;
      }),
    );
    assert.ok(
      Math.max(...centres) - Math.min(...centres) <= 1,
      "cloud status is off centre " + centres,
    );
    await status("cloud", "working");
    await page.locator(".panel > header > .gem").first().waitFor();
    await status("cloud", "ready");
    assert.equal(
      await page.locator(".panel[data-scan-arrival]").count(),
      reduced ? 0 : 1,
    );
    await settle();
    await navigation(page, true);
    if (reduced) assert.deepEqual(await running(), []);
    console.log(
      "PASS",
      locale,
      colorScheme,
      width,
      height,
      reduced ? "reduced" : "normal",
      frames.count,
      "frames",
    );
  } finally {
    await page.close();
  }
}
try {
  await Promise.all([
    audit(960, 880, "light", "ru-RU", false),
    audit(1200, 900, "dark", "en-US", true),
  ]);
  await Promise.all([
    audit(1200, 900, "dark", "en-US", false),
    audit(960, 880, "light", "ru-RU", true),
  ]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
