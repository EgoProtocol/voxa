# Command Mode: copy the selection in the active app, print it, then put the user's clipboard back.
# -All (template mode): select everything first, and print the window handle on the first line.
param([switch]$All, [string]$Hwnd)
. "$PSScriptRoot\clip.ps1"
# Template mode: read only from the window the user was dictating into.
if ($Hwnd -and [VoxaClip.Clip]::GetForegroundWindow().ToInt64() -ne [int64]$Hwnd) { [Console]::Out.Write("CHANGED`n"); exit 0 }
$enc = New-Object System.Text.UTF8Encoding($false)
try { [Console]::OutputEncoding = $enc } catch {}
$keep = Get-ClipSnapshot
$seq = Set-PrivateText ' '
if ($All) { [System.Windows.Forms.SendKeys]::SendWait('^a'); Start-Sleep -Milliseconds 80 }
[System.Windows.Forms.SendKeys]::SendWait('^c')
Start-Sleep -Milliseconds 180
$sel = [Windows.Forms.Clipboard]::GetText()
# Restore unconditionally: the copy above changed the sequence number on purpose.
$seq = [VoxaClip.Clip]::GetClipboardSequenceNumber()
Restore-Clip $keep $seq
if ($All) { [Console]::Out.Write('HWND:' + [VoxaClip.Clip]::GetForegroundWindow().ToInt64() + "`n") }
[Console]::Out.Write($sel)
