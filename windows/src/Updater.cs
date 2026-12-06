using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using Velopack;
using Velopack.Exceptions;
using Velopack.Locators;
using Velopack.Logging;
using Velopack.Sources;

namespace Tidewall;

/// Updates, from the GitHub releases (Velopack: the installer's own update channel for this machine's processor).
/// Checked at launch and every 6 hours; a new version downloads in the background and installs while the screen is
/// locked (or straight away from Settings), then Tidewall starts again. Off in Settings: nothing is checked.
/// Only a feed signed with Tidewall's update key is believed, and every package is checked against it (SignedSource),
/// as the Mac checks its update.json: GitHub's TLS alone used to be all that stood between a release and every PC.
/// And as on the Mac, a version whose walls don't come up is taken back: before an update is applied, this version's
/// package is kept and a watcher started (WatchScript); the new one writes update-alive once a wall is ready, and if
/// it doesn't within 3 minutes of starting, the watcher puts this version back. A version that failed twice is skipped.
internal sealed class Updater
{
    const string Repo = "https://github.com/Keshav-Madhav/tidewall";
    readonly UpdateManager? manager;
    readonly System.Windows.Forms.Timer timer = new() { Interval = 6 * 3600 * 1000 };
    UpdateInfo? found;
    UpdateInfo? ready;

    /// idle, checking, downloading, ready, current, failed, off — the Settings page's words.
    public string State { get; private set; } = "idle";
    public string? Version => (ready ?? found)?.TargetFullRelease.Version.ToString();
    /// The waiting update's own notes (its CHANGELOG section, packed into it), for What's New.
    public string? Notes => (ready ?? found)?.TargetFullRelease.NotesMarkdown is { Length: > 0 } md ? md : null;
    public string? Error { get; private set; }
    public long Checked { get; private set; }
    public event Action? Changed;

    static string Alive => Path.Combine(Config.DataDir, "update-alive");
    static string Result => Path.Combine(Config.DataDir, "update-result");
    static string RollbackDir => Path.Combine(Config.DataDir, "rollback");
#if !TIDEWALL_TEST_NEVER_ALIVE
    bool cameUp;
#endif

    public Updater()
    {
        ReadLastInstall();
        try
        {
            // tests: TIDEWALL_UPDATE_SOURCE=<folder> takes updates from a local folder of packages instead of GitHub
            var local = Environment.GetEnvironmentVariable("TIDEWALL_UPDATE_SOURCE") is { Length: > 0 } l ? l : null;
            IUpdateSource source = local != null
                ? SignedSource.FromFolder(new SimpleFileSource(new DirectoryInfo(local)), local)
                : SignedSource.FromGitHub(new GithubSource(Repo, null, false), Repo);
            manager = new UpdateManager(source);
            if (!manager.IsInstalled) manager = null;   // a development build, run from a folder: nothing to update
        }
        catch (Exception e) { Log.Write($"updates: {e.Message}"); manager = null; }
        if (manager == null) { State = "off"; Error = "This copy wasn't installed with the installer, so it doesn't update itself."; return; }
        timer.Tick += (_, _) => _ = Check();
        timer.Start();
        if (Config.AutoUpdate) _ = Check();
    }

    public async Task Check(bool manual = false)
    {
        if (manager == null || State is "checking" or "downloading" or "ready") return;
        if (!Config.AutoUpdate && !manual) return;
        Set("checking");
        try
        {
            found = await manager.CheckForUpdatesAsync();
            Checked = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            if (found == null) { Set("current"); return; }
            if (Config.UpdateFailures(found.TargetFullRelease.Version.ToString()) > 1)
            {
                Log.Write($"update: {found.TargetFullRelease.Version} didn't start here twice; waiting for a newer one");
                found = null; Set("current"); return;
            }
            Log.Write($"update: {found.TargetFullRelease.Version} found");
            KeepThisVersion();                                            // (before the download: it deletes older packages)
            Set("downloading");
            await manager.DownloadUpdatesAsync(found);
            ready = found;
            Log.Write($"update: {ready.TargetFullRelease.Version} ready");
            Set("ready");
            if (Environment.GetEnvironmentVariable("TIDEWALL_UPDATE_INSTALL_NOW") == "1") Install();   // tests: no waiting for a lock
        }
        catch (Exception e) { Error = e.Message; Log.Write($"update failed: {e.Message}"); Set("failed"); }
    }

    /// Install the downloaded version now and start it again (in the background, as at login).
    public void Install()
    {
        if (manager == null || ready == null) return;
        Log.Write($"update: installing {ready.TargetFullRelease.Version}");
        WatchForComingUp(ready.TargetFullRelease.Version.ToString());
        manager.ApplyUpdatesAndRestart(ready, ["--background"]);
    }

    /// A wall is up: an update's watcher waits for this before it lets go of the version it could put back.
    public void CameUp()
    {
#if !TIDEWALL_TEST_NEVER_ALIVE   // (a test build of a release that never comes up: windows/pack.sh … -p:TidewallTestNeverAlive=true)
        if (cameUp) return;
        cameUp = true;
        try { File.WriteAllText(Alive, Config.Version); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Log.Write($"update: can't say this copy is up ({e.Message})"); }
#endif
    }

    /// What the last update's watcher found (it leaves update-result): taken in, or put back.
    void ReadLastInstall()
    {
        try
        {
            if (!File.Exists(Result)) return;
            var parts = File.ReadAllText(Result).Trim().Split(' ');
            File.Delete(Result);
            if (parts.Length != 2) return;
            if (parts[0] == "ok") { Log.Write($"update: {parts[1]} installed"); return; }
            Config.RecordUpdateFailure(parts[1]);
            Error = $"Version {parts[1]} didn't start on this PC, so Tidewall went back to {Config.Version}.";
            Log.Write($"update: installing {parts[1]} didn't work ({parts[0]}); keeping {Config.Version}");
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Log.Write($"update: the last result can't be read ({e.Message})"); }
    }

    static string Previous => Path.Combine(RollbackDir, "previous.nupkg");
    static string PreviousVersion => Path.Combine(RollbackDir, "previous.version");

    /// Before an update downloads (Velopack deletes the other packages once it has the new one), this version's own
    /// package is copied aside, to put back if the new version doesn't come up. Without it, updates still go in, as
    /// before: just without a way back.
    static void KeepThisVersion()
    {
        try
        {
            if (File.Exists(Previous) && File.Exists(PreviousVersion) && File.ReadAllText(PreviousVersion).Trim() == Config.Version) return;   // (kept already)
            var loc = VelopackLocator.Current;
            var mine = loc.GetLocalPackages().FirstOrDefault(a => a.Type == VelopackAssetType.Full && a.Version.ToString() == Config.Version);
            string? src = mine?.FileName is { Length: > 0 } f && loc.PackagesDir is { Length: > 0 } pd ? Path.Combine(pd, f) : null;
            if ((src == null || !File.Exists(src)) && loc.PackagesDir is { Length: > 0 } dir && Directory.Exists(dir))   // (the installer's own name for it)
                src = Directory.EnumerateFiles(dir, $"*-{Config.Version}-*full.nupkg").Concat(Directory.EnumerateFiles(dir, $"*-{Config.Version}-full.nupkg")).FirstOrDefault();
            if (src == null || !File.Exists(src)) { Log.Write($"update: no package of {Config.Version} here to go back to"); return; }
            Directory.CreateDirectory(RollbackDir);
            File.Copy(src, Previous, overwrite: true);
            File.WriteAllText(PreviousVersion, Config.Version);
            Log.Write($"update: {Config.Version} kept to go back to ({Path.GetFileName(src)})");
        }
        catch (Exception e) { Log.Write($"update: {Config.Version} not kept to go back to ({e.Message})"); }
    }

    /// As an update goes in: a watcher, outside the app's folder (Update.exe stops whatever runs from there), puts this
    /// version back if the new one doesn't come up.
    static void WatchForComingUp(string v)
    {
        try
        {
            if (!File.Exists(Previous) || !File.Exists(PreviousVersion) || File.ReadAllText(PreviousVersion).Trim() != Config.Version
                || VelopackLocator.Current.RootAppDir is not { Length: > 0 } root)
            { Log.Write($"update: installing {v} without a way back (no package of {Config.Version} kept)"); return; }
            if (File.Exists(Alive)) File.Delete(Alive);
            if (File.Exists(Result)) File.Delete(Result);
            var script = Path.Combine(RollbackDir, "watch.ps1");
            File.WriteAllText(script, WatchScript);
            var psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe"))
            { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = RollbackDir };
            foreach (var a in new[] { "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", script,
                                      "-V", v, "-AppPid", Environment.ProcessId.ToString(), "-Root", root, "-Data", Config.DataDir })
                psi.ArgumentList.Add(a);
            using var p = Process.Start(psi);
            Log.Write($"update: a watcher waits for {v} to come up, with {Config.Version} kept to go back to");
        }
        catch (Exception e) { Log.Write($"update: no watcher ({e.Message}); installing {v} anyway"); }
    }

    /// The watcher (powershell.exe, so it isn't stopped with the app): as the Mac's install helper does
    /// (Sources/Update/InstallScript.swift), it waits for this copy to go, then for the new version's update-alive,
    /// 3 minutes from its start (5 for it to start at all); without it, stops the new version, applies the kept package
    /// with Update.exe, starts Tidewall again and leaves the outcome in update-result for that launch to read. Came up:
    /// the kept package goes (put back, it stays: the next try at that update keeps the same one).
    const string WatchScript = """
        param([string]$V, [int]$AppPid, [string]$Root, [string]$Data)
        $ok = Join-Path $Data 'update-alive'; $res = Join-Path $Data 'update-result'; $dir = Join-Path $Data 'rollback'
        $prev = Join-Path $dir 'previous.nupkg'; $log = Join-Path $dir 'watch.log'
        function Note($s) { try { Add-Content -LiteralPath $log -Value ('{0:yyyy-MM-dd HH:mm:ss}Z {1}' -f (Get-Date).ToUniversalTime(), $s) } catch { } }
        function Report($s) { Set-Content -LiteralPath $res -Value $s -Encoding ascii; Note $s }
        function Mine { Get-Process Tidewall -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase) } }
        function Up { (Test-Path -LiteralPath $ok) -and (((Get-Content -LiteralPath $ok -Raw -ErrorAction SilentlyContinue) -replace '\s', '') -eq $V) }
        Note "watching for $V (pid $AppPid going)"
        for ($i = 0; $i -lt 600 -and (Get-Process -Id $AppPid -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 200 }
        $started = $null
        for ($i = 0; $i -lt 2400; $i++) {
          if (Up) { Remove-Item -LiteralPath $prev, (Join-Path $dir 'previous.version') -Force -ErrorAction SilentlyContinue; Report "ok $V"; exit 0 }
          if (-not $started -and (Mine)) { $started = Get-Date; Note "$V started" }
          if ($started -and ((Get-Date) - $started).TotalMinutes -ge 3) { break }
          if (-not $started -and $i -ge 1500) { break }
          Start-Sleep -Milliseconds 200
        }
        Note "$V didn't come up: putting the previous version back"
        Mine | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1
        $outcome = 'rollbackfailed'
        if (Test-Path -LiteralPath $prev) {
          # a copy is applied (Update.exe takes the package it's given away): the kept one stays for a second try
          $apply = Join-Path $dir 'apply.nupkg'
          Copy-Item -LiteralPath $prev -Destination $apply -Force
          $p = Start-Process -FilePath (Join-Path $Root 'Update.exe') -ArgumentList @('--silent', 'apply', '--norestart', '--package', "`"$apply`"") -Wait -PassThru -WindowStyle Hidden
          Note "Update.exe apply exited $($p.ExitCode); kept: $(Test-Path -LiteralPath $prev)"
          Remove-Item -LiteralPath $apply -Force -ErrorAction SilentlyContinue
          if ($p.ExitCode -eq 0) { $outcome = 'rolledback' }
        }
        # the version taken back leaves no package behind: nothing for Velopack to take for an update still to apply
        Get-ChildItem -LiteralPath (Join-Path $Root 'packages') -Filter "*-$V-*.nupkg" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
        Get-ChildItem -LiteralPath (Join-Path $Root 'packages') -Filter "*-$V-full.nupkg" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
        Report "$outcome $V"
        Start-Process -FilePath (Join-Path $Root 'current\Tidewall.exe') -ArgumentList '--background'
        """;

    /// The screen just locked: a good moment, nobody is looking at the wallpaper.
    public void Locked() { if (Config.AutoUpdate && ready != null) Install(); }

    void Set(string s) { State = s; Changed?.Invoke(); }
}

/// A Windows update feed's signature: Ed25519 over "tidewall-windows-feed-v1", the channel (win-x64, win-arm64) and the
/// SHA-256 of the feed's exact bytes, made by release.yml with the key that signs the Mac's update.json
/// (tools/update-sign.swift sign-feed) and published beside the feed as releases.CHANNEL.json.sig (base64).
internal static class FeedSignature
{
    /// Tidewall's update keys: the CI key and the offline backup, exactly the Mac's (Sources/Update/Updater.swift
    /// publicKeys). Never change these: every installed copy would refuse later updates.
    public static readonly string[] PublicKeys = ["jjgDHnSJpmtt4178OEDmCcY5tCnQ3yryG8fnEPBxvyE=", "KsHXWESHYkG6q4hV1qc6fYixqZj5UcoS/34N+7Gwycw="];

    public static byte[] Message(string channel, byte[] feed) =>
        Encoding.UTF8.GetBytes($"tidewall-windows-feed-v1\n{channel}\n{Convert.ToHexStringLower(SHA256.HashData(feed))}");

    /// Whether `signature` (the .sig file's text: base64) signs this channel's feed under one of `keys`.
    public static bool Verify(string channel, byte[] feed, string signature, IEnumerable<string> keys)
    {
        byte[] sig;
        try { sig = Convert.FromBase64String(signature.Trim()); } catch (FormatException) { return false; }
        var message = Message(channel, feed);
        foreach (var key in keys)
        {
            try { if (Ed25519.Verify(Convert.FromBase64String(key), message, sig)) return true; }
            catch (FormatException) { }
        }
        return false;
    }
}

/// An update source that believes only what's signed: the feed Velopack reads (from GitHub, or a test folder) is
/// matched against the signed feed beside it, asset by asset (name, version, kind, size, SHA-1 and SHA-256), and only
/// signed assets are offered; each package downloaded is checked against the signed SHA-256 and size before Velopack
/// sees it (as well as by Velopack's own check). No signature, a bad one, or a package that doesn't match: no update.
internal sealed class SignedSource(IUpdateSource inner, Func<string, Task<(byte[] Feed, string Signature)?>> fetchSigned, string[] keys) : IUpdateSource
{
    readonly Dictionary<string, VelopackAsset> signedAssets = new(StringComparer.OrdinalIgnoreCase);

    public static SignedSource FromGitHub(IUpdateSource inner, string repo) => new(inner, async channel =>
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(60) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd($"Tidewall/{Config.Version}");
        var url = $"{repo}/releases/latest/download/releases.{channel}.json";
        try { return (await http.GetByteArrayAsync(url), await http.GetStringAsync(url + ".sig")); }
        catch (HttpRequestException e) when (e.StatusCode == System.Net.HttpStatusCode.NotFound) { return null; }
    }, FeedSignature.PublicKeys);

    /// A test folder (TIDEWALL_UPDATE_SOURCE): its feed must be signed too; by Tidewall's keys, or by a throwaway test key
    /// given in TIDEWALL_UPDATE_TESTKEY (honoured only for a local folder, never for GitHub).
    public static SignedSource FromFolder(IUpdateSource inner, string folder) => new(inner, channel =>
    {
        string feed = Path.Combine(folder, $"releases.{channel}.json"), sig = feed + ".sig";
        return Task.FromResult<(byte[], string)?>(File.Exists(feed) && File.Exists(sig) ? (File.ReadAllBytes(feed), File.ReadAllText(sig)) : null);
    }, [.. FeedSignature.PublicKeys, .. Environment.GetEnvironmentVariable("TIDEWALL_UPDATE_TESTKEY") is { Length: > 0 } k ? [k] : Array.Empty<string>()]);

    public async Task<VelopackAssetFeed> GetReleaseFeed(IVelopackLogger logger, string? appId, string channel, Guid? stagingId = null, VelopackAsset? latestLocalRelease = null)
    {
        signedAssets.Clear();
        var offered = await inner.GetReleaseFeed(logger, appId, channel, stagingId, latestLocalRelease);   // (also readies it to download them)
        var got = await fetchSigned(channel) ?? throw new InvalidDataException("the update feed isn't signed (no signature beside it): not taken");
        if (!FeedSignature.Verify(channel, got.Feed, got.Signature, keys)) throw new InvalidDataException("the update feed's signature is invalid: not taken");
        foreach (var a in VelopackAssetFeed.FromJson(Encoding.UTF8.GetString(got.Feed)).Assets ?? [])
            if (a.FileName is { Length: > 0 } && a.SHA256 is { Length: 64 }) signedAssets[a.FileName] = a;
        var kept = (offered.Assets ?? []).Where(a => a.FileName != null && signedAssets.TryGetValue(a.FileName, out var s) && Same(a, s)).Select(a => signedAssets[a.FileName]).ToArray();
        Log.Write($"update: feed signature good ({channel}); {kept.Length} of {offered.Assets?.Length ?? 0} packages signed");
        return new VelopackAssetFeed { Assets = kept };
    }

    public async Task DownloadReleaseEntry(IVelopackLogger logger, VelopackAsset entry, string localFile, Action<int> progress, CancellationToken cancel = default)
    {
        if (!signedAssets.TryGetValue(entry.FileName ?? "", out var signed) || !Same(entry, signed))
            throw new InvalidDataException($"{entry.FileName} isn't in the signed update feed: not taken");
        await inner.DownloadReleaseEntry(logger, entry, localFile, progress, cancel);
        string sha;
        await using (var f = File.OpenRead(localFile))
        {
            if (f.Length != signed.Size) { f.Close(); File.Delete(localFile); throw new ChecksumFailedException(localFile, $"{entry.FileName} is {f.Length} bytes, the signed feed says {signed.Size}"); }
            sha = Convert.ToHexString(await SHA256.HashDataAsync(f, cancel));
        }
        if (!string.Equals(sha, signed.SHA256, StringComparison.OrdinalIgnoreCase))
        {
            File.Delete(localFile);
            throw new ChecksumFailedException(localFile, $"{entry.FileName} doesn't match the signed feed's SHA-256");
        }
        Log.Write($"update: {entry.FileName} matches the signed feed");
    }

    static bool Same(VelopackAsset a, VelopackAsset b) =>
        string.Equals(a.FileName, b.FileName, StringComparison.OrdinalIgnoreCase) && Equals(a.Version, b.Version) && a.Type == b.Type && a.Size == b.Size
        && string.Equals(a.SHA256, b.SHA256, StringComparison.OrdinalIgnoreCase) && string.Equals(a.SHA1 ?? "", b.SHA1 ?? "", StringComparison.OrdinalIgnoreCase);
}
