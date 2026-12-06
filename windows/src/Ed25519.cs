using System.Numerics;
using System.Security.Cryptography;

namespace Tidewall;

/// Ed25519 signature checking (RFC 8032, section 5.1.7), for the update feed: .NET has no Ed25519 of its own (only
/// inside its composite ML-DSA keys), and Windows' CNG signs only with other curves. A plain transcription of the RFC's
/// reference verify, on BigInteger (a check takes a few milliseconds, once per update check); no secret ever passes
/// through it, so constant time doesn't matter. It accepts exactly what CryptoKit's isValidSignature does for honest
/// signatures and refuses non-canonical ones (S ≥ L, an encoding with y ≥ p, x = 0 with the sign bit set).
internal static class Ed25519
{
    static readonly BigInteger P = BigInteger.Pow(2, 255) - 19;
    static readonly BigInteger L = BigInteger.Pow(2, 252) + BigInteger.Parse("27742317777372353535851937790883648493");
    static readonly BigInteger D = Mod(-121665 * Inverse(121666));
    static readonly BigInteger SqrtM1 = BigInteger.ModPow(2, (P - 1) / 4, P);
    static readonly Point B = BasePoint();

    readonly record struct Point(BigInteger X, BigInteger Y, BigInteger Z, BigInteger T);   // extended coordinates

    /// Whether `signature` (64 bytes) is `publicKey`'s (32 bytes) over `message`.
    public static bool Verify(byte[] publicKey, byte[] message, byte[] signature)
    {
        if (publicKey.Length != 32 || signature.Length != 64) return false;
        if (Decompress(publicKey) is not { } a) return false;
        var rBytes = signature[..32];
        if (Decompress(rBytes) is not { } r) return false;
        var s = Number(signature[32..]);
        if (s >= L) return false;
        var h = BigInteger.Remainder(Number(SHA512.HashData([.. rBytes, .. publicKey, .. message])), L);
        return Same(Multiply(s, B), Add(r, Multiply(h, a)));
    }

    static BigInteger Number(byte[] littleEndian) => new(littleEndian, isUnsigned: true, isBigEndian: false);
    static BigInteger Mod(BigInteger v) { var m = BigInteger.Remainder(v, P); return m.Sign < 0 ? m + P : m; }
    static BigInteger Inverse(BigInteger v) => BigInteger.ModPow(Mod(v), P - 2, P);

    static Point Add(Point p, Point q)
    {
        var a = Mod((p.Y - p.X) * (q.Y - q.X));
        var b = Mod((p.Y + p.X) * (q.Y + q.X));
        var c = Mod(p.T * 2 * D * q.T);
        var d = Mod(p.Z * 2 * q.Z);
        BigInteger e = b - a, f = d - c, g = d + c, h = b + a;
        return new Point(Mod(e * f), Mod(g * h), Mod(f * g), Mod(e * h));
    }

    static Point Multiply(BigInteger s, Point p)
    {
        var q = new Point(0, 1, 1, 0);                                      // the neutral element
        while (s.Sign > 0)
        {
            if (!s.IsEven) q = Add(q, p);
            p = Add(p, p);
            s >>= 1;
        }
        return q;
    }

    static bool Same(Point p, Point q) =>
        Mod(p.X * q.Z - q.X * p.Z).IsZero && Mod(p.Y * q.Z - q.Y * p.Z).IsZero;

    static BigInteger? RecoverX(BigInteger y, int sign)
    {
        if (y >= P) return null;
        var x2 = Mod((y * y - 1) * Inverse(D * y * y + 1));
        if (x2.IsZero) return sign == 1 ? null : BigInteger.Zero;
        var x = BigInteger.ModPow(x2, (P + 3) / 8, P);
        if (!Mod(x * x - x2).IsZero) x = Mod(x * SqrtM1);
        if (!Mod(x * x - x2).IsZero) return null;
        if ((x.IsEven ? 0 : 1) != sign) x = P - x;
        return x;
    }

    static Point? Decompress(byte[] bytes)
    {
        if (bytes.Length != 32) return null;
        var y = Number(bytes);
        int sign = (int)(y >> 255);
        y &= (BigInteger.One << 255) - 1;
        if (RecoverX(y, sign) is not { } x) return null;
        return new Point(x, y, 1, Mod(x * y));
    }

    static Point BasePoint()
    {
        var y = Mod(4 * Inverse(5));
        var x = RecoverX(y, 0)!.Value;
        return new Point(x, y, 1, Mod(x * y));
    }
}
