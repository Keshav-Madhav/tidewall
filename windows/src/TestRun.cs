using System.Drawing.Imaging;

namespace Tidewall;

/// --test DIR [--secs S]: a hands-off run for CI and the VM. Opens two plain windows, photographs the whole desktop and
/// each wall, glides one window across the screen, photographs again, logs what every wall reports, and quits.
internal static class TestRun
{
    static readonly string dir = Path.GetFullPath(Args.Value("--test") ?? "test-out");

    public static void Start(TidewallApp app)
    {
        Directory.CreateDirectory(dir);
        _ = Run(app);
    }

    static async Task Run(TidewallApp app)
    {
        try
        {
            if (Args.Has("--clear-desk")) ClearDesk(app);
            CryptoCheck();
            await Task.Delay(1500);
            var work = Screen.PrimaryScreen!.WorkingArea;
            var a = Open(app, "Tidewall test · Notes", Rect(work, 0.18, 0.18, 0.40, 0.42), Color.FromArgb(250, 250, 252));
            var b = Open(app, "Tidewall test · Code", Rect(work, 0.62, 0.52, 0.28, 0.32), Color.FromArgb(36, 37, 41));
            // a fresh machine starts WebView2 slowly the first time: the settle counts from when every wall is up
            var started = DateTime.UtcNow;
            while (app.Walls.Any(w => !w.Ready) && DateTime.UtcNow - started < TimeSpan.FromSeconds(90)) await Task.Delay(250);
            Log.Write($"test: walls ready after {(DateTime.UtcNow - started).TotalSeconds:0.0} s ({app.Walls.Count(w => w.Ready)}/{app.Walls.Count})");
            await Task.Delay(TimeSpan.FromSeconds(double.Parse(Args.Value("--settle") ?? "9")));
            await Probe(app, "a");
            await Shoot(app, "a");
            foreach (var w in app.Walls) await w.AskAsync(FrameProbe);
            Log.Write($"bench: hop starts {DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}");

            // the first window glides 30% of the screen right and 12% down in 0.6 s, as a drag would
            var from = a.Location;
            var to = new Point(from.X + (int)(work.Width * 0.30), from.Y + (int)(work.Height * 0.12));
            for (int i = 1; i <= 36; i++)
            {
                double t = i / 36.0, e = t * t * (3 - 2 * t);
                a.Location = new Point((int)(from.X + (to.X - from.X) * e), (int)(from.Y + (to.Y - from.Y) * e));
                await Task.Delay(16);
            }
            Log.Write("test: glide done");
            await Task.Delay(4000);
            for (int i = 0; i < app.Walls.Count; i++) { var json = await app.Walls[i].AskAsync(FrameProbe); Log.Write($"eval [{i}] " + (string.IsNullOrEmpty(json) ? "(no answer)" : System.Text.Json.JsonSerializer.Deserialize<string>(json))); }
            await Probe(app, "b");
            await Shoot(app, "b");
            if (Args.Has("--test-lifecycle")) await Lifecycle(app);
            if (Args.Has("--settings-shot")) await ShootSettings(app);
            if (Args.Has("--menu-shot"))
            {
                app.ShowMenuForTest(); await Task.Delay(4500);                 // (the usage lines fill in after 2 s)
                using var bmp = new Bitmap(SystemInformation.VirtualScreen.Width, SystemInformation.VirtualScreen.Height);
                using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(SystemInformation.VirtualScreen.Location, Point.Empty, bmp.Size);
                bmp.Save(Path.Combine(dir, "menu.png"), ImageFormat.Png);
                Log.Write("test: menu shot");
            }
            Log.Write("TEST DONE");
        }
        catch (Exception e) { Log.Write($"CRASH test: {e}"); }
        Application.Exit();
    }

    // MARK: the walls' lives (--test-lifecycle): each scenario logs "test: … ok" or a JSERR line, which fails the run

    static async Task Lifecycle(TidewallApp app)
    {
        await Chain(app);
        await WorkArea(app);
        await DisplayChange(app);
        await ExplorerRestart(app);   // (last: it takes the desktop down)
    }

    static async Task<bool> Until(Func<bool> done, double secs)
    {
        var end = DateTime.UtcNow.AddSeconds(secs);
        while (!done()) { if (DateTime.UtcNow > end) return false; await Task.Delay(250); }
        return true;
    }

    /// Every wall form there is (on show, starting beneath one, or stranded).
    static List<Wallpaper> WallForms() => Application.OpenForms.OfType<Wallpaper>().Where(w => !w.IsDisposed).ToList();

    static void Result(string name, bool ok, string detail = "") =>
        Log.Write(ok ? $"test: {name} ok{(detail.Length > 0 ? $" ({detail})" : "")}" : $"JSERR test: {name} failed: {detail}");

    /// Chained switches: themes and then a variant chosen again and again, faster than a wall gets ready. At the end
    /// exactly one wall per display, each the last choice (an old wall stranded on top was the bug).
    static async Task Chain(TidewallApp app)
    {
        int displays = app.Walls.Count;
        var lava = System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(Path.Combine(Config.ThemesRoot, "variants.json")))?["lava"]?["options"]?.AsArray()
            .Select(o => o?["id"]?.GetValue<string>()).OfType<string>().Take(4).ToList() ?? [];
        foreach (var theme in new[] { "railway", "garden", "lava" }) { Config.ClearDisplayThemes(); Config.Theme = theme; app.ReloadStale("test: theme chosen"); await Task.Delay(150); }
        foreach (var v in lava) { Config.SetVariant("lava", v); app.ReloadStale("test: variant chosen"); await Task.Delay(120); }
        bool settled = await Until(() => app.Walls.All(w => w.Ready) && WallForms().Count == displays, 90);
        await Task.Delay(1500);
        var forms = WallForms();
        bool right = app.Walls.All(w => w.Theme == "lava" && w.LoadedVariant == lava.LastOrDefault());
        await ShootDesk("desk-chain.png");
        Result("chained switches", settled && right && forms.Count == displays,
            $"{forms.Count} wall forms for {displays} display(s): {string.Join(", ", forms.Select(w => $"{w.Theme}/{w.LoadedVariant} ready={w.Ready}"))}");
    }

    /// The taskbar set to hide itself and back: the walls hear the room above it change, both ways, without a rebuild.
    static async Task WorkArea(TidewallApp app)
    {
        var abd = new APPBARDATA { cbSize = System.Runtime.InteropServices.Marshal.SizeOf<APPBARDATA>(), hWnd = Native.FindWindow("Shell_TrayWnd", null) };
        if (abd.hWnd == IntPtr.Zero) { Log.Write("test: work area skipped (no taskbar)"); return; }
        var state = SHAppBarMessage(ABM_GETSTATE, ref abd);
        var primary = () => app.Walls.FirstOrDefault(w => w.Screen.Primary);
        var before = primary()?.Screen.WorkingArea; var walls = app.Walls.ToList();
        try
        {
            abd.lParam = (IntPtr)(((int)state & ~ABS_AUTOHIDE) | (((int)state & ABS_AUTOHIDE) == 0 ? ABS_AUTOHIDE : 0));
            SHAppBarMessage(ABM_SETSTATE, ref abd);
            bool moved = await Until(() => primary()?.Screen.WorkingArea != before, 15);
            var real = Display.All.FirstOrDefault(d => d.Primary)?.WorkingArea;
            Result("work area follows the taskbar", moved && primary()?.Screen.WorkingArea == real && app.Walls.SequenceEqual(walls),
                $"{before} → {primary()?.Screen.WorkingArea} (Windows says {real}); walls kept: {app.Walls.SequenceEqual(walls)}");
        }
        finally
        {
            abd.lParam = (IntPtr)(int)state;
            SHAppBarMessage(ABM_SETSTATE, ref abd);
            await Until(() => primary()?.Screen.WorkingArea == before, 15);
        }
    }

    /// The main display's resolution changed and back: each wall is resized in place (the same walls, ready), not made again.
    static async Task DisplayChange(TidewallApp app)
    {
        var device = Display.All.FirstOrDefault(d => d.Primary)?.Device;
        var cur = new DEVMODE { dmSize = (short)System.Runtime.InteropServices.Marshal.SizeOf<DEVMODE>() };
        if (device == null || !EnumDisplaySettings(device, -1, ref cur)) { Log.Write("test: display change skipped (no mode)"); return; }
        DEVMODE? other = null;
        for (int i = 0; ; i++)
        {
            var m = new DEVMODE { dmSize = cur.dmSize };
            if (!EnumDisplaySettings(device, i, ref m)) break;
            if (m.dmBitsPerPel == cur.dmBitsPerPel && m.dmPelsWidth >= 1024 && m.dmPelsHeight >= 700 && m.dmPelsWidth < cur.dmPelsWidth && m.dmPelsHeight < cur.dmPelsHeight
                && (other == null || m.dmPelsWidth > other.Value.dmPelsWidth)) other = m;
        }
        if (other is not { } mode) { Log.Write($"test: display change skipped (no smaller mode than {cur.dmPelsWidth}x{cur.dmPelsHeight})"); return; }
        var walls = app.Walls.ToList();
        mode.dmFields = 0x80000 | 0x100000;                                // DM_PELSWIDTH | DM_PELSHEIGHT
        int r = ChangeDisplaySettingsEx(device, ref mode, IntPtr.Zero, 0, IntPtr.Zero);
        if (r != 0) { Log.Write($"test: display change skipped (Windows said {r} to {mode.dmPelsWidth}x{mode.dmPelsHeight})"); return; }
        try
        {
            bool followed = await Until(() => app.Walls.All(w => w.Frame.Width == mode.dmPelsWidth || !w.Screen.Primary), 20);
            await Task.Delay(3000);
            bool same = app.Walls.SequenceEqual(walls), ready = app.Walls.All(w => w.Ready);
            bool sized = app.Walls.All(w => Native.VisibleBounds(w.Handle).Size == w.Frame.Size);
            await ShootDesk("desk-display.png");
            Result("display change: walls resized in place", followed && same && ready && sized,
                $"{cur.dmPelsWidth}x{cur.dmPelsHeight} → {mode.dmPelsWidth}x{mode.dmPelsHeight}; same walls {same}, ready {ready}, window sizes match {sized}");
        }
        finally
        {
            ChangeDisplaySettingsEx(device, IntPtr.Zero, IntPtr.Zero, 0, IntPtr.Zero);   // (back to the saved mode)
            await Until(() => app.Walls.All(w => w.Frame.Width == cur.dmPelsWidth || !w.Screen.Primary), 20);
            await Task.Delay(2000);
        }
    }

    /// Explorer killed and started again mid-run: the walls are made again in its new desktop, whole, and ready.
    static async Task ExplorerRestart(TidewallApp app)
    {
        var before = app.Walls.ToList();
        foreach (var p in System.Diagnostics.Process.GetProcessesByName("explorer")) { try { p.Kill(); } catch (Exception) { } p.Dispose(); }
        Log.Write("test: Explorer killed");
        await Task.Delay(4000);
        if (System.Diagnostics.Process.GetProcessesByName("explorer").Length == 0) { System.Diagnostics.Process.Start("explorer.exe"); Log.Write("test: Explorer started again"); }
        bool back = await Until(() => app.Walls.Count > 0 && !app.Walls.Intersect(before).Any() && app.Walls.All(w => w.Ready) && app.Layer is { Valid: true, Alive: true }, 90);
        await Task.Delay(2000);
        var layer = app.Layer;
        bool placed = layer != null && app.Walls.All(w => Native.GetParent(w.Handle) == layer.Parent);
        await ShootDesk("desk-explorer.png");
        Result("Explorer restart: walls made again in its new desktop", back && placed,
            $"layer {(layer?.InsideProgman == true ? "Progman" : "WorkerW")} {layer?.Parent} valid={layer?.Valid}; walls {string.Join(", ", app.Walls.Select(w => $"{w.Theme} ready={w.Ready} parent={Native.GetParent(w.Handle)}"))}; wall forms {WallForms().Count}");
    }

    static async Task ShootDesk(string name)
    {
        await Task.Delay(300);
        var all = SystemInformation.VirtualScreen;
        using var bmp = new Bitmap(all.Width, all.Height);
        using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(all.Location, Point.Empty, all.Size);
        bmp.Save(Path.Combine(dir, name), ImageFormat.Png);
    }

    const uint ABM_GETSTATE = 0x4, ABM_SETSTATE = 0xA;
    const int ABS_AUTOHIDE = 0x1;
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    struct APPBARDATA { public int cbSize; public IntPtr hWnd; public uint uCallbackMessage, uEdge; public Native.RECT rc; public IntPtr lParam; }
    [System.Runtime.InteropServices.DllImport("shell32.dll")] static extern IntPtr SHAppBarMessage(uint msg, ref APPBARDATA data);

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
    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)] static extern bool EnumDisplaySettings(string device, int mode, ref DEVMODE dm);
    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string device, ref DEVMODE dm, IntPtr hwnd, int flags, IntPtr param);
    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string device, IntPtr dm, IntPtr hwnd, int flags, IntPtr param);

    /// The update feed's signature check, on this machine's build: RFC 8032's test vectors pass, and each with one bit
    /// changed fails (a check that refused everything, or took anything, would only show at the next release).
    static void CryptoCheck()
    {
        var vectors = new[] {
            ("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72", "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"),
            ("fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025", "af82", "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a"),
        };
        bool ok = true;
        foreach (var (k, m, s) in vectors)
        {
            byte[] key = Convert.FromHexString(k), msg = Convert.FromHexString(m), sig = Convert.FromHexString(s);
            ok &= Ed25519.Verify(key, msg, sig);
            sig[5] ^= 1; ok &= !Ed25519.Verify(key, msg, sig); sig[5] ^= 1;
            msg[0] ^= 1; ok &= !Ed25519.Verify(key, msg, sig);
        }
        Log.Write(ok ? "test: update signature check ok" : "JSERR test: the update signature check is broken");
    }

    /// The Settings window on this machine: each of its pages photographed (and the desktop with it open).
    static async Task ShootSettings(TidewallApp app)
    {
        app.ShowSettings();
        await Task.Delay(9000);                                      // the page, its preview of the wall, the first usage figures
        foreach (var page in new[] { "themes", "displays", "settings", "about" })
        {
            app.Settings!.ShowPage(page);
            await Task.Delay(page == "themes" ? 3000 : 1200);
            await app.Settings.SnapshotAsync(Path.Combine(dir, $"settings-{page}.png"));
        }
        using (var bmp = new Bitmap(SystemInformation.VirtualScreen.Width, SystemInformation.VirtualScreen.Height))
        {
            using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(SystemInformation.VirtualScreen.Location, Point.Empty, bmp.Size);
            bmp.Save(Path.Combine(dir, "desk-settings.png"), ImageFormat.Png);
        }
        Log.Write("test: settings shot");
    }

    /// Every frame the page's loop is given, and apart the ones while it said it was settling (tools/smooth-check.py's
    /// probe): the first call hooks requestAnimationFrame, later ones return what it saw.
    const string FrameProbe = "if (!window.__ft) { window.__ft = []; window.__fs = []; let last = 0; const r0 = window.requestAnimationFrame; " +
        "window.requestAnimationFrame = cb => r0(t => { const n = Date.now(); if (n - last > 4) { window.__ft.push(n); " +
        "if (window.__twSettling && window.__twSettling()) window.__fs.push(n); } last = n; cb(t); }); return 'hooked'; } " +
        "return JSON.stringify({ f: window.__ft, s: window.__fs });";

    /// CI: the runner's own windows out of the way, so the pictures show the test windows on the wall.
    static void ClearDesk(TidewallApp app)
    {
        app.Tracker.Look();
        foreach (var t in app.Tracker.Windows) Native.ShowWindow(t.Handle, Native.SW_MINIMIZE);
        app.Tracker.Look();
    }

    static Rectangle Rect(Rectangle r, double x, double y, double w, double h) =>
        new((int)(r.X + r.Width * x), (int)(r.Y + r.Height * y), (int)(r.Width * w), (int)(r.Height * h));

    static Form Open(TidewallApp app, string title, Rectangle bounds, Color fill)
    {
        var f = new Form { Text = title, StartPosition = FormStartPosition.Manual, Bounds = bounds, BackColor = fill, ShowInTaskbar = true, TopMost = true };
        f.Show();
        app.Tracker.OwnWindows.Add(f.Handle);
        app.Tracker.Look();
        return f;
    }

    static async Task Probe(TidewallApp app, string tag)
    {
        for (int i = 0; i < app.Walls.Count; i++)
        {
            var w = app.Walls[i];
            var answer = await w.AskAsync(
                "return JSON.stringify({ dpr: devicePixelRatio, w: innerWidth, h: innerHeight, " +
                "fb: typeof FB !== 'undefined' && !!FB, icons: typeof icons !== 'undefined' ? icons.length : -1, " +
                "paused: typeof paused !== 'undefined' ? paused : null, settling: !!(window.__twSettling && window.__twSettling()), " +
                "stage: typeof ready !== 'undefined' ? ready : null, buildGen: typeof buildGen !== 'undefined' ? buildGen : null, " +
                "gpu: (() => { try { const g = document.createElement('canvas').getContext('webgl2'), x = g.getExtension('WEBGL_debug_renderer_info'); " +
                "return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER); } catch (e) { return 'none'; } })() })");
            Log.Write($"probe {tag} wall {i} {w.Theme} on {w.Screen.Name} ready={w.Ready} paused={w.Paused} {answer}");
        }
        Log.Write($"probe {tag} windows: {string.Join(" | ", app.Tracker.Windows.Select(t => $"{t.Owner} {t.Bounds}"))}");
    }

    static async Task Shoot(TidewallApp app, string tag)
    {
        var all = SystemInformation.VirtualScreen;
        using (var bmp = new Bitmap(all.Width, all.Height))
        {
            using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(all.Location, Point.Empty, all.Size);
            bmp.Save(Path.Combine(dir, $"desk-{tag}.png"), ImageFormat.Png);
        }
        for (int i = 0; i < app.Walls.Count; i++) await app.Walls[i].SnapshotAsync(Path.Combine(dir, $"wall{i}-{tag}.png"));
        Log.Write($"test: shot {tag}");
    }
}
