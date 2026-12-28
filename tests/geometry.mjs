import assert from "node:assert/strict";

// Check the painted control, not just the gap between adjacent buttons.
// This catches one-sided padding even when the row has no overflow.
export async function assertCenteredIcons(page, screen) {
  await assertMaterials(page, screen);
  const report = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll("button")].filter(
      (button) =>
        !button.textContent.trim() &&
        button.querySelector(":scope > svg:only-child") &&
        button.getClientRects().length,
    );
    return buttons.map((button) => {
      const svg = button.querySelector(":scope > svg");
      const b = button.getBoundingClientRect(),
        s = svg.getBoundingClientRect();
      return {
        id:
          button.getAttribute("aria-label") || button.title || button.className,
        dx: (s.left + s.right - b.left - b.right) / 2,
        dy: (s.top + s.bottom - b.top - b.bottom) / 2,
      };
    });
  });
  const shifted = report.filter(
    ({ dx, dy }) => Math.abs(dx) > 0.15 || Math.abs(dy) > 0.15,
  );
  assert.deepEqual(
    shifted,
    [],
    screen + " off-center glyphs " + JSON.stringify(shifted.slice(0, 5)),
  );
  await assertTraceActions(page, screen);
  return report;
}

export async function assertCloudColumns(page) {
  const rows = await page.locator(".cloudStatus").evaluateAll((statuses) =>
    statuses.map((status) => {
      const row = status.closest(".line"),
        r = row.getBoundingClientRect(),
        s = status.getBoundingClientRect();
      const b = row.querySelector(":scope > b").getBoundingClientRect();
      const action = row.querySelector("button.plain").getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(status);
      return {
        text: status.textContent,
        lines: range.getClientRects().length,
        overflow: status.scrollWidth - status.clientWidth,
        center: (s.top + s.bottom - r.top - r.bottom) / 2,
        edge: s.right,
        amount: b.right,
        icon: action.right,
        gap: b.left - s.right,
      };
    }),
  );
  assert.ok(
    rows.some((x) => x.text === "Не подтверждено" || x.text === "Unverified"),
  );
  for (const row of rows) {
    assert.equal(row.lines, 1, row.text);
    assert.ok(
      row.overflow <= 0 && Math.abs(row.center) < 0.2 && row.gap >= 8,
      JSON.stringify(row),
    );
    for (const k of ["edge", "amount", "icon"])
      assert.ok(Math.abs(rows[0][k] - row[k]) < 0.15, JSON.stringify(row));
  }
  console.log(
    "Cloud layout",
    rows.length,
    "rows, one line per status, aligned",
  );
}

// A check box, artwork, name, size and overflow button each own a column.
export async function assertStorageRows(page) {
  const rows = await page.locator(".lensEntry").evaluateAll((els) =>
    els.map((el) => {
      const rect = (selector) =>
        el.querySelector(selector).getBoundingClientRect();
      const a = rect(".diskCheck"),
        b = rect(".driveRow > svg:first-child"),
        c = rect(".driveRow > span"),
        d = rect(".driveRow > b"),
        e = rect(".rowMore");
      const track = el.closest(".scrollBox").querySelector(".scrollTrack");
      const row = el.getBoundingClientRect();
      return {
        name: el.innerText,
        trackGap:
          (track.hidden ? row.right : track.getBoundingClientRect().left) -
          e.right,
        insetDelta:
          (a.left + a.right) / 2 -
          row.left -
          (row.right - (e.left + e.right) / 2),
        gaps: [
          b.left - a.right,
          c.left - b.right,
          d.left - c.right,
          e.left - d.right,
        ],
        offset: Math.max(
          ...[a, b, c, d].map((r) =>
            Math.abs((r.top + r.bottom - e.top - e.bottom) / 2),
          ),
        ),
      };
    }),
  );
  assert.ok(rows.length > 1);
  for (const row of rows)
    assert.ok(
      row.gaps.every((x) => x >= 4) &&
        row.offset < 0.7 &&
        row.trackGap >= -0.15 &&
        Math.abs(row.insetDelta) < 0.15,
      JSON.stringify(row),
    );
}

export async function assertTray(page) {
  const layout = await page.locator(".trayWidget").evaluate((el) => {
    const r = el.getBoundingClientRect();
    const button = el
      .querySelector(".widgetBottom > button")
      .getBoundingClientRect();
    return {
      overflow: [
        el.scrollWidth - el.clientWidth,
        el.scrollHeight - el.clientHeight,
      ],
      insets: [
        button.left - r.left,
        r.right - button.right,
        r.bottom - button.bottom,
      ],
      rings: [...el.querySelectorAll(".loadRing")].map((ring) => {
        const icon = ring.querySelector("svg").getBoundingClientRect();
        const text = ring.querySelector("b").getBoundingClientRect();
        return [
          (icon.left + icon.right - text.left - text.right) / 2,
          (icon.top + icon.bottom - text.top - text.bottom) / 2,
        ];
      }),
    };
  });
  assert.ok(
    layout.overflow.every((i) => i <= 1) && layout.insets.every((i) => i >= 12),
    JSON.stringify(layout),
  );
  assert.ok(
    Math.abs(layout.insets[0] - layout.insets[1]) < 0.2,
    JSON.stringify(layout),
  );
  assert.ok(
    layout.rings.length === 3 &&
      layout.rings.flat().every((i) => Math.abs(i) <= 0.2),
    JSON.stringify(layout),
  );
}

// A mixed button is allowed to grow, but its label may never slip behind
// the scrollbar or put the chevron on the next line.
async function assertTraceActions(page, screen) {
  const records = await page
    .locator(".trace button.details")
    .evaluateAll((els) =>
      els
        .filter((b) => b.getClientRects().length)
        .map((b) => {
          const rect = b.getBoundingClientRect(),
            row = b.closest(".line").getBoundingClientRect(),
            h = b.querySelector("span").getBoundingClientRect(),
            arrow = b.querySelector("svg").getBoundingClientRect();
          const label = b
            .closest(".line")
            .querySelector("label")
            .getBoundingClientRect();
          return {
            id: b.getAttribute("aria-label"),
            end: arrow.right,
            amount: h.right,
            dy: (arrow.top + arrow.bottom - h.top - h.bottom) / 2,
            offset: row.right - rect.right - (label.left - row.left),
            gap: arrow.left - h.right,
            space: row.right - arrow.right,
            over: b.scrollWidth - b.clientWidth,
          };
        }),
    );
  for (const item of records)
    assert.ok(
      Math.abs(item.dy) < 0.3 &&
        Math.abs(item.offset) < 0.2 &&
        item.gap >= 6 &&
        item.space >= 16 &&
        item.over <= 1 &&
        Math.abs(item.end - records[0].end) < 0.15 &&
        Math.abs(item.amount - records[0].amount) < 0.15,
      screen + " " + JSON.stringify(item),
    );
}

// Keep release copy and controls consistent across every captured flow.
export async function assertMaterials(page, screen) {
  const issues = await page.evaluate(() => {
    const issues = [];
    const visible = (selector) =>
      Array.from(document.querySelectorAll(selector)).filter(
        (el) => el.getClientRects().length && el.clientWidth,
      );
    const text = document.body.innerText;
    if (/[\u00b7\u2022\u2219\u22c5]/u.test(text)) issues.push("separator");
    for (const counter of visible(".quantity")) {
      const style = getComputedStyle(counter);
      if (
        style.boxShadow !== "none" ||
        style.backgroundImage !== "none" ||
        style.backgroundColor !== "rgba(0, 0, 0, 0)" ||
        parseFloat(style.borderTopWidth) > 0
      )
        issues.push("counter decoration " + counter.textContent);
    }
    if (visible('[data-glyph="Sparkles"]').length)
      issues.push("decorative symbol");
    const active = document.querySelector(".compact .nav.chosen");
    if (active && getComputedStyle(active, "::after").content !== "none")
      issues.push("redundant active marker");
    for (const node of visible(
      ".tools,.tabs,.sheetHead,.buttons,.appCaption,.lostViews,.planTotal,.scopeCount,.lensTotals,.supplements,.tools b,.care>small,footer",
    )) {
      if (/(?:[\p{L}]{3,}:\s+\d|\s\(\d+\)|\s[|]\s)/u.test(node.innerText))
        issues.push("punctuated counter " + node.innerText.slice(0, 60));
    }
    for (const el of visible(
      "button.soft,button.choice,.nav.chosen,.top .plain,.tabs button.on",
    )) {
      const s = getComputedStyle(el);
      if (!s.backgroundImage.includes("gradient") || s.boxShadow === "none")
        issues.push("flat " + el.className + " " + el.textContent.slice(0, 40));
    }
    for (const el of visible("svg.cmwIcon")) {
      const ref = el.querySelector("use")?.getAttribute("href");
      const def = ref && document.getElementById(ref.slice(1));
      if (!def || def.querySelectorAll("path,rect,circle,ellipse").length < 2)
        issues.push("missing glyph " + ref);
    }
    for (const el of visible(".scopeCount>.link,.seriesTitle>.link")) {
      const r = el.getBoundingClientRect(),
        p = el.parentElement.getBoundingClientRect();
      if (
        r.height < 40 &&
        p.height < 42 &&
        Math.abs((r.top + r.bottom - p.top - p.bottom) / 2) > 1
      )
        issues.push("link baseline " + el.innerText);
    }
    for (const facts of visible(".factLine")) {
      const blocks = [...facts.children].map((c) => c.getBoundingClientRect());
      for (let i = 1; i < blocks.length; i++)
        if (
          Math.abs(blocks[i - 1].top - blocks[i].top) < 1 &&
          blocks[i].left - blocks[i - 1].right < 8
        )
          issues.push("joined values " + facts.innerText);
      if (facts.scrollWidth > facts.clientWidth + 1)
        issues.push("values overflow " + facts.innerText);
    }
    const duplicateRows = visible(".treeBranch:has(.selectExtras)");
    for (const selector of [".branchToggle > small", ".branchToggle > b"]) {
      const edges = duplicateRows.map(
        (row) => row.querySelector(selector).getBoundingClientRect().right,
      );
      if (edges.some((x) => Math.abs(x - edges[0]) > 0.15))
        issues.push("misaligned duplicate columns " + selector);
    }
    for (const el of visible(".settingsGroup .line, .line.utilityRow")) {
      if (
        getComputedStyle(el).boxShadow !== "none" &&
        !el.matches(":focus-within,:hover")
      )
        issues.push("extra row divider " + el.className);
    }
    for (const row of visible(".appMeta")) {
      const first = row.firstElementChild;
      if (
        first &&
        first.getBoundingClientRect().left >
          row.getBoundingClientRect().left + 2
      )
        issues.push("misaligned version " + row.innerText.slice(0, 45));
    }
    for (const control of visible(
      "button.soft,button.choice,.nav.chosen,.tabs .on",
    )) {
      const style = getComputedStyle(control);
      if (
        style.textShadow !== "none" ||
        /inset 0px -[2-9]px/.test(style.boxShadow)
      )
        issues.push("heavy bevel " + control.className);
    }
    return issues.slice(0, 8);
  });
  assert.deepEqual(
    issues,
    [],
    screen + " control and label consistency " + JSON.stringify(issues),
  );
}
