using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Htqlhdk.Core;

public static class OwnershipNetwork
{
    private static readonly string[] ReservedSuffixes = [".localhost", ".local", ".internal", ".invalid", ".test", ".example"];
    public static bool IsDnsName(string host) => !IPAddress.TryParse(host, out _) && host.Contains('.', StringComparison.Ordinal) &&
        !ReservedSuffixes.Any(suffix => host.EndsWith(suffix, StringComparison.OrdinalIgnoreCase));

    public static bool IsPublic(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6) { address = address.MapToIPv4(); }
        byte[] b = address.GetAddressBytes();
        if (address.AddressFamily == AddressFamily.InterNetwork)
        {
            if (b[0] is 0 or 10 or 127 || b[0] >= 224 || b[0] == 100 && b[1] is >= 64 and <= 127 ||
                b[0] == 169 && b[1] == 254 || b[0] == 172 && b[1] is >= 16 and <= 31 ||
                b[0] == 192 && (b[1] == 168 || b[1] == 0 && b[2] is 0 or 2 || b[1] == 88 && b[2] == 99) ||
                b[0] == 198 && (b[1] is 18 or 19 || b[1] == 51 && b[2] == 100) ||
                b[0] == 203 && b[1] == 0 && b[2] == 113) { return false; }
            return true;
        }
        return b.Length == 16 && (b[0] & 0xe0) == 0x20 &&
            !(b[0] == 0x20 && b[1] == 0x01 && (b[2] < 2 || b[2] == 0x0d && b[3] == 0xb8)) &&
            !(b[0] == 0x20 && b[1] == 0x02) && !(b[0] == 0x3f && b[1] == 0xff && (b[2] & 0xf0) == 0);
    }

    public static void RequirePublicAnswers(IReadOnlyCollection<IPAddress> addresses)
    {
        if (addresses.Count == 0 || addresses.Count > 16 || addresses.Any(address => !IsPublic(address)))
        { throw new IOException("Verification destination is not public."); }
    }
}

public sealed record OwnershipProbeResult(bool Verified, string Message);
public interface IWebsiteOwnershipProbe
{
    Task<OwnershipProbeResult> CheckAsync(JsonObject proof, CancellationToken ct);
}

public sealed class OwnershipProbe : IWebsiteOwnershipProbe
{
    private readonly HashSet<string> privateOrigins;

    public OwnershipProbe() : this((Environment.GetEnvironmentVariable("HTQLHDK_OWNERSHIP_PRIVATE_ORIGINS") ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)) { }
    public OwnershipProbe(IEnumerable<string> allowedPrivateOrigins)
    {
        privateOrigins = allowedPrivateOrigins.Select(WebsiteOwnership.Origin).ToHashSet(StringComparer.Ordinal);
    }

    public async Task<OwnershipProbeResult> CheckAsync(JsonObject proof, CancellationToken ct)
    {
        if (proof.Optional("method") is not "File" and not "DnsTxt" || !Guid.TryParseExact(proof.Optional("challengeId"), "N", out _) ||
            proof.Optional("token") is not { Length: 64 } token || !token.All(char.IsAsciiHexDigit))
        { return new(false, "Mã xác minh không hợp lệ. Hãy tạo mã mới."); }
        using CancellationTokenSource deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(10));
        try
        {
            bool valid = proof.Text("method") == "File" ? await CheckFileAsync(proof, deadline.Token) : await CheckDnsAsync(proof, deadline.Token);
            return new(valid, valid ? "Đã xác minh quyền kiểm soát website." : "Chưa tìm thấy đúng mã xác minh. Kiểm tra nội dung file hoặc bản ghi DNS TXT rồi thử lại.");
        }
        catch (Exception exception) when (exception is HttpRequestException or IOException or SocketException or JsonException or FormatException || exception is OperationCanceledException && !ct.IsCancellationRequested)
        {
            return new(false, "Không kiểm tra được bằng chứng. Kiểm tra URL, HTTPS, DNS và chính sách mạng của máy quét; file không được chuyển hướng.");
        }
    }

    private async Task<bool> CheckFileAsync(JsonObject proof, CancellationToken ct)
    {
        Uri target = ScopeRules.SafeUrl(proof.Text("targetUrl"));
        string origin = WebsiteOwnership.Origin(target.AbsoluteUri);
        bool permittedPrivate = privateOrigins.Contains(origin);
        if (!permittedPrivate && target.Port is not 80 and not 443) { throw new IOException("Unsupported public verification port."); }
        IPAddress[] addresses = permittedPrivate && target.IdnHost == "host.docker.internal" ? [IPAddress.Loopback] :
            await Dns.GetHostAddressesAsync(target.IdnHost, ct);
        if (!permittedPrivate) { OwnershipNetwork.RequirePublicAnswers(addresses); }
        if (addresses.Length == 0) { return false; }
        IPAddress pinned = addresses[0];
        using SocketsHttpHandler handler = new()
        {
            AllowAutoRedirect = false, UseProxy = false, UseCookies = false,
            ConnectCallback = async (context, token) =>
            {
                Socket socket = new(pinned.AddressFamily, SocketType.Stream, ProtocolType.Tcp);
                try
                {
                    await socket.ConnectAsync(new IPEndPoint(pinned, context.DnsEndPoint.Port), token);
                    return new NetworkStream(socket, ownsSocket: true);
                }
                catch { socket.Dispose(); throw; }
            }
        };
        using HttpClient client = new(handler);
        using HttpRequestMessage request = new(HttpMethod.Get, origin + WebsiteOwnership.FilePath(proof));
        request.Headers.Accept.ParseAdd("text/plain");
        using HttpResponseMessage response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        if (response.StatusCode != HttpStatusCode.OK) { return false; }
        string value = await BoundedTextAsync(response, 4096, ct);
        return value.Trim().TrimStart('\uFEFF').Equals(WebsiteOwnership.ExpectedValue(proof), StringComparison.Ordinal);
    }

    private static async Task<bool> CheckDnsAsync(JsonObject proof, CancellationToken ct)
    {
        string host = ScopeRules.SafeUrl(proof.Text("targetUrl")).IdnHost;
        if (!OwnershipNetwork.IsDnsName(host)) { return false; }
        string name = "_htqlhdk-verification." + host;
        using HttpClientHandler handler = new() { AllowAutoRedirect = false, UseCookies = false, UseProxy = false };
        using HttpClient client = new(handler);
        using HttpRequestMessage request = new(HttpMethod.Get, "https://cloudflare-dns.com/dns-query?name=" + Uri.EscapeDataString(name) + "&type=TXT");
        request.Headers.Accept.ParseAdd("application/dns-json");
        using HttpResponseMessage response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        if (!response.IsSuccessStatusCode) { return false; }
        string json = await BoundedTextAsync(response, 65536, ct);
        return MatchesDnsAnswer(json, name, WebsiteOwnership.ExpectedValue(proof));
    }

    public static bool MatchesDnsAnswer(string json, string name, string expected)
    {
        try
        {
            JsonNode? response = JsonNode.Parse(json, documentOptions: new JsonDocumentOptions { MaxDepth = 16 });
            if (response?["Status"]?.GetValue<int>() != 0 || response["TC"]?.GetValue<bool>() == true || response["Answer"] is not JsonArray answers) { return false; }
            return answers.OfType<JsonObject>().Any(answer => answer["type"]?.GetValue<int>() == 16 &&
                answer["name"]?.GetValue<string>().TrimEnd('.').Equals(name.TrimEnd('.'), StringComparison.OrdinalIgnoreCase) == true &&
                DecodeTxt(answer["data"]?.GetValue<string>() ?? "") == expected);
        }
        catch (Exception exception) when (exception is JsonException or InvalidOperationException or FormatException) { return false; }
    }

    public static string? DecodeTxt(string data)
    {
        if (data.Length > 4096) { return null; }
        StringBuilder value = new();
        int index = 0;
        while (index < data.Length)
        {
            while (index < data.Length && data[index] == ' ') { index++; }
            if (index >= data.Length) { break; }
            if (data[index++] != '"') { return null; }
            bool closed = false;
            while (index < data.Length)
            {
                char c = data[index++];
                if (c == '"') { closed = true; break; }
                if (c == '\\')
                {
                    if (index >= data.Length) { return null; }
                    c = data[index++];
                    if (char.IsAsciiDigit(c))
                    {
                        if (index + 1 >= data.Length || !char.IsAsciiDigit(data[index]) || !char.IsAsciiDigit(data[index + 1])) { return null; }
                        int octet = (c - '0') * 100 + (data[index++] - '0') * 10 + data[index++] - '0';
                        if (octet > 255) { return null; }
                        c = (char)octet;
                    }
                    else if (c is not '\\' and not '"') { return null; }
                }
                value.Append(c);
            }
            if (!closed || index < data.Length && data[index] != ' ') { return null; }
        }
        return value.ToString();
    }

    private static async Task<string> BoundedTextAsync(HttpResponseMessage response, int maximum, CancellationToken ct)
    {
        if (response.Content.Headers.ContentLength > maximum) { throw new IOException("Verification response is too large."); }
        await using Stream stream = await response.Content.ReadAsStreamAsync(ct);
        byte[] buffer = new byte[maximum + 1];
        int total = 0, read;
        while (total < buffer.Length && (read = await stream.ReadAsync(buffer.AsMemory(total), ct)) > 0) { total += read; }
        if (total > maximum) { throw new IOException("Verification response is too large."); }
        return new UTF8Encoding(false, true).GetString(buffer, 0, total);
    }
}
