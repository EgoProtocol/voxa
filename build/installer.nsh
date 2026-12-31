; Remove the "start with Windows" entry that Voxa adds (app.setLoginItemSettings, name "Voxa"),
; only on a real uninstall: this also runs when an update replaces the old version.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Voxa"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Voxa"
  ${endIf}
!macroend
