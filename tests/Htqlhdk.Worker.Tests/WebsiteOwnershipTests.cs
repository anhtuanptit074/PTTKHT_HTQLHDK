using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Htqlhdk.Core;

namespace Htqlhdk.Worker.Tests;

[TestClass]
public sealed class WebsiteOwnershipTests
{
    [TestMethod]
    public void ProofIsBoundToCurrentOwnerExactUrlAndExpiry()
    {
        DateTime now = DateTime.UtcNow;
        JsonObject asset = new() { ["ownerId"] = 5L, ["baseUrl"] = "https://owned.example/app", ["ownership"] = new JsonObject
        { ["status"] = "Verified", ["ownerId"] = 5L, ["targetUrl"] = "https://owned.example/app", ["validUntil"] = now.AddHours(1) } };
        Assert.IsTrue(WebsiteOwnership.IsCurrent(asset, now));
        asset["ownerId"] = 6L; Assert.IsFalse(WebsiteOwnership.IsCurrent(asset, now));
        asset["ownerId"] = 5L; asset["baseUrl"] = "https://other.example/app"; Assert.IsFalse(WebsiteOwnership.IsCurrent(asset, now));
        asset["baseUrl"] = "https://owned.example/app"; Assert.IsFalse(WebsiteOwnership.IsCurrent(asset, now.AddHours(2)));
        asset["ownership"]!["status"] = "Checking"; Assert.IsFalse(WebsiteOwnership.IsCurrent(asset, now));
    }

    [TestMethod]
    public void ScopeCannotExpandAProofToOtherHostsPortsOrSubdomains()
    {
        WebsiteOwnership.RequireSameOrigin([new("Include", "Domain", "owned.example", "Exact"), new("Exclude", "URL", "https://owned.example/logout", "Prefix")], "https://owned.example/");
        WebsiteOwnership.RequireSameOrigin([new("Include", "URL", "https://owned.example/area", "Prefix")], "https://owned.example/");
        foreach (ScopeRule rule in new ScopeRule[] { new("Include", "Domain", "other.example", "Exact"), new("Include", "Subdomain", "owned.example", "Exact"), new("Include", "URL", "http://owned.example/", "Prefix"), new("Include", "URL", "https://owned.example:8443/", "Prefix") })
        { Assert.Throws<BusinessException>(() => WebsiteOwnership.RequireSameOrigin([rule], "https://owned.example/")); }
    }

    [TestMethod]
    [DataRow("127.0.0.1", false)]
    [DataRow("::1", false)]
    [DataRow("::ffff:127.0.0.1", false)]
    [DataRow("10.0.0.1", false)]
    [DataRow("169.254.169.254", false)]
    [DataRow("100.64.0.1", false)]
    [DataRow("192.168.1.1", false)]
    [DataRow("172.16.0.1", false)]
    [DataRow("192.0.2.1", false)]
    [DataRow("198.51.100.1", false)]
    [DataRow("203.0.113.1", false)]
    [DataRow("224.0.0.1", false)]
    [DataRow("fc00::1", false)]
    [DataRow("fe80::1", false)]
    [DataRow("2001:db8::1", false)]
    [DataRow("2002:7f00:1::1", false)]
    [DataRow("8.8.8.8", true)]
    [DataRow("2606:4700:4700::1111", true)]
    public void PublicProofFetchRejectsNonPublicAddresses(string value, bool expected) => Assert.AreEqual(expected, OwnershipNetwork.IsPublic(IPAddress.Parse(value)));

    [TestMethod]
    public void MixedDnsAnswersCannotHidePrivateDestination()
    {
        Assert.Throws<IOException>(() => OwnershipNetwork.RequirePublicAnswers([IPAddress.Parse("8.8.8.8"), IPAddress.Loopback]));
        Assert.Throws<IOException>(() => OwnershipNetwork.RequirePublicAnswers([]));
        OwnershipNetwork.RequirePublicAnswers([IPAddress.Parse("8.8.8.8")]);
    }

    [TestMethod]
    public void DnsTxtRequiresExactNameTypeValueAndCompleteResponse()
    {
        const string name = "_htqlhdk-verification.owned.example";
        const string expected = "htqlhdk-verification=unique-token";
        string response = JsonSerializer.Serialize(new { Status = 0, TC = false, Answer = new[] { new { name = name + ".", type = 16, data = "\"htqlhdk-verification=\" \"unique-token\"" } } });
        Assert.IsTrue(OwnershipProbe.MatchesDnsAnswer(response, name, expected));
        Assert.IsFalse(OwnershipProbe.MatchesDnsAnswer(response, "_htqlhdk-verification.other.example", expected));
        Assert.IsFalse(OwnershipProbe.MatchesDnsAnswer(response, name, expected + "-wrong"));
        Assert.IsFalse(OwnershipProbe.MatchesDnsAnswer(response.Replace("\"type\":16", "\"type\":5", StringComparison.Ordinal), name, expected));
        Assert.IsFalse(OwnershipProbe.MatchesDnsAnswer(response.Replace("\"TC\":false", "\"TC\":true", StringComparison.Ordinal), name, expected));
        Assert.IsFalse(OwnershipProbe.MatchesDnsAnswer("{\"Status\":\"unexpected\"}", name, expected));
        Assert.IsFalse(OwnershipProbe.MatchesDnsAnswer("not-json", name, expected));
        Assert.AreEqual("ab", OwnershipProbe.DecodeTxt("\"a\\098\""));
        Assert.IsNull(OwnershipProbe.DecodeTxt("\"unterminated"));
        Assert.IsNull(OwnershipProbe.DecodeTxt("\"token\"trailing"));
    }

    [TestMethod]
    public async Task HttpProofChecksRealContentAndNeverFollowsRedirects()
    {
        Assert.IsTrue(await ProbeFileAsync(200, expected => expected + "\n"));
        Assert.IsFalse(await ProbeFileAsync(200, _ => "wrong-token"));
        Assert.IsFalse(await ProbeFileAsync(200, expected => "<html>" + expected + "</html>"));
        Assert.IsFalse(await ProbeFileAsync(302, expected => expected));
        Assert.IsFalse(await ProbeFileAsync(200, _ => new string('a', 5000)));
        JsonObject privateProof = Proof("http://127.0.0.1:8088/");
        Assert.IsFalse((await new OwnershipProbe([]).CheckAsync(privateProof, default)).Verified);
    }

    private static JsonObject Proof(string url) => new() { ["method"] = "File", ["targetUrl"] = url, ["challengeId"] = Guid.NewGuid().ToString("N"), ["token"] = new string('a', 64) };

    private static async Task<bool> ProbeFileAsync(int status, Func<string, string> content)
    {
        using TcpListener listener = new(IPAddress.Loopback, 0); listener.Start();
        string origin = "http://127.0.0.1:" + ((IPEndPoint)listener.LocalEndpoint).Port;
        JsonObject proof = Proof(origin + "/app");
        string body = content(WebsiteOwnership.ExpectedValue(proof));
        Task server = Task.Run(async () =>
        {
            using TcpClient socket = await listener.AcceptTcpClientAsync();
            await using NetworkStream stream = socket.GetStream();
            using StreamReader reader = new(stream, leaveOpen: true);
            string? line = await reader.ReadLineAsync();
            StringAssert.Contains(line!, WebsiteOwnership.FilePath(proof));
            while (!string.IsNullOrEmpty(await reader.ReadLineAsync())) { }
            string response = $"HTTP/1.1 {status} Fixture\r\nContent-Type: text/plain\r\nLocation: http://127.0.0.1:1/not-allowed\r\nContent-Length: {Encoding.UTF8.GetByteCount(body)}\r\nConnection: close\r\n\r\n{body}";
            try { await stream.WriteAsync(Encoding.UTF8.GetBytes(response)); } catch (IOException) { }
        });
        OwnershipProbeResult result = await new OwnershipProbe([origin]).CheckAsync(proof, default);
        await server.WaitAsync(TimeSpan.FromSeconds(15));
        return result.Verified;
    }
}
