; Remove the "start with Windows" entry that Voxa adds (app.setLoginItemSettings, name "Voxa").
!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Voxa"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Voxa"
!macroend
