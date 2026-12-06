using System.Diagnostics;

namespace Tidewall;

/// Owner: the process ("msedge"), what Tidewall's own rules go by; Name: the app as people know it ("Microsoft Edge"),
/// what the walls show (Gallery's plaques), as the Mac gives them.
internal sealed record TrackedWindow(IntPtr Handle, Rectangle Bounds, string Owner, string Name);

/// Where the windows are. Windows tells us the moment any window moves, shows, hides or changes state (WinEvent hooks,
/// no permission needed); each burst of events is coalesced into one look at the window list on the next turn of the
/// message loop, and a slow timer covers anything the events miss.
internal sealed class WindowTracker : IDisposable
{
    public event Action<IReadOnlyList<TrackedWindow>, bool>? Changed;

    readonly Control loop;
    readonly List<IntPtr> hooks = [];
    readonly Native.WinEventProc onEvent;   // (held: the hooks call it from native code)
    readonly System.Windows.Forms.Timer slow = new() { Interval = 500 };
    readonly HashSet<IntPtr> ignore = [];
    /// What's known of a window for its life: its class, its process, and that process's names (asked once a window).
    readonly Dictionary<IntPtr, Known> known = [];
    sealed class Known(string cls, uint pid)
    {
        public readonly string Class = cls;
        public readonly uint Pid = pid;
        public string? Owner, Name;                                        // (asked only of windows that might count)
    }
    /// A process's names, by its id and when it started (an id is reused once its process has gone: a new process with
    /// an old id was named as the old one, an app taken for Explorer and left out, say).
    readonly Dictionary<uint, (long Started, string Owner, string Name)> processes = [];
    readonly Stopwatch sincePrune = Stopwatch.StartNew();
    readonly Stopwatch sinceLook = Stopwatch.StartNew();
    readonly System.Windows.Forms.Timer trailing = new() { Interval = 8 };
    readonly int me = Environment.ProcessId;
    IReadOnlyList<TrackedWindow> last = [];
    bool pending, moving;

    public IReadOnlyList<TrackedWindow> Windows => last;
    public bool Live => moving || (Native.GetAsyncKeyState(Native.VK_LBUTTON) & 0x8000) != 0;

    /// Windows of this process that count as windows (test windows, the Settings window).
    public HashSet<IntPtr> OwnWindows { get; } = [];

    public WindowTracker(Control loop)
    {
        this.loop = loop;
        onEvent = OnEvent;
        Hook(Native.EVENT_SYSTEM_FOREGROUND, Native.EVENT_SYSTEM_FOREGROUND);
        Hook(Native.EVENT_SYSTEM_MOVESIZESTART, Native.EVENT_SYSTEM_MOVESIZEEND);
        Hook(Native.EVENT_SYSTEM_MINIMIZESTART, Native.EVENT_SYSTEM_MINIMIZEEND);
        Hook(Native.EVENT_OBJECT_DESTROY, Native.EVENT_OBJECT_HIDE);
        locationHook = Native.SetWinEventHook(Native.EVENT_OBJECT_LOCATIONCHANGE, Native.EVENT_OBJECT_LOCATIONCHANGE, IntPtr.Zero, onEvent, 0, 0, Native.WINEVENT_OUTOFCONTEXT);
        Hook(Native.EVENT_OBJECT_CLOAKED, Native.EVENT_OBJECT_UNCLOAKED);
        Hook(EVENT_SYSTEM_CAPTURESTART, EVENT_SYSTEM_CAPTUREEND);           // (only on clicks: cheap)
        slow.Tick += (_, _) => Look();
        slow.Start();
        trailing.Tick += (_, _) => { trailing.Stop(); pending = false; Look(); };
    }

    /// The fastest a look is worth while a window moves: one per frame of the fastest display (a gaming mouse reports
    /// up to 1000 times a second; the pages can't draw faster than the screen).
    public int MinLookMs { get; set; } = 8;

    /// Every wall resting (paused, locked, nobody at the PC): no safety-net looks; the events still come.
    public bool Resting
    {
        get => !slow.Enabled;
        set { if (value == !slow.Enabled) return; slow.Enabled = !value; if (!value) Look(); }
    }

    /// Nothing of any wall to see (every wall resting, or every display covered): the location hook is let go. It hears
    /// every move of every window, caret and the pointer system-wide (at a gaming mouse's 1000 Hz), each one waking this
    /// thread, all day. Windows shown, hidden, minimised, brought forward or dragged are still heard; anything else (a
    /// window restored from maximised by a key) is seen by the safety-net look: every second while everything is
    /// covered (not 0.5 s), none while resting, as before.
    public bool Quiet
    {
        get => locationHook == IntPtr.Zero;
        set
        {
            if (value == Quiet) return;
            if (value) { Native.UnhookWinEvent(locationHook); locationHook = IntPtr.Zero; slow.Interval = 1000; }
            else
            {
                locationHook = Native.SetWinEventHook(Native.EVENT_OBJECT_LOCATIONCHANGE, Native.EVENT_OBJECT_LOCATIONCHANGE, IntPtr.Zero, onEvent, 0, 0, Native.WINEVENT_OUTOFCONTEXT);
                slow.Interval = 500;
                Look();
            }
        }
    }
    IntPtr locationHook;

    /// The pointer moved (Windows says so for every move, on the location hook: the walls follow it from these rather
    /// than asking where it is 60 times a second whether it moved or not).
    public event Action? PointerMoved;
    const int OBJID_CURSOR = -9;

    const uint EVENT_SYSTEM_CAPTURESTART = 0x8, EVENT_SYSTEM_CAPTUREEND = 0x9;
    /// A window the mouse had captured was let go (a drag ended in it: on the desktop, an icon moved).
    public event Action<IntPtr>? Released;

    void Hook(uint min, uint max) =>
        hooks.Add(Native.SetWinEventHook(min, max, IntPtr.Zero, onEvent, 0, 0, Native.WINEVENT_OUTOFCONTEXT));

    void OnEvent(IntPtr hook, uint evt, IntPtr hwnd, int idObject, int idChild, uint thread, uint time)
    {
        if (evt == Native.EVENT_SYSTEM_MOVESIZESTART) moving = true;
        else if (evt == Native.EVENT_SYSTEM_MOVESIZEEND) moving = false;
        // the mouse let go of a window it held (the end of a drag): the desktop's icon list among them, after an icon's moved
        if (evt == EVENT_SYSTEM_CAPTUREEND) { if (hwnd != IntPtr.Zero) Released?.Invoke(hwnd); return; }
        if (evt == EVENT_SYSTEM_CAPTURESTART) return;
        if (idObject == OBJID_CURSOR) { if (evt == Native.EVENT_OBJECT_LOCATIONCHANGE) PointerMoved?.Invoke(); return; }
        if (idObject != Native.OBJID_WINDOW || hwnd == IntPtr.Zero) return;
        if (evt == Native.EVENT_OBJECT_DESTROY) known.Remove(hwnd);
        // a child window (a browser's page, a video, an Office pane) moving can't move a top-level window
        else if ((evt == Native.EVENT_OBJECT_LOCATIONCHANGE || evt == Native.EVENT_OBJECT_SHOW) && Native.GetAncestor(hwnd, Native.GA_ROOT) != hwnd) return;
        if (pending) return;
        pending = true;
        var wait = MinLookMs - (int)sinceLook.ElapsedMilliseconds;
        if (wait > 1) { trailing.Interval = wait; trailing.Start(); }
        else loop.BeginInvoke(() => { pending = false; Look(); });
    }

    public void Look()
    {
        sinceLook.Restart();
        if (sincePrune.Elapsed.TotalSeconds > 60) Prune();
        var now = Read();
        bool live = Live;
        if (now.SequenceEqual(last) && !(liveBefore && !live)) { liveBefore = live; return; }
        last = now;
        liveBefore = live;
        Changed?.Invoke(now, live);
    }
    bool liveBefore;

    public void Ignore(IntPtr handle) => ignore.Add(handle);

    /// The windows on the desktop now, front to back.
    List<TrackedWindow> Read()
    {
        var list = new List<TrackedWindow>();
        Native.EnumWindows((h, _) =>
        {
            if (Counts(h, out var bounds, out var k)) list.Add(new TrackedWindow(h, bounds, k.Owner!, AppName(h, k)));
            return true;
        }, IntPtr.Zero);
        return list;
    }

    bool Counts(IntPtr h, out Rectangle bounds, out Known k)
    {
        bounds = Rectangle.Empty; k = null!;
        // the cheap checks first: the DWM ones (cloaked, the frame) only for windows that could count
        if (ignore.Contains(h) || !Native.IsWindowVisible(h) || Native.IsIconic(h)) return false;
        Native.GetWindowThreadProcessId(h, out uint pid);
        if (pid == me && !OwnWindows.Contains(h)) return false;
        long ex = Native.ExStyle(h);
        if ((ex & Native.WS_EX_TOOLWINDOW) != 0) return false;
        k = Know(h, pid);
        if (k.Class is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd" or "NotifyIconOverflowWindow"
            or "Windows.UI.Core.CoreWindow" or "XamlExplorerHostIslandWindow" or "TopLevelWindowForOverflowXamlIsland") return false;
        if (Native.GetWindowTextLength(h) == 0 && k.Class != "ApplicationFrameWindow") return false;   // untitled helpers and overlays
        // Explorer's own windows are folder windows (CabinetWClass); the rest of it is the shell's furniture (taskbar
        // thumbnails, the minimise animation, flyouts), as the Dock is on a Mac
        if (k.Owner == null) (k.Owner, k.Name) = Names(k.Pid);
        if (k.Class != "CabinetWClass" && k.Owner == "explorer") return false;
        // windows you can't see or touch, as the Mac leaves out windows at alpha 0.05 or less: an overlay the mouse
        // goes through (layered and transparent), or one drawn see-through (13 of 255)
        if ((ex & Native.WS_EX_LAYERED) != 0)
        {
            if ((ex & Native.WS_EX_TRANSPARENT) != 0) return false;
            if (Native.GetLayeredWindowAttributes(h, out _, out byte alpha, out uint how) && (how & Native.LWA_ALPHA) != 0 && alpha <= 13) return false;
        }
        if (Native.IsCloaked(h)) return false;
        bounds = Native.VisibleBounds(h);
        if (bounds.Width < 40 || bounds.Height < 40) return false;
        // a whole-display overlay kept on top (a recorder's or a game launcher's layer, drawn per pixel, never taking a
        // click): the desktop shows through it, so it neither shapes nor covers a wall
        var b = bounds;
        if ((ex & Native.WS_EX_TOPMOST) != 0 && (ex & (Native.WS_EX_LAYERED | Native.WS_EX_NOACTIVATE)) != 0
            && Screen.AllScreens.Any(s => b.Contains(s.Bounds))) return false;
        return true;
    }

    /// The window as known (asked once for its life; again if its handle now belongs to another process).
    Known Know(IntPtr h, uint pid) =>
        known.TryGetValue(h, out var k) && k.Pid == pid ? k : known[h] = new Known(Native.ClassName(h), pid);

    /// Owner: the process ("msedge"), what Tidewall's own rules go by; Name: the app as people know it.
    (string Owner, string Name) Names(uint pid)
    {
        long started = Native.ProcessStarted(pid);
        if (processes.TryGetValue(pid, out var p) && p.Started == started) return (p.Owner, p.Name);
        string owner;
        try { using var proc = Process.GetProcessById((int)pid); owner = proc.ProcessName; }
        catch (Exception) { owner = ""; }                                  // (gone, or exited between the two questions)
        string name = owner;
        try
        {
            if (Native.ImagePath(pid) is { } path)
            {
                var info = FileVersionInfo.GetVersionInfo(path);
                var described = (info.FileDescription ?? "").Trim();
                if (described.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) described = described[..^4];   // ("Notepad.exe": some describe themselves by their file)
                if (described.Length is > 0 and < 40) name = described;
                else if ((info.ProductName ?? "").Trim() is { Length: > 0 and < 40 } product) name = product;
            }
        }
        catch (Exception) { }                                              // (a process that went, a file we may not read)
        processes[pid] = (started, owner, name);
        return (owner, name);
    }

    static string AppName(IntPtr h, Known k) =>
        // Store apps (Settings, Calculator, Photos) all run in one frame host: the window's own title is the app's name
        k.Class == "ApplicationFrameWindow" ? (Native.Title(h) is { Length: > 0 } t ? t : k.Owner!) : k.Name!;

    /// Once a minute: windows that have gone (a destroy event missed) and processes no window belongs to any more.
    void Prune()
    {
        sincePrune.Restart();
        foreach (var h in known.Keys.Where(h => !Native.IsWindow(h)).ToList()) known.Remove(h);
        var live = known.Values.Select(k => k.Pid).ToHashSet();
        foreach (var pid in processes.Keys.Where(p => !live.Contains(p)).ToList()) processes.Remove(pid);
    }

    public void Dispose()
    {
        slow.Dispose();
        trailing.Dispose();
        foreach (var h in hooks) Native.UnhookWinEvent(h);
        if (locationHook != IntPtr.Zero) Native.UnhookWinEvent(locationHook);
    }
}
