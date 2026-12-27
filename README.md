<p align="center"><b>Русский</b> &nbsp; / &nbsp; <a href="README.en.md">English</a></p>

<p align="center">
  <img src="docs/images/banner.svg" width="100%" alt="CleanMyWindows">
</p>

<p align="center">
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.11.0"><img alt="0.11.0 Preview" src="https://img.shields.io/badge/preview-v0.11.0-0969da?style=flat-square"></a>
  <img alt="Windows 10 and 11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-227ce6?style=flat-square">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-core-d26c43?style=flat-square&amp;logo=rust">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-218e9b?style=flat-square&amp;logo=tauri">
  <img alt="React and TypeScript" src="https://img.shields.io/badge/React-TypeScript-3468a8?style=flat-square&amp;logo=react&amp;logoColor=white">
</p>

<p align="center">
  <strong>Узнайте, что занимает место на диске, и выберите, какие файлы удалить.</strong>
</p>

<p align="center">
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v0.11.0/CleanMyWindows-Setup-x64.exe"><strong>Скачать установщик</strong></a> &nbsp; · &nbsp;
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v0.11.0/CleanMyWindows-x64.exe">Без установки</a> &nbsp; · &nbsp;
  <a href="CHANGELOG.md">Что нового</a> &nbsp; · &nbsp;
  <a href="docs/GUIDE.ru.md#gallery">Галерея</a> &nbsp; · &nbsp;
  <a href="CONTRIBUTING.md">Разработка</a>
</p>

<p align="center">
  <img src="docs/images/tour.webp" width="100%" alt="Умная проверка, результаты и анализ диска">
  <br><sub>Демонстрационные данные · <a href="docs/images/tour.webp">1740 × 1140 WebP</a> · <a href="docs/images/tour.gif">GIF</a> · <a href="docs/images/home.png">Снимок экрана</a></sub>
</p>

> [!IMPORTANT]
> **Предварительная версия для Windows 10 и 11 x64.** Нужен [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/). Подписи Windows Authenticode у EXE нет. [Проверить загрузку](SECURITY.md). После подтверждения файлы удаляются **без корзины**.

## Как найти лишние файлы

Откройте **Анализ диска** и нажмите на большой круг, чтобы увидеть содержимое папки. При наведении на маленький круг под картой появятся название, объём и доля занятого места. Через ПКМ или ⋯ можно открыть папку в Проводнике, скопировать путь и проверить удаление.

![От системного тома до вложенной папки](docs/images/map.webp)

| Экран | Что можно сделать |
| --- | --- |
| [Умная проверка](docs/images/care-light.png) | Найти временные данные, кэш браузеров и точные дубликаты |
| [Мои файлы](docs/images/duplicates.png) | Разобрать личные папки, установщики и крупные файлы. В каждой группе дубликатов останется одна копия |
| [Приложения](docs/images/registry-light.png) | Перед деинсталляцией проверить папки, ярлыки и записи реестра |
| [Быстродействие](docs/images/startup-light.png) | Управлять автозагрузкой и просматривать нагрузку процессов |
| [OneDrive](docs/images/cloud.png) | Освободить место на компьютере, сохранив синхронизированные файлы в облаке |

## Монитор и история дисков

В **Быстродействие → Состояние ПК** проверьте нагрузку, доступную память и состояние накопителей. Чтобы видеть сводку из области уведомлений, включите **Монитор в трее**. Для сравнения папок откройте **Анализ диска → Изменения на диске**, сохраните первый снимок и повторите анализ позже. Показания датчиков зависят от оборудования. История дисков и фоновое наблюдение по умолчанию выключены.

| Монитор в трее | Изменения после повторного анализа |
| :-: | :-: |
| [![Виджет монитора](docs/images/tray.png)](docs/images/tray.png) | [![Изменения размеров папок](docs/images/growth-light.png)](docs/images/growth-light.png) |

## Дерево файлов

Откройте **Мои файлы** и раскройте папку по стрелке. Галочка выбирает все доступные файлы в ветке, включая свёрнутые подпапки. Минус означает частичный выбор. При поиске в выбор попадают только совпадения. В «Дубликатах» одинаковые файлы собраны в группы, последняя копия защищена.

| Выбор подпапки | Дубликаты |
| :-: | :-: |
| [![Папки и файлы](docs/images/files-light.png)](docs/images/files-light.png) | [![Группы копий](docs/images/duplicates.png)](docs/images/duplicates.png) |

### Потеряшки

У каждой игры и программы своя ветка. Выберите приложение целиком или раскройте его до отдельного файла. После повторной проверки удаляются выбранные остатки и опустевшие папки приложения. Для личных папок за пределами «Потеряшек» удаляются только выбранные файлы.

В **Мои файлы → Потеряшки** введите имя игры, студии или часть пути. Поиск проверяет вложенные кэши, журналы и дампы в AppData. Во вкладке **Исключённые папки** видно, почему каталог пропущен. Для недавно удалённых приложений можно уменьшить срок с 30 до 7 дней и повторить поиск.

| Что найдено | Почему папка пропущена |
| :-: | :-: |
| [![Примеры файлов](docs/images/remnants.png)](docs/images/remnants.png) | [![Защищённые каталоги](docs/images/excluded-light.png)](docs/images/excluded-light.png) |

Имена EXE, процессы и записи Windows помогают проверить связь с программой. Приложения с другого диска можно пропустить. Ничего не выбрано заранее. [Как устроена проверка](docs/GUIDE.ru.md) · [Сообщить о пропуске](https://github.com/daniilvohromeev/CleanMyWindows/issues/new?template=01-leftovers.yml)

## Настройки

Программа учитывает язык и тему Windows. Можно выбрать русский или английский язык и светлое или тёмное оформление. По умолчанию включены уведомления о выпусках Preview. Для установленной копии доступна автоматическая установка при запуске. Обновления проверяются по подписи Tauri с привязкой к версии.

| Светлая тема | Тёмная тема |
| :-: | :-: |
| ![Стартовый экран](docs/images/home-light.png) | ![Стартовый экран](docs/images/home.png) |

## Попробовать без доступа к файлам

Для демо нужны Node.js 22.12+ и npm. В браузере используются примеры в памяти. Программа не читает диск и не удаляет файлы.

```sh
git clone https://github.com/daniilvohromeev/CleanMyWindows.git
cd CleanMyWindows
npm ci
npm run dev
```

[Сборка под Windows](docs/GUIDE.ru.md#build) · [Тесты и ограничения](docs/AUDIT.md) · [Выпуски](https://github.com/daniilvohromeev/CleanMyWindows/releases) · [Предложить улучшение](https://github.com/daniilvohromeev/CleanMyWindows/issues/new/choose) · [Безопасность](SECURITY.md)
