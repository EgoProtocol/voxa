param([string]$F)
. "$PSScriptRoot\clip.ps1"
$text = [IO.File]::ReadAllText($F, [Text.Encoding]::UTF8)
if (-not $text) { exit 0 }
$keep = Get-ClipSnapshot
$seq = Set-PrivateText $text
Start-Sleep -Milliseconds 150
[System.Windows.Forms.SendKeys]::SendWait('^v')
# Give the app time to paste, then put the user's clipboard back.
Start-Sleep -Milliseconds 600
Restore-Clip $keep $seq
