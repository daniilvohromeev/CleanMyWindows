<p align="center"><b>Русский</b> &nbsp;&nbsp;&nbsp; <a href="README.en.md">English</a></p>

<p align="center">
  <img src="docs/images/banner.svg" width="100%" alt="CleanMyWindows. Очистка диска и управление файлами в Windows">
</p>

<p align="center">
  <b>Посмотрите, что занимает место на диске, и проверьте каждый файл перед удалением.</b>
</p>

<p align="center">
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.5.0"><b>Скачать 1.5.0 Preview</b></a> &nbsp;&nbsp;&nbsp;
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.0.0">Стабильная 1.0.0</a> &nbsp;&nbsp;&nbsp;
  <a href="docs/GUIDE.ru.md">Руководство</a> &nbsp;&nbsp;&nbsp;
  <a href="docs/GUIDE.ru.md#gallery">Галерея</a> &nbsp;&nbsp;&nbsp;
  <a href="CHANGELOG.md">Что нового</a>
</p>

<p align="center">
  <img src="docs/images/tour.webp" width="100%" alt="Умная проверка, просмотр файлов, выполнение плана и итог очистки">
  <br><sub>Запись приложения на демонстрационных данных &nbsp;&nbsp; <a href="docs/images/tour.webp">WebP 1800 × 1350</a> &nbsp;&nbsp; <a href="docs/images/tour.gif">GIF</a> &nbsp;&nbsp; <a href="docs/images/home-light.png">Светлая тема</a></sub>
</p>

**[Попробовать без установки](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Preview.html)** &nbsp;&nbsp; [Что изменилось за 25 секунд](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-1.5.0.mp4)

Скачайте HTML и откройте его в браузере. Демо показывает проверку на примере вымышленного компьютера. Можно открыть результаты и выполнить план. Сеть и доступ к вашим файлам не нужны.

## Установка

CleanMyWindows написан на Rust и Tauri 2 для Windows 10 и 11 x64. Для графического интерфейса нужен [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Язык и тема следуют настройкам Windows. Их можно изменить в приложении.

| Версия 1.5.0 Preview | Что входит |
| --- | --- |
| [Установщик](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Setup-x64.exe) | Приложение и терминал в профиле пользователя |
| [Переносимая версия](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-x64.exe) | Графический интерфейс без установки |
| [Командная строка](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-CLI-x64.exe) | [Отдельный терминал](docs/CLI.md) без WebView2, обзор и отчёты JSON |

**Локальная очистка удаляет выбранные файлы без корзины.** Для первого запуска используйте тестовые данные. EXE пока без подписи Windows Authenticode. [Сверьте SHA-256](SECURITY.md) с [контрольными суммами выпуска](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/SHA256SUMS.txt). Автообновления проверяют подпись Tauri и номер версии.

Это предварительный выпуск. Сборку проверяли в Chromium и CrossOver. Проверка на Windows с WebView2 и подключёнными аккаунтами остаётся открытой. [Результаты тестов](docs/AUDIT.md). Канал по умолчанию остаётся стабильным. Чтобы перейти с 1.0.0, откройте **Настройки → Обновления**, выберите **Preview** и нажмите **Проверить**.

## Светлая и тёмная темы

В **Настройках → Интерфейс** выберите одну из шести тем. На каждой миниатюре слева показан светлый вариант, справа тёмный. Режим выбирается отдельно в **Теме оформления**. Если оставить **Как в Windows**, приложение и монитор в трее переключатся вместе с системой.

[![Windows Blue, Aurora, Ocean, Nordic, Forest и Sunset. В каждой паре слева светлая версия, справа тёмная](docs/images/themes.webp)](docs/ASSETS.md#themes)

[Открыть выбор тем в демо](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Themes.html) &nbsp;&nbsp; [Сравнить миниатюры](docs/images/theme-choices-dark.png)

## Анализ диска

Откройте весь том или отдельную папку. Чем крупнее круг, тем больше места занимает объект. Наведите указатель, чтобы узнать имя и точный размер. Нажмите на папку, чтобы перейти внутрь. Правый клик и **Shift + F10** открывают меню. Для проверки нескольких веток отметьте их в списке.

![Переходы по карте диска, от системного тома до вложенных папок](docs/images/map.webp)

Нажмите **Esc**, чтобы остановить проверку и продолжить просмотр. Если содержимое изменилось, приложение обновит выбранную папку. Изменения после подтверждения требуют повторной сверки. При новом анализе того же диска программа вернётся в открытую папку или в ближайшую сохранившуюся. [Открыть демо карты](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Disk.html)

Размер по файлам и реальное изменение свободного места могут отличаться. Перед удалением программа повторно проверяет выбранные пути. [Как устроен обход диска](docs/DISK-BENCHMARK.md).

## Файлы, которые можно проверить по отдельности

| Дубликаты | Остатки удалённых приложений |
| --- | --- |
| [![Выбор сохраняемой копии в светлой теме](docs/images/duplicates-light.png)](docs/images/duplicates-light.png) | [![Ветки данных удалённой игры в тёмной теме](docs/images/remnants.png)](docs/images/remnants.png) |

В **Дубликатах** синим щитом закрепите копию, которую нужно оставить. В **Потеряшках** раскройте папку игры или программы и выберите нужные ветки. Совпадение имени или отсутствие EXE само по себе не доказывает, что файл лишний. У пропущенных объектов можно проверить причину. [Сообщить о неверной находке](https://github.com/daniilvohromeev/CleanMyWindows/issues/new?template=01-leftovers.yml).

## Удаление приложений

Список продолжается при прокрутке. Отмеченные программы и положение на экране сохраняются. [Прокрутить 161 программу в демо](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Lists.html)

Нажмите **Удалить** рядом с программой. Проверьте найденные папки, ярлыки и ключи реестра. После подтверждения CleanMyWindows запускает фоновое удаление, проверяет регистрацию программы и убирает отмеченные остатки. В отчёте видно, что осталось и почему.

| Выбор связанных данных | Реестр |
| --- | --- |
| [![Приложение и его файлы](docs/images/uninstall.png)](docs/images/uninstall.png) | [![Записи реестра в светлой теме](docs/images/registry-light.png)](docs/images/registry-light.png) |

Если у программы нет проверенного способа фонового удаления, CleanMyWindows сообщит об этом и сохранит данные. Для некоторых операций Windows запросит права администратора. [Что удаляется автоматически](docs/GUIDE.ru.md#uninstall).

## От сканирования до результата

[Активный раздел](docs/images/scan-light.png) становится крупнее. Можно переключиться на другую задачу. В боковом меню виден ход проверки. Светлая точка показывает, где есть результаты, а галочка отмечает [выполненное действие](docs/images/receipt.png).

| Раздел | Возможности |
| --- | --- |
| [Умная проверка](docs/images/care-light.png) | Выбрать источники, проверить охват, снять отметки и вернуться к тому же плану |
| [Очистка](docs/images/clean.png) | Разобрать кэши, временные файлы и журналы по [правилам приложения](docs/RULES.md) |
| [Обновления](docs/images/system-updates.png) | Проверять Windows, Microsoft Store и WinGet, выбирать конкретное обновление и следить за результатом |
| [Память устройства](docs/images/device-storage-light.png) | Сравнить диски и перейти к очистке временных файлов, миниатюр или корзины |
| [Приватность](docs/images/permissions.png) | Отозвать доступ у поддерживаемого приложения или забыть [сеть Wi-Fi](docs/images/wifi-light.png) |
| [Быстродействие](docs/images/launch-filters.png) | Управлять личной автозагрузкой, открыть встроенный диспетчер задач и посмотреть зависимости служб |
| [Монитор в трее](docs/images/tray.png) | Следить за нагрузкой и местом на диске, открыть подробности показателя или начать проверку |
| [История](docs/images/monthly.png) | Сравнить месяцы, увидеть результаты операций и [изменения папок](docs/images/growth.png) |

| Выбор источников | Связанные данные приложения |
| --- | --- |
| [![Настройка проверки браузерных профилей](docs/images/scan-options.png)](docs/images/scan-options.png) | [![Папки и записи перед удалением программы](docs/images/uninstall-light.png)](docs/images/uninstall-light.png) |

## Дополнительные подключения

Локальные проверки работают без регистрации. Для [OneDrive, Google Drive, Dropbox и Gmail через интернет](docs/ONLINE.md) потребуется собственный OAuth-клиент. Удаление облачного оригинала запрашивается отдельно и затрагивает синхронизированные устройства. Команда **Только в облаке** освобождает подтверждённую локальную копию OneDrive. В Gmail архив и корзина имеют разные результаты.

| Локальные папки синхронизации | Письма одного отправителя |
| --- | --- |
| [![Выбор профиля и корня синхронизации](docs/images/cloud-accounts.png)](docs/images/cloud-accounts.png) | [![Выбор сообщений Gmail по группам](docs/images/mail-sender.png)](docs/images/mail-sender.png) |

[Browser Care для Chrome и Edge](docs/BROWSER-CARE.md) загружается по желанию. Можно проверить дубликаты вкладок, приостановить неактивные страницы и выборочно очистить данные сайтов. Перед очисткой проверьте синхронизацию профиля.

## Запуск демоверсии

Для проекта нужны Node.js 22.18 или новее и npm. Деморежим использует [тестовые данные](src/preview.ts), которые не связаны с файлами на компьютере.

```sh
npm ci
npm run dev
```

Откройте [локальное приложение](http://127.0.0.1:1420/). [Сборка для Windows](docs/GUIDE.ru.md#build) &nbsp;&nbsp; [Разработка и тесты](CONTRIBUTING.md) &nbsp;&nbsp; [Проверка 243 пунктов](docs/FEATURES.md) &nbsp;&nbsp; [Дизайн](design-qa.md) &nbsp;&nbsp; [Безопасность](SECURITY.md)
