<p align="center">
  <img src="docs/images/banner.svg" width="100%" alt="CleanMyWindows — очистка диска и управление файлами в Windows">
</p>

<p align="center">
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.3.0"><img alt="Предварительная версия 0.3.0" src="https://img.shields.io/badge/preview-v0.3.0-0067c0?style=flat-square"></a>
  <img alt="Windows 10 и 11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-227ce6?style=flat-square">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-core-d26c43?style=flat-square&amp;logo=rust">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-218e9b?style=flat-square&amp;logo=tauri">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-React-3468a8?style=flat-square&amp;logo=typescript&amp;logoColor=white">
</p>

<p align="center">
  <strong>Найдите, что занимает место. Проверьте каждый путь. Решите, что оставить.</strong>
</p>

<p align="center">
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v0.3.0/CleanMyWindows-Setup-x64.exe"><strong>Скачать установщик</strong></a> &nbsp; · &nbsp;
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v0.3.0/CleanMyWindows-x64.exe">Запустить без установки</a> &nbsp; · &nbsp;
  <a href="#gallery">Галерея</a> &nbsp; · &nbsp;
  <a href="#build">Сборка</a>
</p>

<p align="center">
  <img src="docs/images/tour.webp" width="100%" alt="Анимация щётки, умная проверка, сводка, список файлов и анализ диска">
  <br><sub>Демонстрационные данные · <a href="docs/images/tour.webp">Открыть в полном размере</a> · <a href="docs/images/tour.gif">GIF</a> · <a href="docs/images/home.png">Статичный снимок</a></sub>
</p>

> [!IMPORTANT]
> **Предварительная сборка для Windows x64.** Файлы не подписаны. Сборка прошла кросс-компиляцию на macOS. Запуск на Windows и установка пока не проверены. Перед первым использованием попробуйте перемещение и восстановление на копии файла. Для запуска нужен [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

## Светлая и тёмная темы

В версии **0.3.0** оформление по умолчанию меняется вместе с Windows. В разделе **Настройки → Тема оформления** можно выбрать **Светлая** или **Тёмная**. Выбор сохраняется на этом компьютере. Чтобы вернуть автоматическое переключение, выберите **Как в Windows**.

| Тёмная | Светлая |
| :-: | :-: |
| ![Тёмная тема](docs/images/home.png) | ![Светлая тема](docs/images/home-light.png) |
| ![Сводка на тёмном фоне](docs/images/care.png) | ![Сводка на светлом фоне](docs/images/care-light.png) |
| ![Настройки на тёмном фоне](docs/images/settings.png) | ![Настройки на светлом фоне](docs/images/settings-light.png) |

## Первая проверка

1. Нажмите **Сканировать**. Программа проверит временные данные, кэш браузеров и личные папки. В любой момент проверку можно остановить.
2. Выберите одну из пяти карточек в сводке или нажмите **Смотреть**, чтобы открыть общий список. Отфильтруйте результаты по категории или найдите файл по части пути. Значок папки открывает расположение в Проводнике.
3. Отметьте нужные строки и выберите **В хранилище**. Сверьте пути в окне подтверждения. В общем списке умной проверки массовый выбор затрагивает только временные данные и кэш.
4. Откройте **Хранилище**. Верните нужные файлы или подтвердите окончательное удаление. Место на диске освобождается только после удаления.

<a id="gallery"></a>
## Внутри приложения

Во время проверки боковое меню сворачивается до значков, а на карточках появляются результаты каждого раздела. Кнопка **К сводке** возвращает к ним без повторного сканирования. Движение щётки, переходы и анимацию чисел можно отключить в настройках.

<details>
<summary><b>Стартовые экраны отдельных модулей</b></summary>

| Очистка | Приватность |
| :-: | :-: |
| ![Начало очистки](docs/images/cleanStart.png) | ![Проверка кэша](docs/images/privacyStart.png) |
| Мои файлы | Анализ диска |
| ![Поиск дубликатов](docs/images/filesStart.png) | ![Анализ папок](docs/images/spaceStart.png) |

</details>


<table>
<tr>
<td width="50%" valign="top"><a href="docs/images/review.png"><img src="docs/images/review.png" alt="Результаты умной проверки"></a><br><b>Умная проверка</b><br>Сводка и общий список с поиском по пути.</td>
<td width="50%" valign="top"><a href="docs/images/space.png"><img src="docs/images/space.png" alt="Диаграмма личных папок"></a><br><b>Анализ диска</b><br>Нажмите на сектор, чтобы увидеть файлы папки.</td>
</tr>
<tr>
<td valign="top"><a href="docs/images/clean.png"><img src="docs/images/clean.png" alt="Очистка"></a><br><b>Очистка</b><br>Temp, дампы сбоев и кэш DirectX с порогом по возрасту.</td>
<td valign="top"><a href="docs/images/privacy.png"><img src="docs/images/privacy.png" alt="Приватность"></a><br><b>Приватность</b><br>Кэш Chrome, Edge, Brave и Firefox. История, cookies и пароли не затрагиваются.</td>
</tr>
<tr>
<td valign="top"><a href="docs/images/speed.png"><img src="docs/images/speed.png" alt="Производительность"></a><br><b>Быстродействие</b><br>Снимок нагрузки, процессы по объёму памяти, автозагрузка и сброс кэша DNS.</td>
<td valign="top"><a href="docs/images/apps.png"><img src="docs/images/apps.png" alt="Установленные программы"></a><br><b>Приложения</b><br>Поиск по имени и издателю. Удаление и обновления открываются в системных инструментах.</td>
</tr>
<tr>
<td valign="top"><a href="docs/images/files.png"><img src="docs/images/files.png" alt="Мои файлы"></a><br><b>Мои файлы</b><br>Дубликаты по размеру и SHA-256, файлы от 100 МБ и файлы без изменений более 180 дней.</td>
<td valign="top"><a href="docs/images/vault.png"><img src="docs/images/vault.png" alt="Хранилище"></a><br><b>Хранилище</b><br>Пути, размер и дата перемещения. Восстановление не перезаписывает существующий файл.</td>
</tr>
</table>

<details>
<summary><b>Ещё три экрана и подтверждение операции</b></summary>

| [Мои инструменты](docs/images/tools.png) | [Настройки](docs/images/settings.png) |
| :-: | :-: |
| ![Избранные действия](docs/images/tools.png) | ![Параметры проверки](docs/images/settings.png) |
| [История](docs/images/history.png) | [Подтверждение](docs/images/confirm.png) |
| ![Журнал проверок](docs/images/history.png) | ![Проверка путей](docs/images/confirm.png) |

</details>

## Где остаются файлы

Проверка выполняется локально. Интерфейс отправляет Rust идентификаторы выбранных записей. Перед перемещением ядро повторно проверяет путь, размер и время изменения. При выборе всех найденных копий оно оставляет одну. Закройте браузеры и программы, чьи временные данные собираетесь переместить.

- **Хранилище** находится в `%LOCALAPPDATA%\CleanMyWindows.vault`. Для каждой записи сохраняются файл `content` и описание пути `item.json`. Они остаются на диске после удаления программы. Перед удалением приложения верните нужные файлы.
- **Восстановление** требует существующей исходной папки, свободного имени и поддержки жёстких ссылок. Файл с другого тома может быть пропущен. При ошибке проверьте хранилище и исходную папку.
- **Окончательное удаление** обходит корзину Windows. Хранилище не заменяет резервное копирование.
- **Границы проверки** — до 100 000 найденных записей, шесть стандартных личных папок и заданные каталоги кэша. Диаграмма показывает проверенные личные папки. Ссылки, точки повторной обработки, отдельные облачные файлы и каталоги зависимостей пропускаются. Для Chromium проверяется профиль Default.
- **Системная сводка** использует Windows PowerShell, CIM и реестр. Размер программы может отсутствовать. Автозагрузка, удаление приложений и обновления управляются средствами Windows. Антивируса в проекте нет.

<a id="build"></a>
## Сборка из исходников

Понадобятся [инструменты Tauri для Windows](https://v2.tauri.app/start/prerequisites/), Rust stable с MSVC, Visual Studio Build Tools с C++, Windows SDK, WebView2 и Node.js 22.12+ с npm.

```powershell
git clone https://github.com/daniilvohromeev/CleanMyWindows.git
cd CleanMyWindows
npm ci
npm run tauri dev
```

| Команда | Результат |
| --- | --- |
| `npm run dev` | Демо в браузере на 127.0.0.1:1420 с данными в памяти |
| `npm run build` | Проверка TypeScript и сборка интерфейса |
| `cargo test --manifest-path src-tauri/Cargo.toml --lib` | Файловые тесты во временных каталогах |
| `npm run tauri build` | Приложение и NSIS в `src-tauri/target/release/bundle/nsis/` |

Для публикации 0.3.0 использован [отдельный сценарий NSIS](packaging/portable.nsi), который упаковывает готовый `CleanMyWindows-x64.exe` из родительской папки. [Шаблон Windows CI](docs/windows.yml.example) хранится в документации и не запускается автоматически.

## Карта проекта

| Слой | Исходники |
| --- | --- |
| Сканирование, сравнение и хранилище | [lib.rs](src-tauri/src/lib.rs) |
| Команды Tauri и доступ к Windows | [main.rs](src-tauri/src/main.rs) · [system.ps1](src-tauri/src/system.ps1) |
| Экраны и обмен данными | [main.tsx](src/main.tsx) · [api.ts](src/api.ts) |
| Иллюстрация и движение | [Scene.tsx](src/Scene.tsx) · [style.css](src/style.css) |

<p align="center"><sub>CleanMyWindows · Независимый проект для Windows · Rust + Tauri</sub></p>
