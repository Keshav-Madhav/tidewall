using System.Runtime.InteropServices;

namespace Tidewall;

/// A display a wall is drawn on. Real ones come from Windows; --fakescreens N (tests) splits the main display into N
/// side by side, each a display of its own to the walls, so one world across displays can be tried on one screen.
/// Read fresh from Windows each time (WinForms' Screen caches the room above the taskbar until it hears of a change).
/// `Dpi`: the display's scale (96 at 100 %).
internal sealed record Display(string Name, string Device, Rectangle Bounds, Rectangle WorkingArea, bool Primary, int Dpi = 96)
{
    public static IReadOnlyList<Display> All
    {
        get
        {
            var screens = Monitors();
            if (screens.Count == 0) screens = Screen.AllScreens.Select(s => new Display(s.DeviceName, s.DeviceName, s.Bounds, s.WorkingArea, s.Primary)).ToList();
            if (Args.Value("--fakescreens") is not { } v || !int.TryParse(v, out int n) || n < 2) return screens;
            var p = screens.FirstOrDefault(s => s.Primary) ?? screens[0];
            var list = new List<Display>();
            for (int i = 0; i < n; i++)
            {
                int x0 = p.Bounds.X + p.Bounds.Width * i / n, x1 = p.Bounds.X + p.Bounds.Width * (i + 1) / n;
                var b = Rectangle.FromLTRB(x0, p.Bounds.Y, x1, p.Bounds.Bottom);
                list.Add(new Display($@"\\.\FAKE{i + 1}", p.Device, b, Rectangle.Intersect(b, p.WorkingArea), i == 0, p.Dpi));
            }
            return list;
        }
    }

    /// What every display is now, as one string: a change of it is a change of displays (or of their scale, or room).
    public static string Signature(IReadOnlyList<Display> all) => string.Join("|", all);

    static List<Display> Monitors()
    {
        var list = new List<Display>();
        EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (m, _, ref _, _) =>
        {
            var info = new MONITORINFOEX { cbSize = Marshal.SizeOf<MONITORINFOEX>() };
            if (!GetMonitorInfo(m, ref info)) return true;
            int dpi = GetDpiForMonitor(m, 0, out uint x, out _) == 0 && x > 0 ? (int)x : 96;   // MDT_EFFECTIVE_DPI
            list.Add(new Display(info.szDevice, info.szDevice, info.rcMonitor.ToRectangle(), info.rcWork.ToRectangle(), (info.dwFlags & 1) != 0, dpi));
            return true;
        }, IntPtr.Zero);
        return list;
    }

    delegate bool MonitorEnumProc(IntPtr monitor, IntPtr hdc, ref Native.RECT rect, IntPtr data);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct MONITORINFOEX
    {
        public int cbSize; public Native.RECT rcMonitor, rcWork; public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice;
    }
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc proc, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFOEX info);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint x, out uint y);
}

/// Displays as people know them (as the Mac names them): the monitor's own name ("DELL U2723QE"), "Built-in Display"
/// for a laptop's panel, with the size, or else the position, added when two share a name. From Windows' display
/// configuration (QueryDisplayConfig), read once per change of displays.
internal static class DisplayNames
{
    static Dictionary<string, string>? cache;
    static Dictionary<string, string> paths = [];
    static string cacheKey = "";

    /// What a display's own wall is kept by: the monitor's device path (its make, model and connection; stable across
    /// replugs and docks, where \\.\DISPLAYn is only an order), or its device name if Windows gives none.
    public static string KeyOf(Display d)
    {
        if (d.Name.StartsWith(@"\\.\FAKE")) return d.Name;                   // (test displays)
        Refresh();
        return paths.TryGetValue(d.Name, out var p) ? p : d.Name;
    }

    static void Refresh()
    {
        var real = Screen.AllScreens;
        var key = string.Join("|", real.Select(s => s.DeviceName + s.Bounds));
        if (cache == null || key != cacheKey) { var found = new Dictionary<string, string>(); cache = Read(real, found); paths = found; cacheKey = key; }
    }

    /// The name for each display, by its device name (\\.\DISPLAY1); none for a display Windows can't name.
    public static string? Of(Display d)
    {
        Refresh();
        if (d.Name.StartsWith(@"\\.\FAKE")) return null;                   // (test displays: their numbers)
        return cache!.TryGetValue(d.Name, out var n) ? n : null;
    }

    static Dictionary<string, string> Read(Screen[] screens, Dictionary<string, string> devicePaths)
    {
        var raw = new Dictionary<string, string>();
        try
        {
            if (GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, out uint np, out uint nm) != 0) return raw;
            var paths = new DISPLAYCONFIG_PATH_INFO[np];
            var modes = new DISPLAYCONFIG_MODE_INFO[nm];
            if (QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, ref np, paths, ref nm, modes, IntPtr.Zero) != 0) return raw;
            for (int i = 0; i < np; i++)
            {
                var src = new DISPLAYCONFIG_SOURCE_DEVICE_NAME();
                src.header = new DISPLAYCONFIG_DEVICE_INFO_HEADER { type = 1, size = (uint)Marshal.SizeOf<DISPLAYCONFIG_SOURCE_DEVICE_NAME>(), adapterId = paths[i].sourceInfo.adapterId, id = paths[i].sourceInfo.id };
                if (DisplayConfigGetDeviceInfo(ref src) != 0) continue;
                var tgt = new DISPLAYCONFIG_TARGET_DEVICE_NAME();
                tgt.header = new DISPLAYCONFIG_DEVICE_INFO_HEADER { type = 2, size = (uint)Marshal.SizeOf<DISPLAYCONFIG_TARGET_DEVICE_NAME>(), adapterId = paths[i].targetInfo.adapterId, id = paths[i].targetInfo.id };
                if (DisplayConfigGetDeviceInfo(ref tgt) != 0) continue;
                if (tgt.monitorDevicePath is { Length: > 0 } path) devicePaths[src.viewGdiDeviceName] = path.ToLowerInvariant();
                bool builtIn = tgt.outputTechnology is 0x80000000 or 11 or 13;   // internal, embedded DisplayPort, UDI embedded
                var name = builtIn ? "Built-in Display" : tgt.monitorFriendlyDeviceName?.Trim() ?? "";
                if (name.Length > 0) raw[src.viewGdiDeviceName] = name;
            }
        }
        catch (Exception e) { Log.Write("display names: " + e.Message); }
        // two with the same name: the size, or the order from the left
        var named = new Dictionary<string, string>();
        foreach (var s in screens)
        {
            if (!raw.TryGetValue(s.DeviceName, out var n)) continue;
            var same = screens.Where(o => raw.TryGetValue(o.DeviceName, out var m) && m == n).ToList();
            if (same.Count < 2) { named[s.DeviceName] = n; continue; }
            var sameSize = same.Where(o => o.Bounds.Size == s.Bounds.Size).ToList();
            named[s.DeviceName] = sameSize.Count < 2 ? $"{n} ({s.Bounds.Width}×{s.Bounds.Height})"
                : $"{n} ({sameSize.OrderBy(o => o.Bounds.X).ToList().IndexOf(s) + 1})";
        }
        return named;
    }

    const uint QDC_ONLY_ACTIVE_PATHS = 2;
    [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags, out uint paths, out uint modes);
    [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags, ref uint np, [Out] DISPLAYCONFIG_PATH_INFO[] paths, ref uint nm, [Out] DISPLAYCONFIG_MODE_INFO[] modes, IntPtr topology);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref DISPLAYCONFIG_SOURCE_DEVICE_NAME info);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref DISPLAYCONFIG_TARGET_DEVICE_NAME info);

    [StructLayout(LayoutKind.Sequential)] struct LUID { public uint Low; public int High; }
    [StructLayout(LayoutKind.Sequential)] struct DISPLAYCONFIG_PATH_SOURCE_INFO { public LUID adapterId; public uint id; public uint modeInfoIdx; public uint statusFlags; }
    [StructLayout(LayoutKind.Sequential)] struct DISPLAYCONFIG_RATIONAL { public uint n, d; }
    [StructLayout(LayoutKind.Sequential)] struct DISPLAYCONFIG_PATH_TARGET_INFO
    {
        public LUID adapterId; public uint id; public uint modeInfoIdx; public uint outputTechnology; public uint rotation; public uint scaling;
        public DISPLAYCONFIG_RATIONAL refreshRate; public uint scanLineOrdering; public int targetAvailable; public uint statusFlags;
    }
    [StructLayout(LayoutKind.Sequential)] struct DISPLAYCONFIG_PATH_INFO { public DISPLAYCONFIG_PATH_SOURCE_INFO sourceInfo; public DISPLAYCONFIG_PATH_TARGET_INFO targetInfo; public uint flags; }
    // (the mode union is 64 bytes after its header: only its size matters here)
    [StructLayout(LayoutKind.Sequential)] struct DISPLAYCONFIG_MODE_INFO { public uint infoType; public uint id; public LUID adapterId; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 48)] public byte[] mode; }
    [StructLayout(LayoutKind.Sequential)] struct DISPLAYCONFIG_DEVICE_INFO_HEADER { public uint type; public uint size; public LUID adapterId; public uint id; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct DISPLAYCONFIG_SOURCE_DEVICE_NAME
    {
        public DISPLAYCONFIG_DEVICE_INFO_HEADER header;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string viewGdiDeviceName;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct DISPLAYCONFIG_TARGET_DEVICE_NAME
    {
        public DISPLAYCONFIG_DEVICE_INFO_HEADER header; public uint flags; public uint outputTechnology;
        public ushort edidManufactureId; public ushort edidProductCodeId; public uint connectorInstance;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)] public string monitorFriendlyDeviceName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string monitorDevicePath;
    }
}
