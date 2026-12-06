namespace Tidewall;

/// The layer Windows draws the desktop picture in, behind the icons. Asking Progman (the desktop) for 0x052C makes it
/// split off a WorkerW window for it; a window put there shows as the wallpaper, under the icons.
///
/// Before Windows 11 24H2 that WorkerW is a top-level window just behind the one holding the icons (SHELLDLL_DefView).
/// From 24H2 it's a child of Progman, beside the icons: a wallpaper then goes into Progman itself, just below the icons.
internal static class DesktopLayer
{
    const uint SpawnWorker = 0x052C;

    /// `Valid`: the layer was found whole (Explorer just restarting may not have made its icon view, or the WorkerW, yet:
    /// walls put in what's there then sat in the wrong layer, unseen or over the icons, for good).
    public sealed record Host(IntPtr Parent, IntPtr Icons, bool InsideProgman, bool Valid = true)
    {
        /// Still there as found (Explorer didn't restart or remake it).
        public bool Alive => Native.IsWindow(Parent) && (Icons == IntPtr.Zero || Native.IsWindow(Icons));
    }

    public static Host Find()
    {
        var progman = Native.FindWindow("Progman", null);
        if (progman == IntPtr.Zero) return new Host(Native.GetShellWindow(), IntPtr.Zero, false, Valid: false);
        Native.SendMessageTimeout(progman, SpawnWorker, new IntPtr(0xD), new IntPtr(0x1), Native.SMTO_NORMAL, 1000, out _);
        Native.SendMessageTimeout(progman, SpawnWorker, IntPtr.Zero, IntPtr.Zero, Native.SMTO_NORMAL, 1000, out _);

        var icons = Native.FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
        if (icons != IntPtr.Zero && Native.FindWindowEx(progman, IntPtr.Zero, "WorkerW", null) != IntPtr.Zero)
            return new Host(progman, icons, InsideProgman: true);

        IntPtr worker = IntPtr.Zero, iconsTop = IntPtr.Zero;
        Native.EnumWindows((top, _) =>
        {
            var view = Native.FindWindowEx(top, IntPtr.Zero, "SHELLDLL_DefView", null);
            if (view == IntPtr.Zero) return true;
            iconsTop = view;
            worker = Native.FindWindowEx(IntPtr.Zero, top, "WorkerW", null);
            return false;
        }, IntPtr.Zero);
        return new Host(worker != IntPtr.Zero ? worker : progman, iconsTop, InsideProgman: false, Valid: worker != IntPtr.Zero && iconsTop != IntPtr.Zero);
    }

    /// A window already in the desktop layer, moved and resized to a screen rectangle (its place among the desktop's
    /// windows kept).
    public static void Move(IntPtr window, Rectangle screen)
    {
        var origin = Origin(Native.GetParent(window));
        Native.SetWindowPos(window, IntPtr.Zero, screen.X - origin.X, screen.Y - origin.Y, screen.Width, screen.Height, Native.SWP_NOACTIVATE | Native.SWP_NOZORDER);
    }

    /// Where a desktop window's inside starts on the screen (its children are placed from there): the top left of all
    /// the displays, once Explorer has caught up with a change of them.
    static Point Origin(IntPtr parent)
    {
        var p = new Native.POINT();
        return parent != IntPtr.Zero && Native.ClientToScreen(parent, ref p) ? new Point(p.X, p.Y) : SystemInformation.VirtualScreen.Location;
    }

    /// Puts a window into the desktop layer at a screen rectangle (physical pixels).
    /// `below`: a wall this one replaces, which stays on top (its picture showing) until this one is ready.
    /// `show`: false to place it without showing it (it's shown after); `reorder`: it's there already, only its place
    /// among the desktop's windows (and its rectangle) is set again.
    public static void Attach(IntPtr window, Host host, Rectangle screen, IntPtr below = default, bool show = true, bool reorder = false)
    {
        if (!reorder)
        {
            var style = Native.GetWindowLongPtr(window, Native.GWL_STYLE).ToInt64();
            Native.SetWindowLongPtr(window, Native.GWL_STYLE, new IntPtr((style & ~Native.WS_POPUP) | Native.WS_CHILD));
            Native.SetParent(window, host.Parent);
            if (host.InsideProgman)
            {
                // 24H2: a child of Progman must be layered to be composed, and sit just below the icons
                Native.SetWindowLongPtr(window, Native.GWL_EXSTYLE, new IntPtr(Native.ExStyle(window) | Native.WS_EX_LAYERED));
                Native.SetLayeredWindowAttributes(window, 0, 255, Native.LWA_ALPHA);
            }
        }
        var origin = Origin(host.Parent);
        bool under = below != IntPtr.Zero && Native.IsWindow(below);
        Native.SetWindowPos(window, under ? below : host.InsideProgman ? host.Icons : IntPtr.Zero,
            screen.X - origin.X, screen.Y - origin.Y, screen.Width, screen.Height,
            Native.SWP_NOACTIVATE | (show && !reorder ? Native.SWP_SHOWWINDOW : 0) | (under || host.InsideProgman ? 0 : Native.SWP_NOZORDER));
    }
}
