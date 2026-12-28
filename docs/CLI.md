# CleanMyWindows CLI

Run `CleanMyWindows-CLI.exe` from the installation directory or download the standalone `CleanMyWindows-CLI-x64.exe`. The console app runs without WebView2. It does not start the desktop UI, enable a background service, change PATH or send telemetry.

## Start with a preview

The default profile is `clean`. The default age for cache and temporary files is seven days. The desktop app and CLI read the same persistent exclusions in the current Windows user account. Settings stored inside the desktop webview, connected accounts, selections and session-only rules are local to the desktop session.

```powershell
$cmw = "$env:LOCALAPPDATA\Programs\CleanMyWindows\CleanMyWindows-CLI.exe"
& $cmw --help
& $cmw settings --json
& $cmw scan --profile quick
& $cmw scan --profile full --json
& $cmw scan --folder 'D:\Projects' --lang en
& $cmw clean --kind temp --days 14
& $cmw clean --profile privacy --kind chrome --kind edge
& $cmw project 'D:\Projects\Example'
& $cmw bin
```

| Command | Scope |
| --- | --- |
| `scan` | Read files using a profile or a single local folder. `files`, `quick` and `full` can include personal files. All three are read-only. |
| `clean` | Preview temporary data and supported app caches. Use `--profile privacy` for browser caches. Repeat `--kind` to combine types. The list of kinds is in `settings`. |
| `project PATH` | Read the top-level project manifests. Review a small set of generated files and caches. No project code or installer runs. |
| `bin` | Review individual items already in the current user's Windows Recycle Bin. This action needs Windows PowerShell. A folder represents its contents. |
| `disk [PATH]` | Read one level of a disk tree. Defaults to the Windows system volume. |
| `settings` | Show defaults, rule catalog version, scopes, known file types and the exclusion file location. |

Use `--lang ru` or `--lang en` to override the system language for this run. Some error messages originate in Windows or the shared native library. JSON uses stable field names. Reports include file paths. Check the contents before sharing.

### Apply a selection

```powershell
& $cmw clean --kind temp --days 14 --apply
```

Only `clean`, `project` and `bin` accept a deletion request. Enter the displayed row numbers separated by commas or type `all` for all unlocked rows. Review the paths and type the one-time phrase shown by the program. An empty line or a different phrase cancels. Confirmation requires interactive input and output. There is no unattended deletion option.

**Confirmed local files are permanently removed.** An item already in the Recycle Bin is removed via its Windows shell entry. Check the final counts. The tool rechecks the approved data and stops if the saved exclusion list changed. Successful removals are final even when another item failed. Close the owning application if a cache is locked. The actual change in available disk space can differ from logical file sizes.

The shared project scanner recognizes [Cargo incremental output](https://doc.rust-lang.org/cargo/reference/build-cache.html), selected cache files under [node_modules/.cache](https://webpack.js.org/configuration/cache/#cachecachedirectory) and tagged [Python bytecode](https://docs.python.org/3/tutorial/modules.html#compiled-python-files). Select the directory containing Cargo.toml, package.json or pyproject.toml. The scanner checks known subdirectories directly. It skips source files, hidden metadata and unknown layouts. It does not select dependency trees or whole build folders. A running build tool or uncertain file identity can keep an item locked.

### Browse a disk

```powershell
& $cmw disk 'D:\' --interactive
& $cmw disk 'D:\Movies' --filter travel --offset 100 --json
```

Enter `cd 1` or a displayed number to open a folder, `up` for its parent, `home` for the root and `next` or `prev` for a page of up to 100 rows. `find TEXT` filters this level, `clear` resets the filter and `quit` ends browsing. The interactive view reuses the same in-memory snapshot. Start a new run to see filesystem changes. The map can include protected items.

### Protect a path

```powershell
& $cmw exclude list --json
& $cmw exclude add 'D:\Projects\Example' --scope resources
& $cmw exclude list --scope resources
& $cmw exclude remove RULE_ID --scope resources
& $cmw exclude remove RULE_ID --scope resources --apply
```

Adding an exclusion saves it immediately. Replace RULE_ID with the displayed identifier. The scope must match the saved rule. `all` protects a path in every module. `resources` includes the project scanner and Recycle Bin. Removing a rule requires a separate confirmation and leaves the protected files in place. The desktop app reads the saved list again before cleanup.

### Automation for read-only reports

`--json` returns one UTF-8 document with `schema` set to 1. Scan results include `partial`, `entries`, `bytes` and `plan`. A disk response has `page`, `offset` and the next offset or null. Use the exit code before processing the report. Command arguments, paths or reports are never interpreted as shell instructions.

| Code | Result |
| --- | --- |
| 0 | Completed |
| 1 | Operation failed |
| 2 | Partial coverage or some requested items were skipped |
| 3 | Cancelled before applying the selection |
| 64 | Invalid options or no interactive terminal for confirmation |

## По-русски

Запустите `CleanMyWindows-CLI.exe` из папки установки или скачайте отдельную сборку. WebView2 нужен графическому приложению. Для справки на русском выполните `& $cmw --help --lang ru`. Команды и имена параметров одинаковы на обоих языках.

`scan` показывает найденные файлы. `clean` выводит временные данные и кэши, `project` проверяет папку проекта, `bin` показывает содержимое корзины Windows. Команда `disk --interactive` открывает дерево диска. Введите номер папки, `up` для возврата, `find текст` для поиска или `quit` для выхода.

Для удаления добавьте `--apply`, выберите номера строк и проверьте список. Удаление необратимо. Пустая строка отменит операцию. Передача подтверждения через конвейер заблокирована. Режим `--json` работает только для чтения. Отчёт содержит пути к файлам. Код 2 означает частичный результат, 3 означает отмену, 64 означает ошибку параметров или отсутствие интерактивного терминала.

Постоянные исключения общие с приложением. `exclude add` сразу сохраняет правило, `exclude list` показывает список. Для снятия защиты укажите его идентификатор и область, затем подтвердите `exclude remove` с параметром `--apply`. Временные исключения и параметры окна остаются в графическом приложении. Терминал не отправляет аналитику.
