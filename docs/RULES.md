# Правила очистки 2026.12.2

[Исходный каталог](../src/rules.json) содержит 42 схемы расположения кэша, журналов и временных файлов. Одно приложение может иметь несколько схем. Номер схемы описывает структуру папок. Совместимость с каждой версией программы не подтверждена.

В этой версии каталог встроен в интерфейс и Rust. Изменения поставляются вместе с новой сборкой. Отдельная загрузка правил из сети не выполняется. Карта, выбор личных файлов и поиск остатков используют отдельные проверки.

## Как кандидат попадает в план

1. Для каждого включённого источника [сканер](../src-tauri/src/cleanup.rs) находит корень в текущем профиле. У браузеров проверяются поддерживаемые папки профилей. Для неподдерживаемой схемы в обзоре указывается причина пропуска.
2. Сканер проверяет тип данных, возраст, исключения и защищённые имена. Имя файла за пределами известного расположения само по себе не подтверждает связь с программой.
3. При наличии владельца проверяются процессы. При недоступной проверке или запущенной программе очистка её данных блокируется. Правила журналов выделяют только распознаваемые архивные имена.
4. [Перед изменением](../src-tauri/src/lib.rs) список сверяется со снимком. Путь, который изменился или попал под [действующее исключение](../src-tauri/src/protection.rs), нужно проверить заново.

## Состав выпуска

`local` означает `%LOCALAPPDATA%`, `roaming` означает `%APPDATA%`. У Chromium и Firefox между корнем и кэшем находится выбранный профиль. В каталоге есть полные списки защищённых соседних папок и справочные ссылки.

| Программа | Основание | Корень | Разрешённые области | Владелец |
| --- | --- | --- | --- | --- |
| Visual Studio Code | electron | `roaming/Code` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `Code.exe` |
| Cursor | electron | `roaming/Cursor` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `Cursor.exe` |
| VS Code Insiders | electron | `roaming/Code - Insiders` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `Code - Insiders.exe` |
| Windsurf | electron | `roaming/Windsurf` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `Windsurf.exe` |
| Claude | electron | `roaming/Claude` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `Claude.exe` |
| Discord | electron | `roaming/discord` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `Discord.exe` |
| Slack | electron | `roaming/Slack` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `slack.exe` |
| Notion | electron | `roaming/Notion` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `Notion.exe` |
| Postman | electron | `roaming/Postman` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `Postman.exe` |
| Figma | electron | `roaming/Figma` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `Figma.exe` |
| Obsidian | electron | `roaming/obsidian` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `Obsidian.exe` |
| Signal | electron | `roaming/Signal` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `Signal.exe` |
| Discord PTB | electron | `roaming/discordptb` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `DiscordPTB.exe` |
| Discord Canary | electron | `roaming/discordcanary` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `DiscordCanary.exe` |
| VSCodium | electron | `roaming/VSCodium` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `CachedData` | `VSCodium.exe` |
| Google Chrome | chromium | `local/Google/Chrome/User Data` | `Cache`, `Code Cache`, `GPUCache` | `chrome.exe` |
| Microsoft Edge | chromium | `local/Microsoft/Edge/User Data` | `Cache`, `Code Cache`, `GPUCache` | `msedge.exe` |
| Brave | chromium | `local/BraveSoftware/Brave-Browser/User Data` | `Cache`, `Code Cache`, `GPUCache` | `brave.exe` |
| Vivaldi | chromium | `local/Vivaldi/User Data` | `Cache`, `Code Cache`, `GPUCache` | `vivaldi.exe` |
| Chrome Beta | chromium | `local/Google/Chrome Beta/User Data` | `Cache`, `Code Cache`, `GPUCache` | `chrome.exe` |
| Edge Beta | chromium | `local/Microsoft/Edge Beta/User Data` | `Cache`, `Code Cache`, `GPUCache` | `msedge.exe` |
| Mozilla Firefox | mozilla | `local/Mozilla/Firefox/Profiles` | `cache2` | `firefox.exe` |
| Opera Stable | opera | `local/Opera Software/Opera Stable` | `Cache` | `opera.exe` |
| Opera GX Stable | opera | `local/Opera Software/Opera GX Stable` | `Cache` | `opera.exe` |
| Windows | windows | `local/Temp` | Сам каталог | Системная область |
| Windows Error Reporting | windows | `local/CrashDumps` | Сам каталог | Системная область |
| Windows Error Reporting | windows | `local/Microsoft/Windows/WER/ReportArchive` | Сам каталог | Системная область |
| DirectX | windows | `local/D3DSCache` | Сам каталог | Системная область |
| NVIDIA | windows | `local/NVIDIA/DXCache` | Сам каталог | Системная область |
| NVIDIA | windows | `local/NVIDIA/GLCache` | Сам каталог | Системная область |
| AMD | windows | `local/AMD/DxCache` | Сам каталог | Системная область |
| LM Studio | electron | `roaming/LM Studio` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache` | `LM Studio.exe` |
| Cherry Studio | electron | `roaming/CherryStudio` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache` | `Cherry Studio.exe` |
| GitHub Copilot | electron | `roaming/GitHub Copilot` | `Cache`, `Code Cache`, `GPUCache`, `DawnCache` | `GitHubCopilot.exe` |
| Visual Studio Code | logs | `roaming/Code` | `logs` | `Code.exe` |
| Cursor | logs | `roaming/Cursor` | `logs` | `Cursor.exe` |
| Windsurf | logs | `roaming/Windsurf` | `logs` | `Windsurf.exe` |
| Claude | logs | `roaming/Claude` | `logs` | `Claude.exe` |
| Discord | logs | `roaming/discord` | `logs` | `Discord.exe` |
| Slack | logs | `roaming/Slack` | `logs` | `slack.exe` |
| Postman | logs | `roaming/Postman` | `logs` | `Postman.exe` |
| LM Studio | logs | `roaming/LM Studio` | `logs` | `LM Studio.exe` |

## Как проверить изменение

Для каждого нового расположения нужны тесты на подходящий файл, защищённое содержимое, занятый профиль и подмену после просмотра. Временная тестовая папка должна находиться отдельно от настоящего профиля. При изменении структуры обновите версию каталога и соответствующие тесты.

```sh
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib cleanup::tests
```
