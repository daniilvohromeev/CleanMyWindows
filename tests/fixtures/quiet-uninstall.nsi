; Only used by the isolated registry_and_quiet_removal test.
Unicode True
Name "CleanMyWindows uninstall fixture"
OutFile "CmwUninstallFixture.exe"
RequestExecutionLevel user
!define PRODUCT "CmwSilentRemovalFixture8461"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT}"
Function .onInit
  IfSilent +3
  SetErrorLevel 81
  Quit
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  StrCmp $0 "$EXEDIR" +3
  SetErrorLevel 82
  Quit
  IfFileExists "$EXEDIR\cancel-test" 0 +3
  SetErrorLevel 1602
  Quit
FunctionEnd
Section
  Delete "$EXEDIR\installed.dat"
  DeleteRegKey HKCU "${KEY}"
  FileOpen $0 "$EXEDIR\after-review.txt" w
  FileWrite $0 "New file"
  FileClose $0
SectionEnd
