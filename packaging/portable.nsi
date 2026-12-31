; Optional packaging of an already built portable x64 binary.
Unicode True
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "WordFunc.nsh"
!define APP_VERSION "1.5.0"
!define WV2_KEY "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!define REG_PATH "Software\Microsoft\Windows\CurrentVersion\Uninstall\CleanMyWindows"
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "CleanMyWindows"
VIAddVersionKey /LANG=1033 "ProductVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=1033 "FileDescription" "CleanMyWindows Setup"
VIAddVersionKey /LANG=1033 "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=1033 "LegalCopyright" "CleanMyWindows contributors"
Var UpdateMode
Var NewConsole
Var NewApp
Var OldConsole
Name "CleanMyWindows"
OutFile "..\..\CleanMyWindows-Setup-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\CleanMyWindows"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!define MUI_ICON "..\src-tauri\icons\icon.ico"
!define MUI_UNICON "..\src-tauri\icons\icon.ico"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Russian"
LangString NeedX64 ${LANG_ENGLISH} "This application requires 64-bit Windows."
LangString NeedX64 ${LANG_RUSSIAN} "Требуется 64-разрядная версия Windows."
LangString InstallPrompt ${LANG_ENGLISH} "Install CleanMyWindows for the current user? Microsoft Edge WebView2 Runtime is required."
LangString InstallPrompt ${LANG_RUSSIAN} "Установить CleanMyWindows для текущего пользователя? Для запуска нужен Microsoft Edge WebView2 Runtime."
LangString ReplaceFailed ${LANG_ENGLISH} "Close CleanMyWindows and run the installer again. The existing app was kept."
LangString ReplaceFailed ${LANG_RUSSIAN} "Закройте CleanMyWindows и повторите установку. Прежняя версия сохранена."
LangString NoRuntime ${LANG_ENGLISH} "WebView2 Runtime was not detected. Open Microsoft's download page? You can also install it later, before starting CleanMyWindows."
LangString NoRuntime ${LANG_RUSSIAN} "WebView2 Runtime не обнаружен. Открыть страницу загрузки Microsoft? Компонент можно установить позже, до первого запуска CleanMyWindows."
LangString Running ${LANG_ENGLISH} "Close CleanMyWindows, including its tray monitor, then try again."
LangString Running ${LANG_RUSSIAN} "Закройте CleanMyWindows, включая монитор в трее, и повторите попытку."

; Microsoft's documented per-user and machine keys. The NSIS process
; reads the 32-bit view of HKLM on x64. No bootstrapper runs silently.
Function CheckWebView
  SetRegView 32
  ReadRegStr $0 HKCU "${WV2_KEY}" "pv"
  ${VersionCompare} "$0" "0.0.0.0" $1
  StrCmp $1 1 detected
  ReadRegStr $0 HKLM "${WV2_KEY}" "pv"
  ${VersionCompare} "$0" "0.0.0.0" $1
  StrCmp $1 1 detected
  MessageBox MB_YESNO|MB_ICONINFORMATION "$(NoRuntime)" /SD IDNO IDNO detected
  ExecShell "open" "https://developer.microsoft.com/microsoft-edge/webview2/"
  detected:
FunctionEnd

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "$(NeedX64)" /SD IDOK
    Abort
  ${EndIf}
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/UPDATE" $R1
  ${IfNot} ${Errors}
    StrCpy $UpdateMode 1
    SetAutoClose true
    Return
  ${EndIf}
  MessageBox MB_OKCANCEL "$(InstallPrompt)" /SD IDOK IDOK proceed
  Abort
  proceed:
  Call CheckWebView
FunctionEnd
Section
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  ; Stage both files under unique names. Never overwrite an unrelated CLI.
  StrCpy $OldConsole ""
  StrCpy $NewConsole ""
  StrCpy $NewApp ""
  IfFileExists "$INSTDIR\CleanMyWindows-CLI.exe" 0 stage
  ReadRegStr $0 HKCU "${REG_PATH}" "ConsolePath"
  StrCmp $0 "$INSTDIR\CleanMyWindows-CLI.exe" stage failed
  stage:
  ClearErrors
  GetTempFileName $NewConsole "$INSTDIR"
  IfErrors failed
  GetTempFileName $NewApp "$INSTDIR"
  IfErrors failed
  File "/oname=$NewConsole" "..\..\CleanMyWindows-CLI-x64.exe"
  File "/oname=$NewApp" "..\..\CleanMyWindows-x64.exe"
  IfErrors failed
  IfFileExists "$INSTDIR\CleanMyWindows-CLI.exe" 0 installConsole
  GetTempFileName $OldConsole "$INSTDIR"
  IfErrors failed
  System::Call 'kernel32::MoveFileExW(w "$INSTDIR\CleanMyWindows-CLI.exe", w "$OldConsole", i 9) i .r1'
  StrCmp $1 1 installConsole
  Delete "$OldConsole"
  Goto failed
  installConsole:
  System::Call 'kernel32::MoveFileExW(w "$NewConsole", w "$INSTDIR\CleanMyWindows-CLI.exe", i 8) i .r1'
  StrCmp $1 1 0 rollback
  ; The updater starts NSIS just before it exits, so allow time for unlock.
  StrCpy $0 40
  retry:
  System::Call 'kernel32::MoveFileExW(w "$NewApp", w "$INSTDIR\CleanMyWindows.exe", i 9) i .r1'
  StrCmp $1 1 replaced
  Sleep 250
  IntOp $0 $0 - 1
  IntCmp $0 0 undo undo retry
  undo:
  Delete "$INSTDIR\CleanMyWindows-CLI.exe"
  rollback:
  StrCmp $OldConsole "" failed
  System::Call 'kernel32::MoveFileExW(w "$OldConsole", w "$INSTDIR\CleanMyWindows-CLI.exe", i 8) i .r1'
  failed:
  StrCmp $NewApp "" +2
  Delete "$NewApp"
  StrCmp $NewConsole "" +2
  Delete "$NewConsole"
  MessageBox MB_ICONSTOP "$(ReplaceFailed)" /SD IDOK
  Abort
  replaced:
  StrCmp $OldConsole "" +2
  Delete "$OldConsole"
  WriteRegStr HKCU "${REG_PATH}" "ConsolePath" "$INSTDIR\CleanMyWindows-CLI.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\CleanMyWindows.lnk" "$INSTDIR\CleanMyWindows.exe"
  WriteRegStr HKCU "${REG_PATH}" "DisplayName" "CleanMyWindows"
  WriteRegStr HKCU "${REG_PATH}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${REG_PATH}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REG_PATH}" "URLInfoAbout" "https://github.com/daniilvohromeev/CleanMyWindows"
  WriteRegDWORD HKCU "${REG_PATH}" "NoRepair" 1
  WriteRegDWORD HKCU "${REG_PATH}" "NoModify" 1
  FileOpen $2 "$INSTDIR\CleanMyWindows.exe" r
  FileSeek $2 0 END $3
  FileClose $2
  FileOpen $2 "$INSTDIR\CleanMyWindows-CLI.exe" r
  FileSeek $2 0 END $4
  FileClose $2
  IntOp $3 $3 + $4
  IntOp $3 $3 / 1024
  WriteRegDWORD HKCU "${REG_PATH}" "EstimatedSize" $3
  WriteRegStr HKCU "${REG_PATH}" "DisplayIcon" "$INSTDIR\CleanMyWindows.exe"
  WriteRegStr HKCU "${REG_PATH}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  ${If} $UpdateMode == 1
    Exec '"$INSTDIR\CleanMyWindows.exe"'
  ${EndIf}
SectionEnd
!macro DeleteEmpty key
  ${If} HKCU ${RegKeyIsEmpty} "${key}"
    DeleteRegKey /ifempty HKCU "${key}"
  ${EndIf}
!macroend

!macro UnregisterReview key
  ReadRegStr $0 HKCU "${key}" "CMWOwner"
  ReadRegStr $1 HKCU "${key}\command" ""
  ${If} $0 == "$INSTDIR\CleanMyWindows.exe"
  ${AndIf} $1 S== '"$INSTDIR\CleanMyWindows.exe" --review "%1"'
    DeleteRegValue HKCU "${key}\command" ""
    !insertmacro DeleteEmpty "${key}\command"
    DeleteRegValue HKCU "${key}" "Icon"
    DeleteRegValue HKCU "${key}" "MUIVerb"
    DeleteRegValue HKCU "${key}" "MultiSelectModel"
    DeleteRegValue HKCU "${key}" "NeverDefault"
    DeleteRegValue HKCU "${key}" "CMWOwner"
    !insertmacro DeleteEmpty "${key}"
  ${EndIf}
!macroend

!macro UnregisterHost key
  ReadRegStr $0 HKCU "${key}" "CMWOwner"
  ReadRegStr $1 HKCU "${key}" ""
  ${If} $0 == "$INSTDIR\CleanMyWindows.exe"
  ${AndIf} $1 == "$LOCALAPPDATA\CleanMyWindows\BrowserCare\host.json"
    DeleteRegValue HKCU "${key}" ""
    DeleteRegValue HKCU "${key}" "CMWOwner"
    !insertmacro DeleteEmpty "${key}"
  ${EndIf}
!macroend

Section "Uninstall"
  SetShellVarContext current
  retryUninstall:
  IfFileExists "$INSTDIR\CleanMyWindows.exe" 0 finish
  ClearErrors
  Delete "$INSTDIR\CleanMyWindows.exe"
  IfErrors 0 finish
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(Running)" /SD IDCANCEL IDRETRY retryUninstall
  SetErrorLevel 1
  Abort
  finish:
  ReadRegStr $0 HKCU "${REG_PATH}" "ConsolePath"
  ${If} $0 == "$INSTDIR\CleanMyWindows-CLI.exe"
    ClearErrors
    Delete "$INSTDIR\CleanMyWindows-CLI.exe"
    IfErrors 0 +4
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(Running)" /SD IDCANCEL IDRETRY retryUninstall
    SetErrorLevel 1
    Abort
  ${EndIf}
  ; Remove only optional registrations that still refer to this installation.
  SetRegView 64
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "CleanMyWindows Monitor"
  StrCmp $0 '"$INSTDIR\CleanMyWindows.exe" --tray' 0 +2
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "CleanMyWindows Monitor"
  !insertmacro UnregisterReview "Software\Classes\Directory\shell\CleanMyWindows.Review"
  !insertmacro UnregisterReview "Software\Classes\SystemFileAssociations\.exe\shell\CleanMyWindows.Review"
  !insertmacro UnregisterHost "Software\Google\Chrome\NativeMessagingHosts\app.cleanmywindows.browser"
  !insertmacro UnregisterHost "Software\Microsoft\Edge\NativeMessagingHosts\app.cleanmywindows.browser"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  SetRegView 32
  Delete "$SMPROGRAMS\CleanMyWindows.lnk"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${REG_PATH}"
SectionEnd
