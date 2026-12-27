; Optional packaging of an already built portable x64 binary.
Unicode True
!include "MUI2.nsh"
!include "x64.nsh"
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
!insertmacro MUI_LANGUAGE "Russian"
Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Требуется 64-разрядная версия Windows."
    Abort
  ${EndIf}
  MessageBox MB_OKCANCEL "Установить CleanMyWindows для текущего пользователя? Для запуска нужен Microsoft Edge WebView2 Runtime." IDOK proceed
  Abort
  proceed:
FunctionEnd
Section
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /oname=CleanMyWindows.exe "..\..\CleanMyWindows-x64.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\CleanMyWindows.lnk" "$INSTDIR\CleanMyWindows.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CleanMyWindows" "DisplayName" "CleanMyWindows"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CleanMyWindows" "DisplayVersion" "0.4.1"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CleanMyWindows" "DisplayIcon" "$INSTDIR\CleanMyWindows.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CleanMyWindows" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\CleanMyWindows.lnk"
  Delete "$INSTDIR\CleanMyWindows.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\CleanMyWindows"
SectionEnd
