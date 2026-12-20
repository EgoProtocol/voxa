param([string]$F, [switch]$All, [string]$Hwnd)
. "$PSScriptRoot\clip.ps1"
$text = [IO.File]::ReadAllText($F, [Text.Encoding]::UTF8)
if (-not $text) { exit 0 }
if ($All) {
  # Template mode: replace the whole content, but only in the window the note was read from.
  if ($Hwnd -and [VoxaClip.Clip]::GetForegroundWindow().ToInt64() -ne [int64]$Hwnd) { [Console]::Error.Write('window changed'); exit 3 }
}
$keep = Get-ClipSnapshot
$seq = Set-PrivateText $text
Start-Sleep -Milliseconds 150
if ($All) { [System.Windows.Forms.SendKeys]::SendWait('^a'); Start-Sleep -Milliseconds 60 }
[System.Windows.Forms.SendKeys]::SendWait('^v')
# Give the app time to paste, then put the user's clipboard back.
Start-Sleep -Milliseconds 600
Restore-Clip $keep $seq
