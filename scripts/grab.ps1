# Command Mode: copy the selection in the active app, print it, then put the user's clipboard back.
. "$PSScriptRoot\clip.ps1"
$enc = New-Object System.Text.UTF8Encoding($false)
try { [Console]::OutputEncoding = $enc } catch {}
$keep = Get-ClipSnapshot
$seq = Set-PrivateText ' '
[System.Windows.Forms.SendKeys]::SendWait('^c')
Start-Sleep -Milliseconds 180
$sel = [Windows.Forms.Clipboard]::GetText()
# Restore unconditionally: the copy above changed the sequence number on purpose.
$seq = [VoxaClip.Clip]::GetClipboardSequenceNumber()
Restore-Clip $keep $seq
[Console]::Out.Write($sel)
