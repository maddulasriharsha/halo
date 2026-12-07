// Halo media helper for Windows: a small stand-in for media.ps1 that uses a fraction of the memory
// (no PowerShell). Reads the Windows media session (Spotify / Apple Music) and prints one JSON line
// per poll, exactly like media.ps1. Commands on stdin:
//   toggle | next | prev | seek <ms> | shuffle | repeat | vol <0-100> | lockimg <file> | lockbackup <file>
// Built with the C# compiler that comes with Windows (see tools/build-helper.js); C# 5, .NET Framework 4.
using System;
using System.Collections.Concurrent;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Windows.Foundation;
using Windows.Media;
using Windows.Media.Control;
using Windows.Storage;
using Windows.Storage.Streams;
using Windows.System.UserProfile;

// ---------- system volume and sound output (Core Audio) ----------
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
[StructLayout(LayoutKind.Sequential)] struct PKey { public Guid fmt; public int pid; }
[StructLayout(LayoutKind.Sequential)] struct PVar { public ushort vt; ushort r1, r2, r3; public IntPtr p; public IntPtr p2; }
[Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPropertyStore { int GetCount(out int n); int GetAt(int i, out PKey k); int GetValue(ref PKey k, out PVar v); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }

static class Vol {
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PVar v);
  static IMMDevice Dev() {
    var en = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator; IMMDevice dev;
    Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0, 1, out dev)); return dev;
  }
  static IAudioEndpointVolume Ep() {
    IAudioEndpointVolume ep; var id = typeof(IAudioEndpointVolume).GUID;
    Marshal.ThrowExceptionForHR(Dev().Activate(ref id, 23, IntPtr.Zero, out ep)); return ep;
  }
  public static float Get() { float v; Ep().GetMasterVolumeLevelScalar(out v); return v; }
  public static bool Muted() { bool m; Ep().GetMute(out m); return m; }
  public static void Set(float v) { Ep().SetMasterVolumeLevelScalar(Math.Max(0f, Math.Min(1f, v)), Guid.Empty); }
  // The sound output in use: its name and what kind it is (3 = headphones, 5 = headset).
  public static void Device(out int ff, out string name) {
    IPropertyStore ps; Marshal.ThrowExceptionForHR(Dev().OpenPropertyStore(0, out ps));
    var kn = new PKey { fmt = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
    var kf = new PKey { fmt = new Guid("1da5d803-d492-4edd-8c23-e0c0ffee7f0e"), pid = 0 };
    PVar v; name = ""; ff = 0;
    if (ps.GetValue(ref kn, out v) == 0) { if (v.vt == 31) name = Marshal.PtrToStringUni(v.p); PropVariantClear(ref v); }
    if (ps.GetValue(ref kf, out v) == 0) { if (v.vt == 19) ff = (int)v.p.ToInt64(); PropVariantClear(ref v); }
  }
}

// ---------- tiny JSON line writer ----------
class J {
  readonly StringBuilder sb = new StringBuilder("{"); bool first = true;
  J Key(string k) { if (!first) sb.Append(','); first = false; Str(k); sb.Append(':'); return this; }
  void Str(string s) {
    sb.Append('"');
    foreach (char c in s) {
      switch (c) {
        case '"': sb.Append("\\\""); break;
        case '\\': sb.Append("\\\\"); break;
        case '\n': sb.Append("\\n"); break;
        case '\r': sb.Append("\\r"); break;
        case '\t': sb.Append("\\t"); break;
        default: if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4")); else sb.Append(c); break;
      }
    }
    sb.Append('"');
  }
  public J S(string k, string v) { Key(k); if (v == null) sb.Append("null"); else Str(v); return this; }
  public J N(string k, long v) { Key(k); sb.Append(v); return this; }
  public J B(string k, bool v) { Key(k); sb.Append(v ? "true" : "false"); return this; }
  public override string ToString() { return sb.ToString() + "}"; }
}

static class Program {
  static TextWriter outw;
  static void Out(J j) { outw.WriteLine(j.ToString()); outw.Flush(); }
  // Waits for a Windows call to finish (at most ms). Done by hand so the helper builds with the compiler
  // that comes with Windows, without the Windows SDK (whose Completed callbacks don't fire from here),
  // so it checks every few milliseconds; these calls finish in well under a frame.
  static bool Done(IAsyncInfo op, int ms) {
    int start = Environment.TickCount;
    while (op.Status == AsyncStatus.Started) {
      if (Environment.TickCount - start > ms) { try { op.Cancel(); } catch { } return false; }
      Thread.Sleep(2);
    }
    return op.Status == AsyncStatus.Completed;
  }
  static T Wait<T>(IAsyncOperation<T> op, int ms) { return Done(op, ms) ? op.GetResults() : default(T); }
  static bool WaitAction(IAsyncAction op, int ms) { return Done(op, ms); }
  static readonly Regex musicApps = new Regex("spotify|applemusic|itunes", RegexOptions.IgnoreCase);
  static GlobalSystemMediaTransportControlsSessionManager mgr;

  static GlobalSystemMediaTransportControlsSession GetSession() {
    GlobalSystemMediaTransportControlsSession firstMusic = null;
    foreach (var s in mgr.GetSessions()) {
      if (!musicApps.IsMatch(s.SourceAppUserModelId ?? "")) continue;
      if (s.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing) return s;
      if (firstMusic == null) firstMusic = s;
    }
    return firstMusic;
  }

  static byte[] ReadAll(IRandomAccessStream st, int ms) {
    uint size = (uint)st.Size; if (size == 0) return null;
    var r = new DataReader(st.GetInputStreamAt(0));
    Wait(r.LoadAsync(size), ms);
    var b = new byte[size]; r.ReadBytes(b); return b;
  }

  static string GetCover(IRandomAccessStreamReference thumb) {
    if (thumb == null) return null;
    try {
      var st = Wait(thumb.OpenReadAsync(), 800); if (st == null) return null;
      using (st) {
        var b = ReadAll(st, 800); if (b == null) return null;
        string mime = b[0] == 137 ? "image/png" : "image/jpeg";
        return "data:" + mime + ";base64," + Convert.ToBase64String(b);
      }
    } catch { return null; }
  }

  // Sets the Windows lock screen picture (the classic LockScreen API still works for desktop apps).
  static void SetLockImage(string file) {
    try {
      var sf = Wait(StorageFile.GetFileFromPathAsync(file), 4000);
      if (sf == null) throw new Exception("could not open " + file);
      bool ok = WaitAction(LockScreen.SetImageFileAsync(sf), 8000);
      Out(new J().S("type", "lockimg").B("ok", ok).S("file", file));
    } catch (Exception e) {
      Out(new J().S("type", "lockimg").B("ok", false).S("file", file).S("error", e.Message));
    }
  }
  // Saves the current lock screen picture so it can be put back later.
  static void SaveLockImage(string file) {
    try { var b = ReadAll(LockScreen.GetImageStream(), 4000); if (b != null) File.WriteAllBytes(file, b); } catch { }
  }

  static long Now() { return DateTimeOffset.Now.ToUnixTimeMilliseconds(); }

  static void Command(string cmd, GlobalSystemMediaTransportControlsSession session, bool volOk) {
    if (cmd.StartsWith("lockimg ")) { SetLockImage(cmd.Substring(8)); return; }
    if (cmd.StartsWith("lockbackup ")) { SaveLockImage(cmd.Substring(11)); return; }
    if (cmd.StartsWith("vol ")) { if (volOk) try { Vol.Set(float.Parse(cmd.Substring(4), System.Globalization.CultureInfo.InvariantCulture) / 100f); } catch { } return; }
    if (session == null) return;
    try {
      var parts = cmd.Trim().Split(' ');
      switch (parts[0]) {
        case "toggle": Wait(session.TryTogglePlayPauseAsync(), 4000); break;
        case "next": Wait(session.TrySkipNextAsync(), 4000); break;
        case "prev": Wait(session.TrySkipPreviousAsync(), 4000); break;
        case "seek": Wait(session.TryChangePlaybackPositionAsync(long.Parse(parts[1]) * 10000), 4000); break;
        case "shuffle": {
          var on = session.GetPlaybackInfo().IsShuffleActive;
          Wait(session.TryChangeShuffleActiveAsync(!(on == true)), 4000); break;
        }
        case "repeat": { // off -> whole list -> this song -> off
          var m = session.GetPlaybackInfo().AutoRepeatMode;
          var next = m == MediaPlaybackAutoRepeatMode.List ? MediaPlaybackAutoRepeatMode.Track
                   : m == MediaPlaybackAutoRepeatMode.Track ? MediaPlaybackAutoRepeatMode.None : MediaPlaybackAutoRepeatMode.List;
          Wait(session.TryChangeAutoRepeatModeAsync(next), 4000); break;
        }
      }
    } catch { }
  }

  static int Main() {
    var utf8 = new UTF8Encoding(false);
    outw = new StreamWriter(Console.OpenStandardOutput(), utf8);
    var stdin = new StreamReader(Console.OpenStandardInput(), utf8);
    var cmds = new BlockingCollection<string>();
    var reader = new Thread(() => {
      try { string l; while ((l = stdin.ReadLine()) != null) cmds.Add(l); } catch { }
      cmds.Add(null); // Halo closed the pipe: time to go
    });
    reader.IsBackground = true; reader.Start();

    bool volOk = false; try { Vol.Get(); volOk = true; } catch { }
    string lastVol = "", lastDev = null; int devAt = Environment.TickCount - 5000;

    mgr = Wait(GlobalSystemMediaTransportControlsSessionManager.RequestAsync(), 4000);
    if (mgr == null) { Out(new J().S("type", "error").S("message", "no media session manager")); return 2; }

    string lastKey = "", lastCover = null, prevCover = null, prevAlbum = "", curAlbum = "";
    int coverAt = 0, songAt = 0, coverTries = 0;

    while (true) {
      GlobalSystemMediaTransportControlsSession session = null;
      try { session = GetSession(); } catch { }

      string cmd;
      while (cmds.TryTake(out cmd)) { if (cmd == null) return 0; Command(cmd, session, volOk); }

      if (volOk) {
        try {
          long v = (long)Math.Round(Vol.Get() * 100); bool mu = Vol.Muted();
          string vk = v + "|" + mu;
          if (vk != lastVol) { lastVol = vk; Out(new J().S("type", "vol").N("v", v).B("mute", mu)); }
        } catch { }
        if (Environment.TickCount - devAt > 2000) {
          devAt = Environment.TickCount;
          try {
            int ff; string name; Vol.Device(out ff, out name); string d = ff + "|" + name;
            if (d != lastDev) { lastDev = d; Out(new J().S("type", "dev").N("ff", ff).S("name", name)); }
          } catch { }
        }
      }

      if (session == null) {
        lastKey = "";
        Out(new J().S("type", "none"));
      } else {
        try {
          var props = Wait(session.TryGetMediaPropertiesAsync(), 4000);
          var tl = session.GetTimelineProperties();
          var info = session.GetPlaybackInfo();
          string title = props != null ? props.Title ?? "" : "", artist = props != null ? props.Artist ?? "" : "", album = props != null ? props.AlbumTitle ?? "" : "";
          string key = title + "|" + artist, cover = null;
          int tick = Environment.TickCount;
          if (key != lastKey && title != "") {
            lastKey = key;
            prevCover = lastCover; prevAlbum = curAlbum; // the song that just ended
            curAlbum = album; lastCover = null;
            coverTries = 0; coverAt = tick - 10000; songAt = tick;
          }
          // Players publish the new title first and the new picture a moment later, so for the first
          // 6 seconds of a song keep re-reading it and send it again whenever it changes. A picture that is
          // still the previous song's (and that song was from another album) is not taken as this song's.
          int age = tick - songAt;
          if (title != "" && (age < 6000 || lastCover == null) && coverTries < 24 && tick - coverAt > 600) {
            coverTries++; coverAt = tick;
            string c = GetCover(props.Thumbnail);
            if (c != null) {
              bool sameAlbum = curAlbum != "" && curAlbum == prevAlbum;
              bool stale = c == prevCover && !sameAlbum && age < 6000;
              if (!stale && c != lastCover) { lastCover = c; cover = c; }
            }
          }
          long upd = 0; try { upd = tl.LastUpdatedTime.ToUnixTimeMilliseconds(); } catch { }
          Out(new J().S("type", "state").S("app", session.SourceAppUserModelId).S("title", title).S("artist", artist).S("album", album)
            .S("status", info.PlaybackStatus.ToString())
            .N("pos", (long)Math.Round(tl.Position.TotalMilliseconds)).N("dur", (long)Math.Round(tl.EndTime.TotalMilliseconds))
            .N("upd", upd).N("now", Now()).S("cover", cover)
            .B("shuffle", info.IsShuffleActive == true).S("repeat", info.AutoRepeatMode.HasValue ? info.AutoRepeatMode.Value.ToString() : ""));
        } catch (Exception e) {
          Out(new J().S("type", "error").S("message", e.Message));
        }
      }
      Thread.Sleep(300);
    }
  }
}
