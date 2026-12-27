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
