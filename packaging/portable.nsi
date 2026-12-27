; Optional packaging of an already built portable x64 binary.
Unicode True
!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
Var UpdateMode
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
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "$(NeedX64)"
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
  MessageBox MB_OKCANCEL "$(InstallPrompt)" IDOK proceed
  Abort
  proceed:
FunctionEnd
Section
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  ; Stage the complete executable next to the destination. The updater
  ; starts NSIS just before its own process exits, so allow time for unlock.
  File /oname=CleanMyWindows.new.exe "..\..\CleanMyWindows-x64.exe"
  StrCpy $0 40
  retry:
  System::Call 'kernel32::MoveFileExW(w "$INSTDIR\CleanMyWindows.new.exe", w "$INSTDIR\CleanMyWindows.exe", i 9) i .r1'
  StrCmp $1 1 replaced
  Sleep 250
  IntOp $0 $0 - 1
  IntCmp $0 0 failed failed retry
  failed:
  Delete "$INSTDIR\CleanMyWindows.new.exe"
  MessageBox MB_ICONSTOP "$(ReplaceFailed)"
  Abort
  replaced:
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\CleanMyWindows.lnk" "$INSTDIR\CleanMyWindows.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CleanMyWindows" "DisplayName" "CleanMyWindows"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CleanMyWindows" "DisplayVersion" "0.10.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CleanMyWindows" "DisplayIcon" "$INSTDIR\CleanMyWindows.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CleanMyWindows" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  ${If} $UpdateMode == 1
    Exec '"$INSTDIR\CleanMyWindows.exe"'
  ${EndIf}
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\CleanMyWindows.lnk"
  Delete "$INSTDIR\CleanMyWindows.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CleanMyWindows"
SectionEnd
