# Графика CleanMyWindows

- [Scene.tsx](../src/Scene.tsx) содержит SVG-монитор, щётку и объёмные иллюстрации для модулей. Движение щётки и отражения рассчитывается в браузере. Визуальный ориентир — [Smart Care от MacPaw](https://macpaw.com/support/cleanmymac/knowledgebase/smart-care).
- [mark.svg](../public/mark.svg) — монитор в неподвижном положении. Для PNG 1024 × 1024 и каждого из 19 размеров ICO (16–256 пикселей) использован отдельный рендер в Chromium с последующим уменьшением до целевого размера. Векторная обложка README использует тот же рисунок.
- Снимки и запись интерфейса в docs/images сделаны в Chromium с данными из src/preview.ts. Снимки small показывают минимальное окно 960 × 880.
- В README встроена [полноцветная запись WebP](images/tour.webp) размером 1800 × 1350. [Версия GIF](images/tour.gif) имеет разрешение 1200 × 900. Обе записи длятся 14,4 секунды. Движение записано с частотой 30 кадров в секунду, статичные кадры объединены.
- Формы и градиенты папок и накопителей находятся в [StorageArt.tsx](../src/StorageArt.tsx). Общее оформление меню, состояние выбора и движения обложки описаны в [surfaces.css](../src/surfaces.css).
- Файлы, архивы, щиты и значки действий собраны в общей векторной библиотеке [Glyphs.tsx](../src/Glyphs.tsx). У кнопок и списков отдельные, более спокойные [стили](../src/materials.css). Визуальный ориентир для панели управления взят из [разбора поиска дубликатов у MacPaw](https://cleanmymac.com/blog/duplicate-file-finder-mac).
- [Запись карты](images/map.webp) снята на демонстрационных данных в Chromium. Круги, переходы и пиктограммы папок отрисованы самим приложением.

Снимки удаления программ, папок, обновлений, сетей и разрешений для 1.3.0 получены в обеих темах. Размер окна 1200 × 900, разрешение снимков до 2400 × 1800. [Видео обеих тем](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.3.0/CleanMyWindows-Motion.mp4) длится 24 секунды и записано с частотой 60 кадров в секунду.

[Запись версии 1.5.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-1.5.0.mp4) показывает выбор темы, прокрутку длинного списка и проверку изменившейся папки в профиле пользователя. [Демо списка программ](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Lists.html)

<a id="themes"></a>
## Шесть тем в двух режимах

![Светлая и тёмная версии каждой темы](images/themes.webp)

| Тема | Светлый режим | Тёмный режим |
| --- | --- | --- |
| Windows Blue | [Светлая](images/theme-windows-light.png) | [Тёмная](images/theme-windows-dark.png) |
| Aurora | [Светлая](images/theme-aurora-light.png) | [Тёмная](images/theme-aurora-dark.png) |
| Ocean | [Светлая](images/theme-ocean-light.png) | [Тёмная](images/theme-ocean-dark.png) |
| Nordic | [Светлая](images/theme-nordic-light.png) | [Тёмная](images/theme-nordic-dark.png) |
| Forest | [Светлая](images/theme-forest-light.png) | [Тёмная](images/theme-forest-dark.png) |
| Sunset | [Светлая](images/theme-sunset-light.png) | [Тёмная](images/theme-sunset-dark.png) |
| Выбор оформления | [Настройки](images/theme-choices-light.png) | [Настройки](images/theme-choices-dark.png) |
| Проверка | [Сводка Ocean](images/theme-results-light.png) | [Сводка Aurora](images/theme-results-dark.png) |
| Мои файлы | [Дубликаты Ocean](images/theme-list-light.png) | [Дубликаты Aurora](images/theme-list-dark.png) |

Миниатюры используют [монитор главного экрана](../src/Scene.tsx) и [общие цвета](../src/palettes.css). [Демо оформления](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Themes.html) открывается в настройках. В каждой миниатюре светлая и тёмная половины выбирают одну и ту же тему.

## Сравнение тем и размеров

Вместе с приложением обновляется [таблица типов файлов](../src/fileGlyph.ts). Все снимки ниже получены с демонстрационными данными. Для сравнения выберите одинаковый раздел в каждой теме. Изображения расширения сняты с отдельным тестовым профилем без данных пользователя.

| Экран | Светлая тема | Тёмная тема |
| --- | --- | --- |
| Умная проверка | [Открыть](images/home-light.png) | [Открыть](images/home.png) |
| Конец длинного списка | [Программы](images/apps-more-light.png) | [Отчёт удаления](images/removal-more.png) |
| Поиск временных данных | [Открыть](images/scan-light.png) | [Открыть](images/scan.png) |
| Проверка браузеров | [Открыть](images/scan-stage-light.png) | [Открыть](images/scan-stage.png) |
| Выполнение плана | [Открыть](images/processing-light.png) | [Открыть](images/processing.png) |
| Итог очистки | [Открыть](images/receipt-light.png) | [Открыть](images/receipt.png) |
| После очистки | [Открыть](images/finished-light.png) | [Открыть](images/finished.png) |
| Сводка | [Открыть](images/care-light.png) | [Открыть](images/care.png) |
| Список результатов | [Открыть](images/review-light.png) | [Открыть](images/review.png) |
| План действий | [Открыть](images/plan-light.png) | [Открыть](images/plan.png) |
| Подтверждение удаления | [Открыть](images/confirm-light.png) | [Открыть](images/confirm.png) |
| Дерево | [Открыть](images/files-light.png) | [Открыть](images/files.png) |
| Дубликаты | [Открыть](images/duplicates-light.png) | [Открыть](images/duplicates.png) |
| Потеряшки | [Открыть](images/remnants-light.png) | [Открыть](images/remnants.png) |
| Исключённые папки | [Открыть](images/excluded-light.png) | [Открыть](images/excluded.png) |
| Подтверждение ветки | [Открыть](images/tree-confirm-light.png) | [Открыть](images/tree-confirm.png) |
| Данные приложения | [Открыть](images/uninstall-light.png) | [Открыть](images/uninstall.png) |
| Реестр | [Открыть](images/registry-light.png) | [Открыть](images/registry.png) |
| Связи | [Открыть](images/links-light.png) | [Открыть](images/links.png) |
| Выбор личных данных | [Открыть](images/saved-data-light.png) | [Открыть](images/saved-data.png) |
| Встроенный просмотр папок | [Открыть](images/folder-view-light.png) | [Открыть](images/folder-view.png) |
| Обновления Windows и Microsoft Store | [Открыть](images/system-updates-light.png) | [Открыть](images/system-updates.png) |
| Память устройства | [Открыть](images/device-storage-light.png) | [Открыть](images/device-storage.png) |
| Миниатюры | [Открыть](images/thumbnails-light.png) | [Открыть](images/thumbnails.png) |
| Сохранённые сети Wi-Fi | [Открыть](images/wifi-light.png) | [Открыть](images/wifi.png) |
| Разрешения приложений | [Открыть](images/permissions-light.png) | [Открыть](images/permissions.png) |
| Обслуживание системы | [Открыть](images/upkeep-light.png) | [Открыть](images/upkeep.png) |
| Выбор диска | [Открыть](images/drives-light.png) | [Открыть](images/drives.png) |
| Карта тома | [Открыть](images/space-light.png) | [Открыть](images/space.png) |
| Папка Windows | [Открыть](images/windows-light.png) | [Открыть](images/windows.png) |
| System32 | [Открыть](images/system-map-light.png) | [Открыть](images/system-map.png) |
| Плотное размещение кругов | [Открыть](images/dense-map-light.png) | [Открыть](images/dense-map.png) |
| Личные папки | [Открыть](images/personal-map-light.png) | [Открыть](images/personal-map.png) |
| Загрузки | [Открыть](images/downloads-map-light.png) | [Открыть](images/downloads-map.png) |
| Сведения при наведении | [Открыть](images/lens-preview-light.png) | [Открыть](images/lens-preview.png) |
| Меню папки | [Открыть](images/disk-menu-light.png) | [Открыть](images/disk-menu.png) |
| Сверка перед удалением | [Открыть](images/disk-confirm-light.png) | [Открыть](images/disk-confirm.png) |
| Проверка изменившейся папки | [Открыть](images/disk-recheck-light.png) | [Открыть](images/disk-recheck.png) |
| Ход удаления с карты | [Открыть](images/disk-deleting-light.png) | [Открыть](images/disk-deleting.png) |
| Изменения на диске | [Открыть](images/growth-light.png) | [Открыть](images/growth.png) |
| Автозагрузка | [Открыть](images/startup-light.png) | [Открыть](images/startup.png) |
| Диспетчер задач | [Открыть](images/tasks-light.png) | [Открыть](images/tasks.png) |
| Состояние компьютера | [Открыть](images/health-light.png) | [Открыть](images/health.png) |
| Датчики | [Открыть](images/sensors-light.png) | [Открыть](images/sensors.png) |
| Виджет | [Открыть](images/tray-light.png) | [Открыть](images/tray.png) |
| Настройки | [Открыть](images/settings-light.png) | [Открыть](images/settings.png) |
| О программе | [Открыть](images/about-light.png) | [Открыть](images/about.png) |
| Выбор языка | [Открыть](images/language-light.png) | [Открыть](images/language.png) |
| Выбор оформления | [Открыть](images/menu-light.png) | [Открыть](images/menu.png) |
| Английский язык | [Открыть](images/english-light.png) | [Открыть](images/english.png) |
| Автообновления | [Открыть](images/updates-light.png) | [Открыть](images/updates.png) |

## Отдельные состояния

| Проверка | Снимки |
| --- | --- |
| Минимальное окно | [Старт](images/small.png) &nbsp; [Сводка](images/small-care.png) &nbsp; [Результаты](images/small-review.png) &nbsp; [Карта](images/small-space.png) &nbsp; [Настройки](images/settings-small.png) |
| Изменение высоты | [Облако](images/cloudStart.png) &nbsp; [Облако в высоком окне](images/tall-cloud-light.png) |
| Работа с программами | [Сортировка](images/sort.png) &nbsp; [Раскрытая группа](images/expanded.png) &nbsp; [Результат удаления](images/done.png) |
| Проверка файлов | [Сканирование](images/scan.png) &nbsp; [Исключения на английском](images/excluded-en-light.png) |
| Подключаемые функции | [Вкладки браузера](images/browser-tabs.png) &nbsp; [Подтверждение удаления облачного оригинала](images/cloud-remote-confirm.png) |
