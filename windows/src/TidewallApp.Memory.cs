using System.Globalization;
using Microsoft.Web.WebView2.Core;

namespace Tidewall;

/// A wall's page process holding far more memory than it settled at gets fresh pages, as on the Mac (App+Memory.swift):
/// a page that rebuilt itself many times (a world laid out across displays, screens covered and uncovered) can keep
/// hundreds of MB of freed arrays it never gives back; new pages start in a clean process. Checked every five minutes
/// against the process's own size once it settled (every page in it shown for two minutes), past settled + the larger
/// of 250 MB and 80 %, and done only at a quiet moment (a minute without mouse or keys), with the usual hand-over: each
/// display keeps its wall until the new page is ready.
internal sealed partial class TidewallApp
{
    readonly Dictionary<int, double> memBaseline = [];
    bool memChecking;

    /// --memwatch EVERY,MB (tests): check every EVERY seconds, fresh pages past settled + MB, settled after 5 s, without
    /// waiting for a quiet moment.
    static readonly (int Every, double MB)? memTest =
        Args.Value("--memwatch")?.Split(',') is [var e, var m] && int.TryParse(e, out int every) && every > 0
        && double.TryParse(m, NumberStyles.Float, CultureInfo.InvariantCulture, out double mb) ? (every, mb) : null;

    /// From the clock, once a second.
    async void MemoryTick()
    {
        if (ticks % (memTest?.Every ?? 300) != 0 || released || memChecking || walls.Count == 0) return;
        if (Wallpaper.SharedEnvironment is not { } env) return;
        memChecking = true;
        try
        {
            IReadOnlyList<CoreWebView2ProcessExtendedInfo> infos;
            try { infos = await env.GetProcessExtendedInfosAsync(); }
            catch (Exception) { return; }                                  // (an older WebView2, or the browser going)
            // each page process, and the walls whose pages it holds (by their main frame, or else their address)
            var byPid = new Dictionary<int, List<Wallpaper>>();
            foreach (var p in infos)
            {
                if (p.ProcessInfo.Kind != CoreWebView2ProcessKind.Renderer) continue;
                var frames = p.AssociatedFrameInfos.ToList();
                if (frames.Any(f => f.Source.Contains("/ui/") || SettingsWindow.Ours(f.Source))) continue;   // (the Settings window's: it frees all of it when it closes)
                var mine = walls.Where(w => w.Ready && !w.Frozen && frames.Any(f => w.Holds(f))).ToList();
                if (mine.Count > 0) byPid[p.ProcessInfo.ProcessId] = mine;
            }
            var now = DateTime.UtcNow;
            foreach (var (pid, held) in byPid)
            {
                if (MegabytesOf(pid) is not { } mb) continue;
                if (!memBaseline.TryGetValue(pid, out var settled))
                {
                    // the baseline: the process's size once every page in it has been showing for two minutes
                    if (held.All(w => w.ShownSince is { } t && (now - t).TotalSeconds > (memTest == null ? 120 : 5)))
                    {
                        memBaseline[pid] = mb;
                        Log.Write($"memory: page process {pid} settled at {mb:0} MB");
                    }
                    continue;
                }
                double limit = settled + Math.Max(memTest?.MB ?? 250, memTest == null ? settled * 0.8 : 0);
                if (mb <= limit || (memTest == null && Native.IdleSeconds() < 60)) continue;
                Log.Write($"memory: page process {pid} at {mb:0} MB (settled at {settled:0}): fresh pages for {held.Count} display(s)");
                memBaseline.Remove(pid);
                foreach (var w in held) SlotOf(w)?.Replace(null);
            }
            foreach (var gone in memBaseline.Keys.Where(p => !byPid.ContainsKey(p)).ToList()) memBaseline.Remove(gone);   // (processes that went away)
        }
        finally { memChecking = false; }
    }

    /// A process's own memory (private bytes), in MB.
    static double? MegabytesOf(int pid)
    {
        try { using var p = System.Diagnostics.Process.GetProcessById(pid); return p.PrivateMemorySize64 / 1048576.0; }
        catch (Exception) { return null; }
    }
}
