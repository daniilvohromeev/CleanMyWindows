# Security reports

Use [GitHub private vulnerability reporting](https://github.com/daniilvohromeev/CleanMyWindows/security/advisories/new) for issues that could cause unauthorized deletion, reveal private information or compromise updates. Please report in English or Russian.

Include the app version, Windows version, installation type and a minimal example using disposable data. Remove real account names, personal files, tokens, private keys and registry exports. If the problem could delete data, stop before confirmation.

For incorrect cleanup suggestions that can be described safely in public, use the [Leftovers report](https://github.com/daniilvohromeev/CleanMyWindows/issues/new?template=01-leftovers.yml).

## Checking a download

Download from [GitHub Releases](https://github.com/daniilvohromeev/CleanMyWindows/releases). Compare the SHA-256 printed by PowerShell with the entry for that filename in the same release’s SHA256SUMS.txt.

```powershell
Get-FileHash .\CleanMyWindows-Setup-x64.exe -Algorithm SHA256
```

In-app updates additionally verify a Tauri signature bound to the announced version. The preview executables do not carry a Windows Authenticode signature.

## По-русски

Об уязвимости можно [сообщить приватно](https://github.com/daniilvohromeev/CleanMyWindows/security/advisories/new). Укажите версии программы и Windows, способ установки и пример на тестовых данных. Не публикуйте личные пути, файлы, дампы, токены и экспорт реестра. Если есть риск потери данных, остановитесь до подтверждения удаления.
