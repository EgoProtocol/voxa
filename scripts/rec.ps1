param([string]$Out)
$sig='[DllImport("winmm.dll",CharSet=CharSet.Unicode)] public static extern int mciSendString(string c, System.Text.StringBuilder r, int l, IntPtr h);'
Add-Type -MemberDefinition $sig -Name W -Namespace M
[void][M.W]::mciSendString('open new type waveaudio alias r',$null,0,[IntPtr]::Zero)
[void][M.W]::mciSendString('set r time format ms bitspersample 16 channels 1 samplespersec 16000 alignment 2 bytespersec 32000',$null,0,[IntPtr]::Zero)
[void][M.W]::mciSendString('record r',$null,0,[IntPtr]::Zero)
Write-Output 'recording'
[void][Console]::In.ReadLine()
[void][M.W]::mciSendString('stop r',$null,0,[IntPtr]::Zero)
[void][M.W]::mciSendString(('save r "'+$Out+'"'),$null,0,[IntPtr]::Zero)
[void][M.W]::mciSendString('close r',$null,0,[IntPtr]::Zero)
Write-Output 'saved'
