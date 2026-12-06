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
