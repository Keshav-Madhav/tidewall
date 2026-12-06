using System.Security.Cryptography;
using System.Text;
using Velopack;
using Velopack.Exceptions;
using Velopack.Logging;
using Velopack.Sources;

namespace Tidewall;

/// Updates, from the GitHub releases (Velopack: the installer's own update channel for this machine's processor).
/// Checked at launch and every 6 hours; a new version downloads in the background and installs while the screen is
/// locked (or straight away from Settings), then Tidewall starts again. Off in Settings: nothing is checked.
/// Only a feed signed with Tidewall's update key is believed, and every package is checked against it (SignedSource),
/// as the Mac checks its update.json: GitHub's TLS alone used to be all that stood between a release and every PC.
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

    public Updater()
    {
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
            Log.Write($"update: {found.TargetFullRelease.Version} found");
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
        manager.ApplyUpdatesAndRestart(ready, ["--background"]);
    }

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
