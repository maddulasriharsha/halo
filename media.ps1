# Halo media helper: reads the Windows media session (Spotify / Apple Music)
# and prints one JSON line per poll. Reads commands from stdin:
#   toggle | next | prev | seek <ms> | shuffle | repeat
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding  = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]

function Await($op, [Type]$type, [int]$ms = 4000) {
  $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  [void]$task.Wait($ms)
  if ($task.IsCompleted) { return $task.Result } else { return $null }
}

[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
[void][Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType = WindowsRuntime]
[void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
[void][Windows.System.UserProfile.LockScreen, Windows.System.UserProfile, ContentType = WindowsRuntime]
[void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]

$asTaskAction = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]

# Sets the Windows lock screen picture (the classic LockScreen API still works for desktop apps).
function Set-LockImage($file) {
  try {
    $sf = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($file)) ([Windows.Storage.StorageFile])
    $t = $asTaskAction.Invoke($null, @([Windows.System.UserProfile.LockScreen]::SetImageFileAsync($sf)))
    [void]$t.Wait(8000)
    Out-Json @{ type = 'lockimg'; ok = ($t.Status -eq 'RanToCompletion'); file = $file }
  } catch { Out-Json @{ type = 'lockimg'; ok = $false; file = $file; error = "$_" } }
}

# Saves the current lock screen picture so it can be put back later.
function Save-LockImage($file) {
  try {
    $st = [Windows.System.UserProfile.LockScreen]::GetImageStream()
    $ias = [Windows.Storage.Streams.IRandomAccessStream]
    $size = [uint32]$ias.GetProperty('Size').GetValue($st)
    $r = [Windows.Storage.Streams.DataReader]::new($ias.GetMethod('GetInputStreamAt').Invoke($st, @([uint64]0)))
    [void](Await ($r.LoadAsync($size)) ([uint32]))
    $b = New-Object byte[] $size; $r.ReadBytes($b)
    [IO.File]::WriteAllBytes($file, $b)
  } catch { }
}

# System volume (Core Audio), for the island's volume display and the sleep timer's fade-out.
$volOk = $false
try {
  Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, IntPtr activationParams, out IAudioEndpointVolume aev); int OpenPropertyStore(int access, out IPropertyStore props); }
[StructLayout(LayoutKind.Sequential)] public struct PKey { public Guid fmt; public int pid; }
[StructLayout(LayoutKind.Sequential)] public struct PVar { public ushort vt; ushort r1, r2, r3; public IntPtr p; public IntPtr p2; }
[Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPropertyStore { int GetCount(out int n); int GetAt(int i, out PKey k); int GetValue(ref PKey k, out PVar v); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
public static class HaloVol {
  static IAudioEndpointVolume Ep() {
    var en = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator; IMMDevice dev = null;
    Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0, 1, out dev));
    IAudioEndpointVolume ep = null; var id = typeof(IAudioEndpointVolume).GUID;
    Marshal.ThrowExceptionForHR(dev.Activate(ref id, 23, IntPtr.Zero, out ep)); return ep;
  }
  public static float Get() { float v = -1; Ep().GetMasterVolumeLevelScalar(out v); return v; }
  public static bool Muted() { bool m = false; Ep().GetMute(out m); return m; }
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PVar v);
  // The sound output in use: its name and what kind it is (3 = headphones, 5 = headset), for the island.
  public static string Device() {
    var en = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator; IMMDevice dev = null;
    Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0, 1, out dev));
    IPropertyStore ps = null; Marshal.ThrowExceptionForHR(dev.OpenPropertyStore(0, out ps));
    var kn = new PKey { fmt = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
    var kf = new PKey { fmt = new Guid("1da5d803-d492-4edd-8c23-e0c0ffee7f0e"), pid = 0 };
    PVar v; string name = ""; int ff = 0;
    if (ps.GetValue(ref kn, out v) == 0) { if (v.vt == 31) name = Marshal.PtrToStringUni(v.p); PropVariantClear(ref v); }
    if (ps.GetValue(ref kf, out v) == 0) { if (v.vt == 19) ff = (int)v.p.ToInt64(); PropVariantClear(ref v); }
    return ff + "|" + name;
  }
  public static void Set(float v) { Ep().SetMasterVolumeLevelScalar(Math.Max(0f, Math.Min(1f, v)), Guid.Empty); }
}
"@
  [void][HaloVol]::Get(); $volOk = $true
} catch { }
$lastVol = ''; $lastDev = $null; $devAt = 0

$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) `
             ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])

$musicApps = 'spotify|applemusic|itunes'

function Get-Session {
  $all = @($mgr.GetSessions())
  $music = @($all | Where-Object { $_.SourceAppUserModelId -match $musicApps })
  $playing = @($music | Where-Object { "$($_.GetPlaybackInfo().PlaybackStatus)" -eq 'Playing' })
  if ($playing.Count -gt 0) { return $playing[0] }
  if ($music.Count -gt 0) { return $music[0] }
  return $null
}

function Get-Cover($thumb) {
  if ($null -eq $thumb) { return $null }
  try {
    $stream = Await ($thumb.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType]) 800
    if ($null -eq $stream) { return $null }
    # PowerShell's COM adapter can't see the stream's interface members, so go through reflection.
    $ias = [Windows.Storage.Streams.IRandomAccessStream]
    $size = [uint32]$ias.GetProperty('Size').GetValue($stream)
    if ($size -eq 0) { return $null }
    $inStream = $ias.GetMethod('GetInputStreamAt').Invoke($stream, @([uint64]0))
    $reader = [Windows.Storage.Streams.DataReader]::new($inStream)
    [void](Await ($reader.LoadAsync($size)) ([uint32]) 800)
    $bytes = New-Object byte[] $size
    $reader.ReadBytes($bytes)
    $mime = if ($bytes[0] -eq 137) { 'image/png' } else { 'image/jpeg' }
    return "data:$mime;base64," + [Convert]::ToBase64String($bytes)
  } catch { return $null }
}

function Out-Json($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 3)); [Console]::Out.Flush() }

$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$pending = $stdin.ReadLineAsync()
$lastKey = ''
$lastCover = $null
$coverAt = 0
$songAt = 0
$prevCover = $null
$prevAlbum = ''
$curAlbum = ''

while ($true) {
  $session = $null
  try { $session = Get-Session } catch { }

  # Commands from Electron
  if ($pending.IsCompleted) {
    $cmd = $pending.Result
    if ($null -eq $cmd) { exit 0 }
    if ($cmd.StartsWith('lockimg ')) { Set-LockImage $cmd.Substring(8) }
    elseif ($cmd.StartsWith('lockbackup ')) { Save-LockImage $cmd.Substring(11) }
    elseif ($cmd.StartsWith('vol ')) { if ($volOk) { try { [HaloVol]::Set([float]$cmd.Substring(4) / 100) } catch { } } }
    elseif ($session) {
      try {
        $parts = $cmd.Trim().Split(' ')
        switch ($parts[0]) {
          'toggle' { [void](Await ($session.TryTogglePlayPauseAsync()) ([bool])) }
          'next'   { [void](Await ($session.TrySkipNextAsync()) ([bool])) }
          'prev'   { [void](Await ($session.TrySkipPreviousAsync()) ([bool])) }
          'seek'   { [void](Await ($session.TryChangePlaybackPositionAsync([long]$parts[1] * 10000)) ([bool])) }
          'shuffle' { $on = $session.GetPlaybackInfo().IsShuffleActive; [void](Await ($session.TryChangeShuffleActiveAsync(-not ($on -eq $true))) ([bool])) }
          'repeat' { # off -> whole list -> this song -> off
            $m = "$($session.GetPlaybackInfo().AutoRepeatMode)"
            $next = if ($m -eq 'List') { [Windows.Media.MediaPlaybackAutoRepeatMode]::Track } elseif ($m -eq 'Track') { [Windows.Media.MediaPlaybackAutoRepeatMode]::None } else { [Windows.Media.MediaPlaybackAutoRepeatMode]::List }
            [void](Await ($session.TryChangeAutoRepeatModeAsync($next)) ([bool])) }
        }
      } catch { }
    }
    $pending = $stdin.ReadLineAsync()
  }

  if ($volOk) {
    try {
      $v = [math]::Round([HaloVol]::Get() * 100); $mu = [HaloVol]::Muted()
      $vk = "$v|$mu"
      if ($vk -ne $lastVol) { $lastVol = $vk; Out-Json @{ type = 'vol'; v = $v; mute = $mu } }
    } catch { }
    if (([Environment]::TickCount - $devAt) -gt 2000) {
      $devAt = [Environment]::TickCount
      try { $d = [HaloVol]::Device(); if ($d -ne $lastDev) { $lastDev = $d; $i = $d.IndexOf('|'); Out-Json @{ type = 'dev'; ff = [int]$d.Substring(0, $i); name = $d.Substring($i + 1) } } } catch { }
    }
  }

  if ($null -eq $session) {
    if ($lastKey -ne '') { $lastKey = '' }
    Out-Json @{ type = 'none' }
  } else {
    try {
      $props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $tl = $session.GetTimelineProperties()
      $info = $session.GetPlaybackInfo()
      $key = "$($props.Title)|$($props.Artist)"
      $cover = $null
      $tick = [Environment]::TickCount
      if ($key -ne $lastKey -and $props.Title) {
        $lastKey = $key
        $prevCover = $lastCover; $prevAlbum = $curAlbum   # the song that just ended
        $curAlbum = "$($props.AlbumTitle)"
        $lastCover = $null
        $coverTries = 0; $coverAt = 0; $songAt = $tick
      }
      # Players publish the new title first and the new picture a moment later, so for the first
      # 6 seconds of a song keep re-reading it and send it again whenever it changes. A picture that is
      # still the previous song's (and that song was from another album) is not taken as this song's.
      $age = $tick - $songAt
      if ($props.Title -and ($age -lt 6000 -or $null -eq $lastCover) -and $coverTries -lt 24 -and ($tick - $coverAt) -gt 600) {
        $coverTries++; $coverAt = $tick
        $c = Get-Cover $props.Thumbnail
        if ($c) {
          $sameAlbum = $curAlbum -and ($curAlbum -eq $prevAlbum)
          $stale = ($c -ceq $prevCover) -and -not $sameAlbum -and $age -lt 6000
          if (-not $stale -and $c -cne $lastCover) { $lastCover = $c; $cover = $c }
        }
      }
      $upd = 0
      try { $upd = $tl.LastUpdatedTime.ToUnixTimeMilliseconds() } catch { }
      Out-Json @{
        type    = 'state'
        app     = $session.SourceAppUserModelId
        title   = $props.Title
        artist  = $props.Artist
        album   = $props.AlbumTitle
        status  = "$($info.PlaybackStatus)"
        pos     = [math]::Round($tl.Position.TotalMilliseconds)
        dur     = [math]::Round($tl.EndTime.TotalMilliseconds)
        upd     = $upd
        now     = [DateTimeOffset]::Now.ToUnixTimeMilliseconds()
        cover   = $cover
        shuffle = ($info.IsShuffleActive -eq $true)
        repeat  = "$($info.AutoRepeatMode)"
      }
    } catch {
      Out-Json @{ type = 'error'; message = "$_" }
    }
  }
  Start-Sleep -Milliseconds 300
}
