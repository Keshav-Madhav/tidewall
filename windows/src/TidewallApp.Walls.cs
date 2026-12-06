namespace Tidewall;

/// The walls' lives: one slot per display, holding the wall on show and the one replacing it.
internal sealed partial class TidewallApp
{
    /// One display's wall over time. The wall on show (a live page, a still picture, or a first wall fading in over your
    /// own wallpaper) stays until its replacement, started beneath it, is ready, or has had 20 s, whatever it shows
    /// then. A replacement asked for while another is still starting replaces that one (never seen: it's beneath the
    /// wall on show), so chained switches (a variant clicked twice, a retune during a theme change) never leave an old
    /// wall stranded on top. A wall that can't start, or whose browser goes, is started again after 2, 4, 8 … 60 s,
    /// the wall on show staying meanwhile.
    sealed class Slot(TidewallApp app, Display screen)
    {
        public Display Screen { get; set; } = screen;
        /// What's on screen.
        public Wallpaper? Shown { get; private set; }
        /// Its replacement, starting beneath it.
        public Wallpaper? Pending { get; private set; }
        /// The wall the app talks to: the one that will be on show.
        public Wallpaper? Newest => Pending ?? Shown;
        int failures, generation;

        public bool Holds(Wallpaper w) => w == Shown || w == Pending;

        /// A new wall for this display (its theme and variant as they are now), handed over from the one on show.
        public void Replace(string? why)
        {
            generation++;                                                  // (a retry waiting is overtaken)
            if (Pending is { } p) { Pending = null; app.Drop(p); }         // never seen: it was beneath the one on show
            if (Shown is { IsDisposed: true }) Shown = null;
            var wall = new Wallpaper(Screen, Config.ThemeFor(Screen)) { Replacing = Shown };
            if (Shown == null) Shown = wall; else Pending = wall;
            wall.BecameReady += Ready;
            wall.Died += w => Failed(w, "its browser went");
            app.SyncWalls();
            if (why != null) Log.Write($"{why}: the {wall.Theme} wall again on {Screen.Name}");
            _ = Start(wall);
            // a replacement that never gets ready takes over anyway (its page shows itself after 8 s, whatever happens)
            if (Pending == wall)
                app.After(20000, () =>
                {
                    if (Pending != wall) return;
                    Log.Write($"[{wall.Theme}] not ready after 20 s on {Screen.Name}: it takes over anyway");
                    TakeOver(wall);
                });
        }

        async Task Start(Wallpaper wall)
        {
            try { await wall.StartAsync(app.layer!); }
            catch (Exception e) when (wall.IsDisposed || !Holds(wall)) { Log.Write($"a {wall.Theme} wall closed while it started ({e.GetType().Name})"); }   // (replaced by a newer one)
            catch (Exception e) { Log.Write($"JSERR could not start the {wall.Theme} wall: {e.Message}"); Failed(wall, "it couldn't start"); }
        }

        void Ready(Wallpaper w)
        {
            if (!Holds(w)) return;
            if (w == Pending) TakeOver(w);
            failures = 0;
            app.Dispatch(false);
        }

        void TakeOver(Wallpaper w)
        {
            var old = Shown;
            Shown = w; Pending = null; w.Replacing = null;
            if (old != null && old != w) app.Drop(old);
            app.SyncWalls();
        }

        /// It couldn't start, or its browser went: started again a little later (sooner the first few times). The wall
        /// on show stays meanwhile, whatever it shows; one that was only starting beneath it goes.
        void Failed(Wallpaper w, string why)
        {
            if (!Holds(w)) return;
            Wallpaper.ForgetEnvironmentIfDead();
            failures++;
            int secs = Math.Min(60, 1 << Math.Min(failures, 6));
            Log.Write($"[{w.Theme}] {why} on {Screen.Name}: made again in {secs} s");
            if (w == Pending) { Pending = null; app.Drop(w); app.SyncWalls(); }
            int g = ++generation;
            app.After(secs * 1000, () =>
            {
                if (g != generation) return;                               // (replaced meanwhile)
                if (app.released) return;                                  // (away: the pages come back with you)
                Replace(null);
            });
        }

        /// The display went (or Tidewall quits, or the desktop window went with Explorer): both walls go.
        public void Close()
        {
            generation++;
            if (Pending is { } p) { Pending = null; app.Drop(p); }
            if (Shown is { } s) { Shown = null; app.Drop(s); }
        }

        /// Away a while: a replacement still starting is let go (the one on show becomes a still picture).
        public void DropPending()
        {
            generation++;
            if (Pending is { } p) { Pending = null; app.Drop(p); app.SyncWalls(); }
        }
    }

    readonly List<Slot> slots = [];
    /// The newest wall of each display, in Windows' display order: the ones told about windows, icons and rest.
    readonly List<Wallpaper> walls = [];

    void SyncWalls()
    {
        walls.Clear();
        foreach (var s in slots) if (s.Newest is { } w) walls.Add(w);
        if (pointerWall != null && !walls.Contains(pointerWall)) pointerWall = null;
    }

    Slot? SlotOf(Wallpaper w) => slots.FirstOrDefault(s => s.Holds(w));

    /// A wall let go: closed, and forgotten everywhere.
    void Drop(Wallpaper w)
    {
        coveredSince.Remove(w);
        if (pointerWall == w) pointerWall = null;
        if (!w.IsDisposed) CloseWall(w);
    }

    /// A wall whose desktop window has gone (Explorer restarted) can't be closed cleanly: WebView2 throws, and it's let go.
    static void CloseWall(Wallpaper w)
    {
        try { w.Close(); } catch (Exception e) { Log.Write($"a wall closed uncleanly ({e.GetType().Name}): its desktop had gone"); }
    }

    /// Runs `then` on the UI thread after `ms`.
    void After(int ms, Action then) => _ = Task.Delay(ms).ContinueWith(_ => loop.BeginInvoke(then));

    /// Every wall made again. `handOver`: each new wall starts beneath the one it replaces, which stays (its picture
    /// showing) until the new one is ready, so the desktop never shows bare between them; not when the old ones are
    /// already gone (Explorer restarted).
    void BuildWalls() => BuildWalls(true);

    void BuildWalls(bool handOver)
    {
        if (!handOver) { foreach (var s in slots) s.Close(); slots.Clear(); }
        released = false;
        layer = DesktopLayer.Find();
        Log.Write($"desktop layer: {(layer.InsideProgman ? "inside Progman (24H2)" : "WorkerW")} {layer.Parent}");
        var screens = Display.All;
        // a display that's gone: its walls go (a replaced wall whose display went never had a successor)
        foreach (var s in slots.Where(s => !screens.Any(d => d.Name == s.Screen.Name)).ToList()) { s.Close(); slots.Remove(s); }
        var ordered = new List<Slot>();
        foreach (var screen in screens)
        {
            var slot = slots.FirstOrDefault(s => s.Screen.Name == screen.Name) ?? new Slot(this, screen);
            slot.Screen = screen;
            ordered.Add(slot);
        }
        slots.Clear(); slots.AddRange(ordered);
        coveredSince.Clear();
        foreach (var s in slots) s.Replace(null);
        tracker.MinLookMs = Math.Max(4, 1000 / Math.Max(1, walls.Max(w => w.RefreshRate())));
    }

    /// One wall made again (its still picture replaced by the live page, or a new theme or variant).
    void ReplaceWall(Wallpaper old, string why = "uncovered") => SlotOf(old)?.Replace(why);
}
