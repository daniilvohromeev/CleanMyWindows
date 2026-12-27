<p align="center">
  <img src="docs/images/banner.svg" width="100%" alt="CleanMyWindows — очистка диска и управление файлами в Windows">
</p>

<p align="center">
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.6.1"><img alt="Предварительная версия 0.6.1" src="https://img.shields.io/badge/preview-v0.6.1-0067c0?style=flat-square"></a>
  <img alt="Windows 10 и 11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-227ce6?style=flat-square">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-core-d26c43?style=flat-square&amp;logo=rust">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-218e9b?style=flat-square&amp;logo=tauri">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-React-3468a8?style=flat-square&amp;logo=typescript&amp;logoColor=white">
</p>

<p align="center">
  <strong>Найдите, что занимает место. Проверьте каждый путь. Решите, что оставить.</strong>
</p>

<p align="center">
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v0.6.1/CleanMyWindows-Setup-x64.exe"><strong>Скачать установщик</strong></a> &nbsp; · &nbsp;
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v0.6.1/CleanMyWindows-x64.exe">Запустить без установки</a> &nbsp; · &nbsp;
  <a href="#gallery">Галерея</a> &nbsp; · &nbsp;
  <a href="#build">Сборка</a>
</p>

<p align="center">
  <img src="docs/images/tour.webp" width="100%" alt="Анимация щётки, умная проверка, сводка, список файлов и анализ диска">
  <br><sub>Демонстрационные данные · <a href="docs/images/tour.webp">Открыть в полном размере</a> · <a href="docs/images/tour.gif">GIF</a> · <a href="docs/images/home.png">Статичный снимок</a></sub>
</p>

> [!IMPORTANT]
> **Предварительная сборка для Windows x64.** Файлы не подписаны. Сборка прошла кросс-компиляцию на macOS. Запуск на Windows и установка пока не проверены. **Очистка удаляет выбранные файлы без корзины после подтверждения.** Для первого запуска используйте тестовые данные. Для запуска нужен [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

## Карта папок и файлов

В **Анализе диска** откройте карту системного тома. В **Моих файлах** нажмите **Карта файлов** до сканирования или **Карта** в результатах. Размер круга зависит от объёма данных. Мелкие объекты увеличены до минимального размера, чтобы по ним можно было нажать. Точные значения видны в списке.

![Переходы по пузырькам от корня тома к вложенным папкам](docs/images/map.webp)

- Наведите мышь на круг или строку. Круг и строка подсветятся одновременно. У маленьких кругов остаётся только иконка. На панели под картой видны название, размер и доля объекта.
- Нажмите на папку, чтобы приблизить её и перейти внутрь. На уровень выше можно вернуться кнопкой со стрелкой, клавишей Backspace или двойным щелчком по пустому месту. Стрелки влево и вправо ведут по истории переходов.
- В каждой группе показано до 14 отдельных объектов. Выберите **Остальные**, чтобы раскрыть следующую группу, или воспользуйтесь поиском внутри папки.
- В личных папках можно отметить отдельные файлы и вернуться к списку с тем же выбором. Для удаления требуется подтверждение. Общая карта диска доступна только для просмотра.

| Системный том | Личные папки |
| :-: | :-: |
| ![Диск Windows](docs/images/space.png) | ![Мои файлы](docs/images/personal-map-light.png) |

| Плотная раскладка | Подсказка при наведении |
| :-: | :-: |
| ![Круги с зазорами](docs/images/dense-map.png) | ![Имя и размер под картой](docs/images/lens-preview-light.png) |

## Быстродействие

| Автозагрузка | Диспетчер задач |
| :-: | :-: |
| ![Личные записи входа](docs/images/startup-light.png) | ![Процессы и нагрузка](docs/images/tasks.png) |

Отключайте и возвращайте личные записи запуска или удаляйте их без удаления самой программы. Общие и защищённые записи доступны только для просмотра. Встроенный список процессов обновляется каждые три секунды. Поиск работает по имени и PID. Кнопка «Закрыть» отправляет запрос окнам приложения, позволяя ему предложить сохранение.

## Очистка и удаление программ

**Вкладка «Приложения» → «Удалить»** открывает список найденных папок и записей реестра. Разверните группы, проверьте пути и снимите отметки с данных, которые хотите оставить. Среди них могут быть профили и настройки. После подтверждения откроется деинсталлятор или список программ Windows. В последнем случае завершите удаление и нажмите **Проверить удаление**. CleanMyWindows приступит к очистке только после исчезновения регистрации программы.

| Реестр | Другие связи |
| :-: | :-: |
| ![Регистрации и ключи](docs/images/registry-light.png) | ![Ярлыки и задания](docs/images/links.png) |

| Связанные данные | Выделение дубликатов |
| :-: | :-: |
| ![Удаление приложения](docs/images/uninstall.png) | ![Выбранная строка](docs/images/duplicates-light.png) |

[Аудит интерфейса, сравнение модулей и ограничения](docs/AUDIT.md)

## Светлая и тёмная темы

Оформление по умолчанию меняется вместе с Windows. В разделе **Настройки → Тема оформления** можно выбрать **Светлая** или **Тёмная**. Выбор сохраняется на этом компьютере. Чтобы вернуть автоматическое переключение, выберите **Как в Windows**.

| Тёмная | Светлая |
| :-: | :-: |
| ![Тёмная тема](docs/images/home.png) | ![Светлая тема](docs/images/home-light.png) |
| ![Сводка на тёмном фоне](docs/images/care.png) | ![Сводка на светлом фоне](docs/images/care-light.png) |
| ![Настройки на тёмном фоне](docs/images/settings.png) | ![Настройки на светлом фоне](docs/images/settings-light.png) |

## Первая проверка

1. Нажмите **Сканировать**. Программа проверит временные данные, кэш браузеров и личные папки. В любой момент проверку можно остановить.
2. Выберите одну из пяти карточек в сводке или нажмите **Смотреть**, чтобы открыть общий список. Отфильтруйте результаты по категории или найдите файл по части пути. Значок папки открывает расположение в Проводнике.
3. Отметьте нужные строки и нажмите **Удалить**. В общем списке умной проверки массовый выбор затрагивает временные данные и кэш. В группе дубликатов одна копия останется.
4. Сверьте все пути, включая файлы из других фильтров. Нажмите **Удалить навсегда**. Восстановление через приложение или корзину невозможно.

<a id="gallery"></a>
## Внутри приложения

Во время проверки боковое меню сворачивается до значков, а на карточках появляются результаты каждого раздела. Кнопка **К сводке** возвращает к ним без повторного сканирования. Движение щётки, переходы и анимацию чисел можно отключить в настройках.

<details>
<summary><b>Стартовые экраны отдельных модулей</b></summary>

| Очистка | Приватность |
| :-: | :-: |
| ![Начало очистки](docs/images/cleanStart.png) | ![Проверка кэша](docs/images/privacyStart.png) |
| Мои файлы | Потеряшки |
| ![Поиск дубликатов](docs/images/filesStart.png) | ![Потеряшки](docs/images/remnants.png) |

</details>


<table>
<tr>
<td width="50%" valign="top"><a href="docs/images/review.png"><img src="docs/images/review.png" alt="Результаты умной проверки"></a><br><b>Умная проверка</b><br>Сводка и общий список с поиском по пути.</td>
<td width="50%" valign="top"><a href="docs/images/space.png"><img src="docs/images/space.png" alt="Карта системного тома"></a><br><b>Анализ диска</b><br>Нажмите на пузырёк папки, чтобы увидеть её содержимое.</td>
</tr>
<tr>
<td valign="top"><a href="docs/images/clean.png"><img src="docs/images/clean.png" alt="Очистка"></a><br><b>Очистка</b><br>Temp, дампы сбоев и кэш DirectX с порогом по возрасту.</td>
<td valign="top"><a href="docs/images/privacy.png"><img src="docs/images/privacy.png" alt="Приватность"></a><br><b>Приватность</b><br>Кэш Chrome, Edge, Brave и Firefox. История, cookies и пароли не затрагиваются.</td>
</tr>
<tr>
<td valign="top"><a href="docs/images/speed.png"><img src="docs/images/speed.png" alt="Производительность"></a><br><b>Быстродействие</b><br>Снимок нагрузки, процессы по объёму памяти, автозагрузка и сброс кэша DNS.</td>
<td valign="top"><a href="docs/images/apps.png"><img src="docs/images/apps.png" alt="Установленные программы"></a><br><b>Приложения</b><br>Поиск по имени и издателю. Перед удалением можно посмотреть состав связанных папок и ключей.</td>
</tr>
<tr>
<td valign="top"><a href="docs/images/files.png"><img src="docs/images/files.png" alt="Мои файлы"></a><br><b>Мои файлы</b><br>Дубликаты по размеру и SHA-256, файлы от 100 МБ и файлы без изменений более 180 дней.</td>
<td valign="top"><a href="docs/images/cloud.png"><img src="docs/images/cloud.png" alt="OneDrive"></a><br><b>Облако</b><br>Просмотр локальных копий OneDrive и перевод в режим «Только в облаке».</td>
</tr>
<tr>
<td valign="top"><a href="docs/images/assistant.png"><img src="docs/images/assistant.png" alt="Рекомендации"></a><br><b>Помощник</b><br>Рекомендации по результатам проверки.</td>
<td valign="top"><a href="docs/images/menu-light.png"><img src="docs/images/menu-light.png" alt="Выбор темы"></a><br><b>Меню</b><br>Мышь или клавиатура, единое оформление в обеих темах.</td>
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

## Что происходит с данными

Проверка выполняется локально. Интерфейс отправляет Rust идентификаторы выбранных записей. Перед удалением ядро повторно проверяет путь, размер и время изменения. Закройте браузеры и программы, чьи временные данные собираетесь очистить.

- **Предыдущие версии.** Если остались записи в `%LOCALAPPDATA%\CleanMyWindows.vault`, в настройках появится пункт «Файлы из прошлых версий». Можно восстановить файлы или удалить их вручную. Новые файлы туда не перемещаются.
- **Программы.** Проверяются стандартные папки, путь установки, HKCU и HKLM, автозагрузка, зарегистрированные команды открытия, ярлыки, службы и задания. Системные и общие данные не очищаются по одному совпадению имени. Неподтверждённые, изменённые и занятые файлы могут остаться. Штатный деинсталлятор действует независимо от выбора групп. [Подробности проверки](docs/AUDIT.md).
- **Облако.** Режим «Только в облаке» использует [OneDrive Files On-Demand](https://learn.microsoft.com/en-us/onedrive/files-on-demand-windows). Дождитесь завершения синхронизации. Закреплённые файлы не предлагаются.
- **Лимиты.** Быстрая проверка ищет до 100 000 файлов. У полной карты тома такого лимита нет. Она не читает содержимое файлов, пропускает недоступные объекты, ссылки и точки повторной обработки. Логическая сумма файлов может отличаться от показаний Windows из-за жёстких ссылок, сжатия, разреженных файлов и служебных данных тома.
- **История установок.** Для поиска остатков локально сохраняются хеши названий ранее обнаруженных программ в `%LOCALAPPDATA%\CleanMyWindows\observed-products.json`. Удаление файла сбрасывает эту историю. Журнал действий в приложении хранится отдельно.
- **Проверка Windows.** Используются системные API, Windows PowerShell, CIM и реестр. Для части операций требуются соответствующие права. Поддержка облака ограничена OneDrive. Антивируса нет.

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
| `npm run test:ui` | Проверка интерфейса на демоданных после `npx playwright install chromium` |
| `npm run build` | Проверка TypeScript и сборка интерфейса |
| `cargo test --manifest-path src-tauri/Cargo.toml --lib` | Файловые тесты во временных каталогах |
| `npm run tauri build` | Приложение и NSIS в `src-tauri/target/release/bundle/nsis/` |

Для публикации 0.6.1 использован [отдельный сценарий NSIS](packaging/portable.nsi), который упаковывает готовый `CleanMyWindows-x64.exe` из родительской папки. [Шаблон Windows CI](docs/windows.yml.example) хранится в документации и не запускается автоматически.

## Карта проекта

| Слой | Исходники |
| --- | --- |
| Карта папок и переходы | [Lens.tsx](src/Lens.tsx) · [lensModel.ts](src/lensModel.ts) |
| Карта диска и потеряшки | [disk.rs](src-tauri/src/disk.rs) · [remnants.rs](src-tauri/src/remnants.rs) |
| Автозагрузка и процессы | [startup.rs](src-tauri/src/startup.rs) · [tasks.rs](src-tauri/src/tasks.rs) |
| Связи программы | [platform.rs](src-tauri/src/removal/platform.rs) · [links.ps1](src-tauri/src/removal/links.ps1) |
| Сканирование, сравнение и удаление | [lib.rs](src-tauri/src/lib.rs) |
| Удаление приложений и OneDrive | [removal.rs](src-tauri/src/removal.rs) · [cloud.rs](src-tauri/src/cloud.rs) |
| Команды Tauri и доступ к Windows | [main.rs](src-tauri/src/main.rs) · [system.ps1](src-tauri/src/system.ps1) |
| Экраны и обмен данными | [main.tsx](src/main.tsx) · [api.ts](src/api.ts) |
| Иллюстрация и движение | [Scene.tsx](src/Scene.tsx) · [style.css](src/style.css) |

<p align="center"><sub>CleanMyWindows · Независимый проект для Windows · Rust + Tauri</sub></p>
