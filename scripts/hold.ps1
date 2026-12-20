param([string]$Keys,[string]$Out,[string]$Flag,[string]$Mic,[string]$Lock)
$cs=@'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading; using System.Windows.Forms;
public static class KH {
 delegate IntPtr Proc(int n, IntPtr w, IntPtr l);
 [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr h; public uint m; public IntPtr w; public IntPtr l; public uint t; public int x; public int y; }
 [DllImport("user32.dll",SetLastError=true)] static extern IntPtr SetWindowsHookEx(int id, Proc p, IntPtr mod, uint tid);
 [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int n, IntPtr w, IntPtr l);
 [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);
 [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG m);
 [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG m);
 [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr GetModuleHandle(string n);
 static Proc proc; static IntPtr hook;
 static HashSet<int> keys=new HashSet<int>(); static HashSet<int> down=new HashSet<int>(); static HashSet<int> swallowed=new HashSet<int>();
 public static volatile bool Active; public static volatile bool Ready; static int last=Environment.TickCount;
 public static int IdleMs(){ return unchecked(Environment.TickCount-last); }
 public static void Reset(){ down.Clear(); swallowed.Clear(); Active=false; }
 static bool IsMod(int v){ return (v>=0xA0&&v<=0xA5)||v==0x5B||v==0x5C||(v>=0x10&&v<=0x12); }
 static IntPtr Cb(int n, IntPtr w, IntPtr l){
  try{
   if(n>=0){
    int vk=Marshal.ReadInt32(l); int fl=Marshal.ReadInt32(l,8); int msg=(int)w;
    long ex=Marshal.ReadIntPtr(l,16).ToInt64(); bool mine=((fl&0x10)!=0 && ex==0x564F5841L);
    if(!mine && keys.Contains(vk)){
     bool dn=(msg==0x100||msg==0x104); bool up=(msg==0x101||msg==0x105); bool swallow=false;
     if(dn){ last=Environment.TickCount; down.Add(vk); if(!IsMod(vk)){ bool others=true; foreach(int k in keys){ if(k!=vk && !down.Contains(k)) others=false; } if(others){ swallowed.Add(vk); swallow=true; } } }
     else if(up){ down.Remove(vk); if(swallowed.Remove(vk)) swallow=true; }
     bool all=true; foreach(int k in keys){ if(!down.Contains(k)) all=false; }
     Active=all;
     if(swallow) return (IntPtr)1;
    }
   }
  }catch(Exception){}
  return CallNextHookEx(hook,n,w,l);
 }
 public static void Start(int[] ks){
  foreach(int k in ks) keys.Add(k);
  Thread t=new Thread(delegate(){
   proc=Cb; hook=SetWindowsHookEx(13,proc,GetModuleHandle(Process.GetCurrentProcess().MainModule.ModuleName),0); Ready=(hook!=IntPtr.Zero);
   MSG m; while(GetMessage(out m,IntPtr.Zero,0,0)>0){ TranslateMessage(ref m); DispatchMessage(ref m); }
  });
  t.IsBackground=true; t.Start();
 }
 [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 // Runs a clipboard action on an STA thread, retrying while another app holds the clipboard.
 static void OnSta(ThreadStart a){
  Exception err=null;
  for(int i=0;i<5;i++){
   err=null;
   Thread t=new Thread(delegate(){ try{ a(); }catch(Exception e){ err=e; } });
   t.SetApartmentState(ApartmentState.STA); t.Start(); t.Join();
   if(err==null) return;
   Thread.Sleep(40);
  }
  throw err;
 }
 // Copy of whatever the user had on the clipboard, so it can be put back after pasting.
 static DataObject Snapshot(){
  try{
   IDataObject o=Clipboard.GetDataObject(); if(o==null) return null;
   DataObject keep=new DataObject();
   foreach(string f in o.GetFormats(false)){ try{ object d=o.GetData(f,false); if(d!=null) keep.SetData(f,d); }catch(Exception){} }
   return keep.GetFormats(false).Length>0 ? keep : null;
  }catch(Exception){ return null; }
 }
 // Keeps Voxa's text out of Windows clipboard history (Win+V), cloud clipboard and clipboard managers.
 static void Private(DataObject d){
  d.SetData("ExcludeClipboardContentFromMonitorProcessing",new System.IO.MemoryStream(new byte[4]));
  d.SetData("CanIncludeInClipboardHistory",new System.IO.MemoryStream(BitConverter.GetBytes(0)));
  d.SetData("CanUploadToCloudClipboard",new System.IO.MemoryStream(BitConverter.GetBytes(0)));
 }
 static Thread restoring;
 public static void PasteFile(string path){
  string text=System.IO.File.ReadAllText(path,System.Text.Encoding.UTF8);
  if(restoring!=null) restoring.Join();
  DataObject keep=null; uint seq=0;
  OnSta(delegate(){ keep=Snapshot(); DataObject d=new DataObject(); d.SetText(text,TextDataFormat.UnicodeText); Private(d); Clipboard.SetDataObject(d,true); seq=GetClipboardSequenceNumber(); });
  Thread.Sleep(30);
  UIntPtr mk=new UIntPtr(0x564F5841u); keybd_event(0x11,0,0,mk); keybd_event(0x56,0,0,mk); keybd_event(0x56,0,2,mk); keybd_event(0x11,0,2,mk);
  // Put the user's clipboard back once the app has had time to paste. Skipped if something
  // else was copied in the meantime.
  restoring=new Thread(delegate(){
   Thread.Sleep(600);
   try{ if(GetClipboardSequenceNumber()==seq) OnSta(delegate(){ if(keep!=null){ Private(keep); Clipboard.SetDataObject(keep,true); } else Clipboard.Clear(); }); }catch(Exception){}
  });
  restoring.IsBackground=true; restoring.Start();
 }
 // Window in front when the talk key goes down: the one the user is dictating into.
 public static long Fg(){ return GetForegroundWindow().ToInt64(); }
 public static void ReadStdin(){
  Thread r=new Thread(delegate(){
   string l;
   while((l=Console.In.ReadLine())!=null){
    if(l=="K:enter"){ try{ UIntPtr mk=new UIntPtr(0x564F5841u); keybd_event(0x0D,0,0,mk); keybd_event(0x0D,0,2,mk); Console.WriteLine("entered"); }catch(Exception){} }
    if(l.StartsWith("P:")){
     try{ PasteFile(l.Substring(2)); Console.WriteLine("pasted"); }
     catch(Exception e){ Console.WriteLine("pasteerr "+e.Message.Replace((char)13,' ').Replace((char)10,' ')); }
    }
    // PA:<window>|<file> replaces the whole content of that window (template mode), only if it's still in front.
    if(l.StartsWith("PA:")){
     try{
      string rest=l.Substring(3); int bar=rest.IndexOf('|');
      long want=long.Parse(rest.Substring(0,bar));
      if(GetForegroundWindow().ToInt64()!=want){ Console.WriteLine("pasteerr window changed"); continue; }
      UIntPtr mk=new UIntPtr(0x564F5841u); keybd_event(0x11,0,0,mk); keybd_event(0x41,0,0,mk); keybd_event(0x41,0,2,mk); keybd_event(0x11,0,2,mk);
      Thread.Sleep(40);
      PasteFile(rest.Substring(bar+1)); Console.WriteLine("pasted");
     }
     catch(Exception e){ Console.WriteLine("pasteerr "+e.Message.Replace((char)13,' ').Replace((char)10,' ')); }
    }
   }
  });
  r.IsBackground=true; r.Start();
 }
}
'@
$enc=New-Object System.Text.UTF8Encoding($false)
try{ [Console]::OutputEncoding=$enc; [Console]::InputEncoding=$enc }catch{}
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition $cs
$sig='[DllImport("winmm.dll",CharSet=CharSet.Unicode)] public static extern int mciSendString(string c, System.Text.StringBuilder r, int l, IntPtr h); [DllImport("winmm.dll")] public static extern int waveInGetNumDevs(); [DllImport("winmm.dll",CharSet=CharSet.Unicode)] public static extern int waveInGetDevCaps(IntPtr id, byte[] caps, int size); [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int k);'
Add-Type -MemberDefinition $sig -Name W -Namespace M
function SetFlag($v){ try{ [IO.File]::WriteAllText($Flag,$v) }catch{} }
function Warm(){ [void][M.W]::mciSendString('open new type waveaudio alias h',$null,0,$z); [void][M.W]::mciSendString('set h time format ms bitspersample 16 channels 1 samplespersec 16000 alignment 2 bytespersec 32000',$null,0,$z); if($id -ge 0){ $rc=[M.W]::mciSendString(('set h input '+$id),$null,0,$z); if($rc -ne 0){ Write-Output ('warn microphone select failed, code '+$rc) } } }
function MicName([int]$i){ $b=New-Object byte[] 80; [void][M.W]::waveInGetDevCaps([IntPtr]$i,$b,80); ([Text.Encoding]::Unicode.GetString($b,8,64)).Split([char]0)[0] }
[int[]]$ks=$Keys.Split(',') | ForEach-Object { [int]$_ }
[KH]::Start($ks)
[KH]::ReadStdin()
for($i=0;$i -lt 40 -and -not [KH]::Ready;$i++){ Start-Sleep -Milliseconds 50 }
$hook=[KH]::Ready
if(-not $hook){ Write-Output 'hookfail' }
$id=-1;$nd=[M.W]::waveInGetNumDevs()
for($i=0;$i -lt $nd;$i++){ $nm=MicName $i; Write-Output ('mic|'+$i+'|'+$nm); if($Mic -ne 'default' -and $nm -eq $Mic){ $id=$i } }
if($Mic -ne 'default' -and $id -lt 0){ Write-Output 'warn selected microphone not found, using default' }
$z=[IntPtr]::Zero;$on=$false;$locked=$false;$stopNext=$false;$prevA=$false;$t0=0;$lastTap=-100000
function Fin(){ [void][M.W]::mciSendString('stop h',$null,0,$z); SetFlag 'busy'; [void][M.W]::mciSendString(('save h "'+$Out+'"'),$null,0,$z); [void][M.W]::mciSendString('close h',$null,0,$z); Write-Output 'SAVED'; Warm; $script:on=$false; $script:locked=$false; $script:stopNext=$false }
Warm
Write-Output 'ready'
while($true){
 if($hook){ $a=[KH]::Active } else { $a=$true; foreach($k in $ks){ if(([M.W]::GetAsyncKeyState($k) -band 0x8000) -eq 0){ $a=$false; break } } }
 if($a -and $on -and -not $locked -and $hook -and [KH]::IdleMs() -gt 2500){ [KH]::Reset(); $a=$false }
 $now=[Environment]::TickCount
 if($a -and -not $prevA){
  if($locked){ $stopNext=$true }
  else { $on=$true; [void][M.W]::mciSendString('record h',$null,0,$z); SetFlag 'rec'; Write-Output ('DOWN ' + [KH]::Fg()); $t0=$now }
 } elseif(-not $a -and $prevA){
  if($locked){ if($stopNext){ Fin } }
  elseif($on){
   $held=$now-$t0
   if($Lock -eq '1' -and $held -lt 300 -and ($now-$lastTap) -lt 700){ $locked=$true; $lastTap=-100000 }
   else { if($held -lt 300){ $lastTap=$now }; Fin }
  }
 }
 if($locked -and -not $stopNext -and ($now-$t0) -gt 600000){ Fin }
 $prevA=$a
 Start-Sleep -Milliseconds 3
}
