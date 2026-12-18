param([string]$F)
Set-Clipboard -Value ([IO.File]::ReadAllText($F,[Text.Encoding]::UTF8))
Add-Type -AssemblyName System.Windows.Forms
Start-Sleep -Milliseconds 150
[System.Windows.Forms.SendKeys]::SendWait('^v')
