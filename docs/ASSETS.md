# Графика CleanMyWindows

- [Scene.tsx](../src/Scene.tsx) содержит SVG-монитор, щётку и объёмные иллюстрации для модулей. Движение щётки и отражения рассчитывается в браузере. Визуальный ориентир — [Smart Care от MacPaw](https://macpaw.com/support/cleanmymac/knowledgebase/smart-care).
- [mark.svg](../public/mark.svg) — монитор в неподвижном положении. Значки PNG и ICO экспортированы из него с помощью Chromium и Tauri CLI. Векторная обложка README использует тот же рисунок.
- Снимки и запись интерфейса в docs/images сделаны в Chromium с данными из src/preview.ts. Снимки small показывают минимальное окно 920 × 640.
- Интерфейс использует [Lucide](https://lucide.dev/license).
