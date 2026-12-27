import assert from "node:assert/strict";

// Check the painted control, not just the gap between adjacent buttons.
// This catches one-sided padding even when the row has no overflow.
export async function assertCenteredIcons(page, screen) {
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
      return {
        name: el.innerText,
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
      row.gaps.every((x) => x >= 4) && row.offset < 0.7,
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
