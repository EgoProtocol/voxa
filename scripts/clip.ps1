# Clipboard helpers shared by paste.ps1 and grab.ps1 (dot-sourced). Needs an STA thread (-STA).
Add-Type -AssemblyName System.Windows.Forms
Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber(); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();' -Name Clip -Namespace VoxaClip

# Copy of whatever the user had on the clipboard, so it can be put back afterwards.
function Get-ClipSnapshot {
  try {
    $o = [Windows.Forms.Clipboard]::GetDataObject(); if (-not $o) { return $null }
    $keep = New-Object Windows.Forms.DataObject
    foreach ($f in $o.GetFormats($false)) { try { $d = $o.GetData($f, $false); if ($null -ne $d) { $keep.SetData($f, $d) } } catch {} }
    if ($keep.GetFormats($false).Length -gt 0) { return ,$keep } else { return $null }
  } catch { return $null }
}

# Keeps Voxa's text out of Windows clipboard history (Win+V), cloud clipboard and clipboard managers.
function Set-Private($d) {
  $d.SetData('ExcludeClipboardContentFromMonitorProcessing', (New-Object IO.MemoryStream(,[byte[]](0,0,0,0))))
  $d.SetData('CanIncludeInClipboardHistory', (New-Object IO.MemoryStream(,[BitConverter]::GetBytes([int]0))))
  $d.SetData('CanUploadToCloudClipboard', (New-Object IO.MemoryStream(,[BitConverter]::GetBytes([int]0))))
}

function Set-PrivateText([string]$text) {
  $d = New-Object Windows.Forms.DataObject
  $d.SetText($text, [Windows.Forms.TextDataFormat]::UnicodeText)
  Set-Private $d
  [Windows.Forms.Clipboard]::SetDataObject($d, $true)
  return [VoxaClip.Clip]::GetClipboardSequenceNumber()
}

# Puts the snapshot back, unless something else was copied since $seq.
function Restore-Clip($keep, [uint32]$seq) {
  try {
    if ([VoxaClip.Clip]::GetClipboardSequenceNumber() -ne $seq) { return }
    if ($keep) { Set-Private $keep; [Windows.Forms.Clipboard]::SetDataObject($keep, $true) }
    else { [Windows.Forms.Clipboard]::Clear() }
  } catch {}
}
