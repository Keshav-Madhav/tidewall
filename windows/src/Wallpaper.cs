using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Tidewall;

/// One display's wall: a borderless window in the desktop layer, behind the icons, showing a theme page in WebView2.
/// The page hears where the windows are (in its device pixels) and says when it's ready.
internal sealed class Wallpaper : Form
{
    public const string Host = "tidewall.local";
    /// The Settings window's preview: the same pages, served at an origin of their own, so the page can sandbox it (a
    /// wall page in the preview then can't reach the Settings page around it).
    public const string PreviewHost = "preview.tidewall.local";
    static Task<CoreWebView2Environment>? environment;
    public static CoreWebView2Environment? SharedEnvironment => environment is { IsCompletedSuccessfully: true } t ? t.Result : null;

    /// One browser for every wall and the Settings window (its data in %LOCALAPPDATA%\TidewallData\WebView2). Made once
    /// (walls starting together share the one being made), and again after its browser has gone or failed to start.
    public static Task<CoreWebView2Environment> EnvironmentAsync()
    {
        if (environment is null || environment.IsFaulted || environment.IsCanceled) environment = Create();
        return environment;

        static async Task<CoreWebView2Environment> Create()
        {
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Config.DataDir, "WebView2"),
                new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required --disable-features=msSmartScreenProtection" +
                    (Args.Value("--cdp") is { } port ? $" --remote-debugging-port={int.Parse(port)}" : "")));   // tests: drive the pages from outside
            // its browser ended (it failed, or every page using it closed: away, all still pictures): the next page needs a new one
            env.BrowserProcessExited += (_, e) => { Log.Write($"browser process {e.BrowserProcessId} ended ({e.BrowserProcessExitKind})"); Forget(env); };
            return env;
        }
    }

    static void Forget(CoreWebView2Environment env) { if (SharedEnvironment == env) environment = null; }

    /// A wall couldn't start: if that's because the shared browser has gone, the next start makes a new one.
    public static void ForgetEnvironmentIfDead()
    {
        if (environment is { IsCompleted: false }) return;                // (still being made)
        if (SharedEnvironment is not { } env) { environment = null; return; }
        try { if (env.GetProcessInfos().Any(p => p.Kind == CoreWebView2ProcessKind.Browser)) return; }
        catch (Exception) { }
        Log.Write("the shared browser has gone: a new one for the next wall");
        Forget(env);
    }

    readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Paper };
    readonly string theme;
    /// The display this wall is drawn on.
    public Display Screen { get; private set; }
    public Rectangle Frame => Screen.Bounds;
    public bool Ready { get; private set; }
    public bool Paused { get; private set; }
    public bool WantsCursor { get; private set; } = true;
    public string Theme => theme;
    /// The variant the page opens with, decided when the wall is made (a change of it, or of its default, starts this wall
    /// again; unset until the page loaded, a wall still starting read as stale and was replaced again, and again).
    public string? LoadedVariant { get; }
    public event Action<Wallpaper>? BecameReady;
    /// Its browser went (the browser process itself, not only the page's): this wall can't come back, only be replaced.
    public event Action<Wallpaper>? Died;
    /// Its page has shown (it was ready once): what's on screen is this wall's, not the wallpaper it faded in over.
    public bool Seen { get; private set; }
    /// When its page first drew on show (not resting): the memory watch counts its page process settled from there.
    public DateTime? ShownSince { get; private set; }
    public void MarkShown() => ShownSince ??= DateTime.UtcNow;

    /// Whether a frame the browser reports is this wall's page: its main frame (or, where the browser gives no frame
    /// ids, its address).
    public bool Holds(CoreWebView2FrameInfo f)
    {
        if (web.IsDisposed || web.CoreWebView2 is not { } core) return false;
        try { uint id = core.FrameId; if (id != 0 && f.FrameId != 0) return id == f.FrameId; } catch (Exception) { }
        try { return f.Source == core.Source; } catch (Exception) { return false; }
    }

    string lastWindows = "", lastIcons = "", lastDesk = "";
    DateTime started = DateTime.UtcNow;

    public Wallpaper(Display screen, string theme)
    {
        Screen = screen;
        this.theme = theme;
        LoadedVariant = Config.Variant(theme);
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        Bounds = screen.Bounds;
        BackColor = web.DefaultBackgroundColor;
        Controls.Add(web);
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var p = base.CreateParams;
            p.ExStyle |= (int)(Native.WS_EX_TOOLWINDOW | Native.WS_EX_NOACTIVATE);   // never in Alt+Tab, never takes focus
            return p;
        }
    }

    /// The wall this one replaces: this one starts beneath it, and it's closed once this one is ready.
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public Wallpaper? Replacing { get; set; }

    bool fadeIn;
    string? hideScript;
    CoreWebView2Environment? browser;   // (the browser this wall's page lives in)
    readonly List<DateTime> crashes = [];
    static readonly Color Paper = Color.FromArgb(239, 228, 204);

    public async Task StartAsync(DesktopLayer.Host layer)
    {
        var t0 = DateTime.UtcNow;
        // the first wall on a display (not one replacing another, or replacing one whose page never showed): until its
        // page is ready, what was there before (your own wallpaper) rather than a blank colour, and then the wall fades in
        // over it, as on the Mac
        fadeIn = Replacing is not { IsDisposed: false, Seen: true } && !Args.Has("--test");
        if (fadeIn) ShowDesktopPicture();
        // into the desktop layer before it's shown: shown first, it was for a moment a full-screen window over your apps.
        // (Its page's window is made now too, while it's still a window of its own on its display, as it was before.)
        _ = web.Handle;
        var below = Replacing is { IsDisposed: false } r ? r.Handle : default;
        DesktopLayer.Attach(Handle, layer, Screen.Bounds, below, show: false);
        Show();
        DesktopLayer.Attach(Handle, layer, Screen.Bounds, below, reorder: true);   // (and certainly in its place among the desktop's windows)
        started = t0;

        browser = await EnvironmentAsync();
        await web.EnsureCoreWebView2Async(browser);
        var core = web.CoreWebView2;
        // (the page's root doesn't exist yet when this runs: it's hidden as soon as it does; and only on this first load,
        // so a reload later, a lost GPU context say, never starts hidden)
        if (fadeIn) hideScript = await core.AddScriptToExecuteOnDocumentCreatedAsync(
            "(()=>{const h=()=>{const e=document.documentElement;if(e){e.style.opacity='0';setTimeout(()=>{if(e.style.opacity==='0'&&!e.getAnimations().length)e.style.opacity=''},8000);return true}};" +
            "if(!h())new MutationObserver((_,o)=>{if(h())o.disconnect()}).observe(document,{childList:true})})()");   // (and it shows itself after 8 s, whatever else happens)
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreDevToolsEnabled = Args.Has("--devtools");
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.SetVirtualHostNameToFolderMapping(Host, Config.ThemesRoot, CoreWebView2HostResourceAccessKind.Allow);

        await core.AddScriptToExecuteOnDocumentCreatedAsync(PageScripts.Bridge);
        await core.AddScriptToExecuteOnDocumentCreatedAsync(PageScripts.Early(Config.Fps, maxHz: RefreshRate(), Config.Tier, Res));
        core.DOMContentLoaded += (_, _) => _ = core.ExecuteScriptAsync(PageScripts.Late);
        core.WebMessageReceived += (_, e) => Received(e.TryGetWebMessageAsString());
        await WatchConsole(core);
        core.ProcessFailed += (_, e) =>
        {
            Ready = false;
            if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited)
            {
                // the browser itself went: this web view is closed for good (Reload throws); the app makes the wall again,
                // in a new browser
                Log.Write($"[{theme}] its browser process ended ({e.Reason}, exit code {e.ExitCode})");
                if (browser != null) Forget(browser);
                BeginInvoke(() => Died?.Invoke(this));
                return;
            }
            // as on the Mac: failing over and over (three times in a minute), give the system 10 s before trying again
            var now = DateTime.UtcNow;
            crashes.RemoveAll(t => (now - t).TotalSeconds > 60); crashes.Add(now);
            int wait = crashes.Count > 2 ? 10000 : 0;
            Log.Write($"[{theme}] web process failed ({e.ProcessFailedKind}); reloading{(wait > 0 ? " in 10 s" : "")}");
            _ = Task.Delay(wait).ContinueWith(_ => BeginInvoke(() =>
            {
                if (IsDisposed || web.CoreWebView2 == null) return;
                try { web.CoreWebView2.Reload(); }
                catch (Exception x) { Log.Write($"[{theme}] could not reload ({x.GetType().Name}): made again"); Died?.Invoke(this); }
            }));
        };

        var variant = LoadedVariant is { } v ? "&v=" + Uri.EscapeDataString(v) : "";
        core.Navigate($"https://{Host}/{Config.Page(theme)}.html?wallpaper=1{variant}{Home.Query}");   // (the place: Celestial Atlas draws its sky)
    }

    public int RefreshRate()
    {
        // the display's refresh rate, for the page's frame pacer (it draws at most this fast while things move)
        var mode = new DEVMODE { dmSize = (short)System.Runtime.InteropServices.Marshal.SizeOf<DEVMODE>() };
        return EnumDisplaySettings(Screen.Device, -1, ref mode) && mode.dmDisplayFrequency > 1 ? mode.dmDisplayFrequency : 60;
    }

    /// The page's console errors and uncaught exceptions, in Tidewall's log (a wall that fails quietly is still caught):
    /// what was said and where, without the event's timestamp, so the log can count a warning repeated every frame
    /// rather than write it every time.
    async Task WatchConsole(CoreWebView2 core)
    {
        await core.CallDevToolsProtocolMethodAsync("Runtime.enable", "{}");
        core.GetDevToolsProtocolEventReceiver("Runtime.exceptionThrown").DevToolsProtocolEventReceived += (_, e) =>
            Log.Write($"[{theme}] JSERR exception {Clip(ExceptionText(e.ParameterObjectAsJson))}");
        core.GetDevToolsProtocolEventReceiver("Runtime.consoleAPICalled").DevToolsProtocolEventReceived += (_, e) =>
        {
            if (e.ParameterObjectAsJson.Contains("\"type\":\"error\"") || e.ParameterObjectAsJson.Contains("\"type\":\"warning\""))
                Log.Write($"[{theme}] console {Clip(ConsoleText(e.ParameterObjectAsJson))}");
        };
    }

    static string Clip(string s) => s.Length > 600 ? s[..600] + "…" : s;

    /// "warning: the message (page.html:12)" from a Runtime.consoleAPICalled event (its raw JSON if it can't be read).
    static string ConsoleText(string json)
    {
        try
        {
            using var d = JsonDocument.Parse(json);
            var r = d.RootElement;
            var text = string.Join(" ", r.GetProperty("args").EnumerateArray().Select(a =>
                a.TryGetProperty("value", out var v) ? v.ToString() : a.TryGetProperty("description", out var s) ? s.GetString() : a.GetProperty("type").GetString()));
            return $"{r.GetProperty("type").GetString()}: {text}{Where(r)}";
        }
        catch (Exception) { return json; }
    }

    /// The exception's own description (its message and stack) from a Runtime.exceptionThrown event.
    static string ExceptionText(string json)
    {
        try
        {
            using var d = JsonDocument.Parse(json);
            var x = d.RootElement.GetProperty("exceptionDetails");
            var text = x.TryGetProperty("exception", out var ex) && ex.TryGetProperty("description", out var desc) ? desc.GetString() : x.GetProperty("text").GetString();
            var url = x.TryGetProperty("url", out var u) ? u.GetString() : null;
            return $"{text}{(url is { Length: > 0 } ? $" ({url[(url.LastIndexOf('/') + 1)..]}:{x.GetProperty("lineNumber").GetInt32() + 1})" : "")}";
        }
        catch (Exception) { return json; }
    }

    static string Where(JsonElement r)
    {
        if (!r.TryGetProperty("stackTrace", out var st) || !st.TryGetProperty("callFrames", out var frames) || frames.GetArrayLength() == 0) return "";
        var f = frames[0]; var url = f.GetProperty("url").GetString() ?? "";
        return $" ({url[(url.LastIndexOf('/') + 1)..]}:{f.GetProperty("lineNumber").GetInt32() + 1})";
    }

    void Received(string message)
    {
        int sep = message.IndexOf('\u0001');
        var body = sep >= 0 ? message[(sep + 1)..] : message;
        switch (body)
        {
            case "ready":
                Ready = true; Seen = true; readyAt = DateTime.UtcNow;
                lastWindows = lastIcons = lastDesk = lastDeskIcons = lastArea = "";
                SendDesk();
                Send($"{{\"t\":\"me\",\"seed\":{Config.Seed}}}");
                if (Pace != 1) Send($"{{\"t\":\"pace\",\"k\":{Pace}}}");
                Paused = false; LaidOut = false;                           // (it's told to rest after its first layout: Dispatch)
                if (fadeIn) { fadeIn = false; FadeIn(); }
                else Unhide();                                             // (never left hidden, whatever order a busy start took)
                Log.Write($"[{theme}] ready on {Screen.Name} {Screen.Bounds} scale {PixelScale:0.##} in {(DateTime.UtcNow - started).TotalSeconds:0.0} s");
                BecameReady?.Invoke(this);
                break;
            case "nocursor":
                WantsCursor = false;
                break;
            case "patched":
                break;
            default:
                if (body.StartsWith("JSERR") || body.StartsWith("NOTE")) Log.Write($"[{theme}] {body}");
                break;
        }
    }

    public void Send(string json, bool live = false)
    {
        if (!Ready || IsDisposed || web.IsDisposed || web.CoreWebView2 == null) return;   // (a wall already closed: nothing to tell)
        var literal = JsonSerializer.Serialize(json);
        _ = web.CoreWebView2.ExecuteScriptAsync($"window.__live={(live ? "true" : "false")};window.__hostSend({literal});window.__live=false;");
    }

    /// This display's scale (its device pixels per page pixel).
    public double PixelScale => DeviceDpi / 96.0;
    /// Optimize for ▸ Performance draws fewer pixels: the page's devicePixelRatio is scaled by this, so its device-pixel
    /// messages are too.
    readonly double Res = Config.TierRes;
    int D(double v) => (int)Math.Round(v * Res);

    /// Where this display sits among the others, in page pixels.
    /// This wall alone: a world of one.
    WorldPart Alone => new(Screen, PixelScale, new RectangleF(0, 0, (float)(Screen.Bounds.Width / PixelScale), (float)(Screen.Bounds.Height / PixelScale)));

    /// Where this display sits in its world, all in points (the page's own pixels), as the Mac says it.
    public void SendDesk(IReadOnlyList<WorldPart>? world = null)
    {
        world ??= [Alone];
        var frames = world.Select(p => p.Points).ToList();
        var u = frames.Aggregate(frames[0], RectangleF.Union);
        static int Px(double v) => (int)Math.Round(v);
        var fr = string.Join(",", frames.Select(f => $"[{Px(f.X - u.X)},{Px(f.Y - u.Y)},{Px(f.Width)},{Px(f.Height)}]"));
        int i = world.ToList().FindIndex(p => p.Screen.Name == Screen.Name);
        var me = i >= 0 ? frames[i] : frames[0];
        var main = world.FirstOrDefault(p => p.Screen.Primary)?.Points ?? me;
        var msg = $"{{\"t\":\"desk\",\"fr\":[{fr}],\"x\":{Px(me.X - u.X)},\"y\":{Px(me.Y - u.Y)},\"w\":{Px(me.Width)},\"h\":{Px(me.Height)}," +
                  $"\"uw\":{Px(u.Width)},\"uh\":{Px(u.Height)},\"i\":{Math.Max(0, i)},\"n\":{frames.Count}," +
                  $"\"mx\":{Px(main.X + main.Width / 2.0 - u.X)},\"my\":{Px(main.Y + main.Height / 2.0 - u.Y)},\"mw\":{Px(main.Width)},\"mh\":{Px(main.Height)}}}";
        if (msg == lastDesk) return;
        lastDesk = msg;
        lastDeskIcons = "";                                                // (pages place icons by their world offset, which may have moved)
        Send(msg);
    }

    /// The windows over this display (screen pixels in), as the page wants them: its own device pixels.
    /// It has been told the windows at least once since its page came up.
    public bool LaidOut { get; private set; }

    public void SendWindows(IReadOnlyList<TrackedWindow> windows, bool live)
    {
        LaidOut = true;
        var f = Frame;
        var mine = windows.Where(w => w.Bounds.IntersectsWith(f)).ToList();
        string Box(Rectangle r) => $"[{D(r.Left - f.Left)},{D(r.Top - f.Top)},{D(r.Right - f.Left)},{D(r.Bottom - f.Top)}]";
        var names = JsonSerializer.Serialize(mine.Select(w => w.Name).ToArray());
        var wins = $"{{\"t\":\"windows\",\"live\":{(live ? "true" : "false")},\"r\":[{string.Join(",", mine.Select(w => Box(w.Bounds)))}],\"n\":{names},\"sm\":[{string.Join(",", mine.Select(_ => "0"))}]}}";
        if (wins != lastWindows) { lastWindows = wins; Send(wins, live); }
        // the part of the display you see the wallpaper in (above the taskbar): a wall that sets things on the ground
        // (Snowfall's bank of snow) puts them on this bottom edge
        var wa = Screen.WorkingArea;
        var area = $"{{\"t\":\"area\",\"r\":{Box(wa)}}}";
        if (area != lastArea) { lastArea = area; Send(area); }
        int m = (int)Math.Round(Config.Margin * PixelScale);   // the room the scene keeps around each window, in page pixels
        var icons = $"{{\"t\":\"icons\",\"vis\":true,\"live\":{(live ? "true" : "false")},\"r\":[{string.Join(",", mine.Select(w => Box(Rectangle.Inflate(w.Bounds, m, m))))}]}}";
        if (icons != lastIcons) { lastIcons = icons; Send(icons, live); }
    }

    /// The desktop icons in this wall's world (screen pixels in), as the page wants them: its own device pixels.
    /// The desktop's icons across its world, in this display's own device pixels (an icon on a display with another
    /// scale goes through the world's points to get here).
    public void SendDeskIcons(DeskIcons di, IReadOnlyList<WorldPart>? world = null)
    {
        world ??= [Alone];
        var mine = world.FirstOrDefault(p => p.Screen.Name == Screen.Name) ?? Alone;
        double k = PixelScale * Res;
        string Local(Rectangle r, WorldPart on)
        {
            if (on.Screen.Name == Screen.Name) return $"[{D(r.Left - Frame.Left)},{D(r.Top - Frame.Top)},{D(r.Right - Frame.Left)},{D(r.Bottom - Frame.Top)}]";
            PointF a = on.ToPoints(new Point(r.Left, r.Top)), b = on.ToPoints(new Point(r.Right, r.Bottom));
            int X(float v) => (int)Math.Round((v - mine.Points.X) * k);
            int Y(float v) => (int)Math.Round((v - mine.Points.Y) * k);
            return $"[{X(a.X)},{Y(a.Y)},{X(b.X)},{Y(b.Y)}]";
        }
        string Enc(IEnumerable<Rectangle> rs) => string.Join(",", rs.Select(r => (r, on: world.FirstOrDefault(p => p.Screen.Bounds.IntersectsWith(r))))
            .Where(x => x.on != null).Select(x => Local(x.r, x.on!)));
        var msg = $"{{\"t\":\"dicons\",\"r\":[{Enc(di.Icons)}],\"c\":[{Enc(di.Clusters)}],\"i\":[{Enc(di.Images)}]}}";
        if (msg == lastDeskIcons) return;
        lastDeskIcons = msg;
        Send(msg);
    }
    string lastDeskIcons = "", lastArea = "";

    /// Its display moved, was resized, or its room above the taskbar changed: the wall follows in place. Resized, the
    /// page lays itself out again round the windows (a resting one wakes for that, then rests again, as on the Mac).
    public void Relocate(Display d, bool moved)
    {
        Screen = d;
        if (!moved || IsDisposed || !IsHandleCreated) return;
        DesktopLayer.Move(Handle, d.Bounds);
        if (!Ready) return;
        LaidOut = false; still = null;
        if (Paused) { Paused = false; Send("{\"t\":\"pause\",\"v\":false}"); }
    }

    public void SetPaused(bool on)
    {
        if (on == Paused) return;
        Paused = on;
        if (!on) { still = null; freezeFailedAt = null; freezeFailures = 0; }   // (woken: the picture kept is out of date)
        Send(on ? "{\"t\":\"pause\",\"v\":true}" : "{\"t\":\"pause\",\"v\":false}");
    }

    public void SendCursor(Point screen, bool overWindow)
    {
        if (!WantsCursor || Paused) return;
        // over a window or the taskbar you're working, not watching: 10 messages a second, not 60 (as on the Mac)
        overWindow |= !Screen.WorkingArea.Contains(screen);
        long now = Environment.TickCount64;
        if (overWindow && wasOverWindow && now - lastOverSend < 100) return;
        wasOverWindow = overWindow;
        if (overWindow) lastOverSend = now;
        var f = Frame;
        Send($"{{\"t\":\"cursor\",\"x\":{D(screen.X - f.Left)},\"y\":{D(screen.Y - f.Top)}{(overWindow ? ",\"w\":1" : "")}}}");
    }

    bool wasOverWindow;
    long lastOverSend;

    public void CursorOff() => Send("{\"t\":\"cursorOff\"}");

    /// A picture of the page (tests and the Settings preview).
    /// On battery with Settings ▸ On battery ▸ Calmer: every wall draws at half its rate (2), else 1.
    public static double Pace { get; private set; } = 1;
    public static void SetPace(double k, IEnumerable<Wallpaper> walls)
    {
        if (k == Pace) return;
        Pace = k;
        foreach (var w in walls) w.Send($"{{\"t\":\"pace\",\"k\":{k}}}");
    }

    /// A still picture of the wall: the page let go (all of its memory with it) while nobody would see it move (away
    /// from the PC a while, or behind a maximised window). Made again when it's wanted.
    public bool Frozen { get; private set; }
    void ShowDesktopPicture()
    {
        try
        {
            var path = new System.Text.StringBuilder(520);
            if (Native.SystemParametersInfo(0x73, path.Capacity, path, 0) && File.Exists(path.ToString()))   // SPI_GETDESKWALLPAPER
            {
                using var f = File.OpenRead(path.ToString());
                var was = BackgroundImage;
                BackgroundImage = Image.FromStream(new MemoryStream(ReadAll(f)));
                was?.Dispose();
                BackgroundImageLayout = ImageLayout.Zoom;
            }
            BackColor = ColorTranslator.FromWin32(Native.GetSysColor(1));                 // COLOR_DESKTOP: a plain-colour desktop, and round the picture
            web.DefaultBackgroundColor = Color.Transparent;
        }
        catch (Exception e) { Log.Write($"[{theme}] no desktop picture to fade from ({e.Message})"); }
        static byte[] ReadAll(Stream s) { using var m = new MemoryStream(); s.CopyTo(m); return m.ToArray(); }
    }

    void FadeIn()
    {
        if (hideScript != null) { web.CoreWebView2?.RemoveScriptToExecuteOnDocumentCreated(hideScript); hideScript = null; }
        _ = web.CoreWebView2?.ExecuteScriptAsync("{const e=document.documentElement;e.animate([{opacity:0},{opacity:1}],{duration:700,easing:'ease-out'}).onfinish=()=>{e.style.opacity=''};e.style.opacity='1'}");
        // once it shows, the picture beneath it isn't needed; and whatever happened meanwhile, it's shown
        _ = Task.Delay(1500).ContinueWith(_ => BeginInvoke(() => { if (IsDisposed || Frozen) return; Unhide(); var b = BackgroundImage; BackgroundImage = null; b?.Dispose(); web.DefaultBackgroundColor = BackColor = Paper; }));
    }

    void Unhide()
    {
        if (hideScript != null) { web.CoreWebView2?.RemoveScriptToExecuteOnDocumentCreated(hideScript); hideScript = null; }
        _ = web.CoreWebView2?.ExecuteScriptAsync("{const e=document.documentElement;if(e&&e.style.opacity==='0'&&!e.getAnimations().length)e.style.opacity=''}");
    }

    byte[]? still;                       // a picture of the page taken at a good moment, for when it's let go
    DateTime readyAt;
    bool freezing;
    DateTime? freezeFailedAt;
    int freezeFailures;

    /// A picture of the page as it is now, kept for when it's let go: taken the moment it's covered or rests, while it
    /// still draws, as the Mac does. (Taken 15, 30 or 90 s later, under a window or with the screen locked, it could
    /// come back blank, or never.) Kept only while the page rests: woken, it's out of date.
    public async void KeepStill()
    {
        if (!Ready || Frozen || (DateTime.UtcNow - readyAt).TotalSeconds < 5) return;   // (a page covered since it opened has nothing worth keeping)
        var png = await CaptureAsync();
        if (png != null && Ready && Paused && !IsDisposed) still = png;
    }

    /// The page as it is now (PNG), or nothing if it can't give one within 3 s.
    async Task<byte[]?> CaptureAsync()
    {
        if (web.IsDisposed || web.CoreWebView2 is not { } core) return null;
        var png = new MemoryStream();
        try
        {
            var shot = core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, png);
            if (await Task.WhenAny(shot, Task.Delay(3000)) != shot) { Log.Write($"[{theme}] no picture of the page within 3 s"); return null; }
            await shot;
            return png.Length > 0 ? png.ToArray() : null;
        }
        catch (Exception e) { Log.Write($"[{theme}] no picture of the page ({e.Message})"); return null; }
    }

    /// A still picture from a page's PNG, on its own (not tied to the stream), or nothing if it's one flat colour (a page
    /// that didn't draw for the picture: shown, it would flash blank when the page came back).
    static Bitmap? Decode(byte[] png)
    {
        try
        {
            using var ms = new MemoryStream(png);
            using var src = new Bitmap(ms);
            var first = src.GetPixel(src.Width / 18, src.Height / 18);
            bool varied = false;
            for (int i = 0; i < 9 && !varied; i++)
                for (int j = 0; j < 9 && !varied; j++)
                    varied = src.GetPixel(src.Width * (2 * i + 1) / 18, src.Height * (2 * j + 1) / 18) != first;
            if (!varied) return null;
            var copy = new Bitmap(src.Width, src.Height, System.Drawing.Imaging.PixelFormat.Format32bppPArgb);
            using (var g = Graphics.FromImage(copy)) { g.CompositingMode = System.Drawing.Drawing2D.CompositingMode.SourceCopy; g.DrawImage(src, new Rectangle(0, 0, src.Width, src.Height)); }
            return copy;
        }
        catch (Exception) { return null; }
    }

    public async Task FreezeAsync()
    {
        if (Frozen || freezing || !Ready || web.IsDisposed || web.CoreWebView2 == null) return;
        // (tried a moment ago: again after 1, 2, 4 … 16 minutes, until it wakes)
        if (freezeFailedAt is { } f && (DateTime.UtcNow - f).TotalMinutes < (1 << Math.Min(freezeFailures - 1, 4))) return;
        freezing = true;
        try
        {
            var png = still ?? await CaptureAsync();
            var image = png == null ? null : Decode(png);
            if (IsDisposed) { image?.Dispose(); return; }
            if (image == null)
            {
                // no picture of your own desktop to stand in: the page stays (paused) rather than something that isn't
                // yours (the theme's thumbnail has demo windows on it) or a blank
                freezeFailedAt = DateTime.UtcNow; freezeFailures++; still = null;
                Log.Write($"[{theme}] no still picture{(png == null ? "" : " (it came back blank)")}: the page stays, paused");
                return;
            }
            var old = BackgroundImage;
            BackgroundImage = image;
            BackgroundImageLayout = ImageLayout.Stretch;
            old?.Dispose();
            Frozen = true; Ready = false; still = null;
            Controls.Remove(web);
            web.Dispose();
            Log.Write($"[{theme}] let go on {Screen.Name}: a still picture stands in");
        }
        finally { freezing = false; }
    }

    /// The pictures (a still, the wallpaper it faded in over) go with the wall, not whenever the collector gets to them.
    protected override void Dispose(bool disposing)
    {
        if (disposing) { var b = BackgroundImage; BackgroundImage = null; b?.Dispose(); still = null; }
        base.Dispose(disposing);
    }

    public async Task SnapshotAsync(string path)
    {
        if (web.CoreWebView2 == null) return;
        await using var file = File.Create(path);
        await web.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, file);
    }

    /// Asks the page something (tests): the answer, as a string.
    public async Task<string> AskAsync(string js) =>
        web.CoreWebView2 == null ? "" : await web.CoreWebView2.ExecuteScriptAsync($"String((() => {{ {js} }})())");

    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential, CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    struct DEVMODE
    {
        [System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
        public short dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra;
        public int dmFields, dmPositionX, dmPositionY, dmDisplayOrientation, dmDisplayFixedOutput;
        public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
        [System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
        public short dmLogPixels;
        public int dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency;
        public int dmICMMethod, dmICMIntent, dmMediaType, dmDitherType, dmReserved1, dmReserved2, dmPanningWidth, dmPanningHeight;
    }

    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    static extern bool EnumDisplaySettings(string device, int mode, ref DEVMODE dm);
}
