param([string]$Flag)
$cs=@'
using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Drawing2D; using System.Runtime.InteropServices; using System.Windows.Forms;
public class Pill : Form {
 public Pill(){ FormBorderStyle=FormBorderStyle.None; ShowInTaskbar=false; TopMost=true; StartPosition=FormStartPosition.Manual; BackColor=Color.FromArgb(17,17,16); Width=152; Height=42; SetStyle(ControlStyles.OptimizedDoubleBuffer|ControlStyles.AllPaintingInWmPaint|ControlStyles.UserPaint,true); }
 protected override bool ShowWithoutActivation { get { return true; } }
 protected override CreateParams CreateParams { get { CreateParams cp=base.CreateParams; cp.ExStyle|=0x08000000|0x80|0x20; return cp; } }
 public void Round(){ GraphicsPath p=new GraphicsPath(); int r=Height; p.AddArc(0,0,r,r,90,180); p.AddArc(Width-r,0,r,r,270,180); p.CloseFigure(); Region=new Region(p); }
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject {}
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection devs); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev); }
[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceCollection { [PreserveSig] int GetCount(out uint n); [PreserveSig] int Item(uint i, out IMMDevice dev); }
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioMeterInformation { [PreserveSig] int GetPeakValue(out float peak); [PreserveSig] int GetMeteringChannelCount(out uint n); }
public static class Meter {
 static List<IAudioMeterInformation> ms=null;
 public static void Reset(){ ms=null; }
 public static float Peak(){ try{
  if(ms==null){
   ms=new List<IAudioMeterInformation>();
   IMMDeviceEnumerator e=(IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
   IMMDeviceCollection c; e.EnumAudioEndpoints(1,1,out c); uint n; c.GetCount(out n);
   Guid iid=new Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064");
   for(uint i=0;i<n;i++){ IMMDevice d; c.Item(i,out d); object o; if(d.Activate(ref iid,23,IntPtr.Zero,out o)==0) ms.Add((IAudioMeterInformation)o); }
  }
  float best=0; foreach(IAudioMeterInformation m in ms){ float p; if(m.GetPeakValue(out p)==0 && p>best) best=p; }
  return best; }catch(Exception){ ms=null; return -1f; } }
}
'@
Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing -TypeDefinition $cs
[System.Windows.Forms.Application]::EnableVisualStyles()
$f=New-Object Pill
$wa=[System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$f.Location=New-Object System.Drawing.Point(($wa.Left+[int](($wa.Width-$f.Width)/2)),($wa.Bottom-$f.Height-28))
$f.Round()
$n=9;$script:lv=New-Object 'float[]' $n;$script:t=0;$script:mode='idle'
$f.Add_Paint({ param($s,$e)
 $g=$e.Graphics;$g.SmoothingMode='AntiAlias'
 $yb=New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255,46,147))
 $g.FillEllipse($yb,12,8,26,26)
 $dp=New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(17,17,16),2.6);$dp.StartCap='Round';$dp.EndCap='Round'
 $hs=@(4,8,11,7,3)
 for($i=0;$i -lt 5;$i++){ $x=18+$i*3.5;$g.DrawLine($dp,$x,21-$hs[$i],$x,21+$hs[$i]) }
 $yb.Dispose();$dp.Dispose()
 $col=if($script:mode -eq 'rec'){[System.Drawing.Color]::FromArgb(255,46,147)}else{[System.Drawing.Color]::FromArgb(150,150,145)}
 $pen=New-Object System.Drawing.Pen($col,5);$pen.StartCap='Round';$pen.EndCap='Round'
 for($i=0;$i -lt $n;$i++){ $h=2+$script:lv[$i]*22;$x=58+$i*10;$g.DrawLine($pen,$x,21-$h,$x,21+$h) }
 $pen.Dispose() })
$tm=New-Object System.Windows.Forms.Timer;$tm.Interval=33
$tm.Add_Tick({
 $st='';try{ if([IO.File]::Exists($Flag)){ $st=([IO.File]::ReadAllText($Flag)).Trim() } }catch{}
 if($st -eq 'rec'){
  if($st -eq 'rec' -and $script:mode -ne 'rec'){ [Meter]::Reset() }
  $script:mode=$st;$script:t++
  if($st -eq 'rec'){ $p=[Meter]::Peak(); if($p -lt 0){ $p=0.05+0.12*[math]::Abs([math]::Sin($script:t*0.35)) }; $v=[math]::Min(1.0,[math]::Sqrt($p)*1.5) }
  else { $v=0.12+0.1*[math]::Sin($script:t*0.3) }
  for($i=0;$i -lt $n-1;$i++){ $script:lv[$i]=$script:lv[$i+1] }
  $script:lv[$n-1]=[float]$v
  if(-not $f.Visible){ $f.Opacity=0; $f.Show() }
  if($f.Opacity -lt 1){ $f.Opacity=[math]::Min(1.0,$f.Opacity+0.34) }
  $f.Invalidate()
 } else { if($f.Visible){ $f.Hide(); for($i=0;$i -lt $n;$i++){ $script:lv[$i]=0 } }; $script:mode='idle' }
})
$tm.Start()
[System.Windows.Forms.Application]::Run()
