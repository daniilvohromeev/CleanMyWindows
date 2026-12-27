# Графика CleanMyWindows

- [Scene.tsx](../src/Scene.tsx) содержит SVG-монитор, щётку и объёмные иллюстрации для модулей. Движение щётки и отражения рассчитывается в браузере. Визуальный ориентир — [Smart Care от MacPaw](https://macpaw.com/support/cleanmymac/knowledgebase/smart-care).
- [mark.svg](../public/mark.svg) — монитор в неподвижном положении. Значки PNG и ICO экспортированы из него с помощью Chromium и Tauri CLI. Векторная обложка README использует тот же рисунок.
- Снимки и запись интерфейса в docs/images сделаны в Chromium с данными из src/preview.ts. Снимки small показывают минимальное окно 960 × 640.
- В README встроена [полноцветная запись WebP](images/tour.webp) размером 1740 × 1140. [Версия GIF](images/tour.gif) имеет разрешение 1160 × 760. Обе записи длятся 14,4 секунды. Движение записано с частотой 30 кадров в секунду, статичные кадры объединены.
- Интерфейс использует [Lucide](https://lucide.dev/license).
