# Обновления Windows x64

Клиент читает [канал Preview](../updates/preview.json) или [стабильный канал](../updates/stable.json) из ветки main. С версии 1.0.0 по умолчанию используется стабильный канал. Сохранённый выбор пользователя имеет приоритет. Клиент предлагает только более новую версию. Канал Preview должен получать и стабильные выпуски, когда они новее опубликованной предварительной сборки.

Приложение использует [Tauri Updater](https://v2.tauri.app/plugin/updater/). Проверка подписи требует совпадения номера версии в подписанном комментарии и в описании выпуска. WebView передаёт канал, разрешение на проверку при скрытом окне и параметры подтверждения. Адрес пакета и ключ проверяет Rust. Загрузка ограничена именем установщика и адресом выпуска этого проекта. Перед запуском проверка повторяется. Эта подпись не заменяет Windows Authenticode.

Установка из приложения проходит в фоне в текущем профиле. Установщик получает `/S` и `/UPDATE`. Для обычной установки по-прежнему можно открыть EXE вручную. [Режимы установки Tauri](https://v2.tauri.app/plugin/updater/).

## Подготовка выпуска

1. Согласуйте версию в package.json, package-lock.json, Cargo.toml, Cargo.lock, tauri.conf.json, portable.nsi, browser-care/manifest.json и ссылках README.md и README.en.md. Окно приложения берёт версию из package.json. Добавьте дату и два коротких описания в [packaging/changes.json](../packaging/changes.json). Описание выпуска необязательно. Для канала Preview используйте номер выше предыдущего выпуска.
2. После npm ci выполните .\packaging\windows.ps1 в PowerShell на Windows x64 с Rust MSVC и NSIS в PATH. Сценарий собирает интерфейс и обе программы, проверяет CLI на временных файлах и создаёт установщик через portable.nsi. В родительском каталоге появятся CleanMyWindows-x64.exe, CleanMyWindows-CLI-x64.exe, CleanMyWindows-Setup-x64.exe и SHA256SUMS.txt. Закройте обе программы перед обновлением.
3. При обычной установке сценарий проверяет [регистрацию WebView2](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution) и при необходимости предлагает открыть страницу загрузки Microsoft. Установка WebView2 остаётся отдельным действием. Подпишите окончательный установщик ключом, соответствующим открытому ключу в tauri.conf.json. В PowerShell из корня проекта выполните следующие команды.

```powershell
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
npm run tauri -- signer sign --private-key-path "$HOME/.tauri/cleanmywindows.key" --app-version $version ../CleanMyWindows-Setup-x64.exe
node packaging/feed.mjs preview
Get-FileHash ../CleanMyWindows*.exe -Algorithm SHA256
```

4. Проверьте подпись пакета, опубликуйте файлы EXE, подпись, SHA256SUMS.txt и latest.json в GitHub Releases с тегом `v<версия>`. Затем опубликуйте соответствующий JSON в каталоге updates ветки main. Для стабильного выпуска выполните также `node packaging/feed.mjs stable`. Проверьте доступность файлов без авторизации.
5. Проверьте получение обновления предыдущей установленной версией. Приложение передаёт флаг /UPDATE установщику. Он размещает новую сборку рядом со старой, ожидает освобождения EXE, заменяет его и запускает установленную копию.

Закрытый ключ хранится за пределами проекта. Сохраните защищённую резервную копию отдельно от рабочего компьютера. При утрате ключа прежние клиенты не смогут принять сборку с другой подписью автоматически.
