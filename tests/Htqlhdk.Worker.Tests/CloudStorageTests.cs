using System.Text;
using System.Xml.Linq;
using Htqlhdk.Core;

namespace Htqlhdk.Worker.Tests;

[TestClass]
public sealed class CloudStorageTests
{
    private sealed class SharedStorage : IObjectStorage
    {
        public Dictionary<string, byte[]> Objects { get; } = [];
        public Task PutAsync(string name, byte[] content, CancellationToken ct) { Objects[name] = content.ToArray(); return Task.CompletedTask; }
        public Task<byte[]> GetAsync(string name, CancellationToken ct) => Task.FromResult(Objects[name].ToArray());
        public Task DeleteAsync(string name, CancellationToken ct) { Objects.Remove(name); return Task.CompletedTask; }
        public Task<IReadOnlyList<string>> ListAsync(string objectPrefix, CancellationToken ct) => Task.FromResult<IReadOnlyList<string>>(Objects.Keys.Where(name => name.StartsWith(objectPrefix, StringComparison.Ordinal)).ToList());
    }
    [TestMethod]
    public async Task SeparateApiAndWorkerCanReadEncryptedArtifactAndDeleteIt()
    {
        byte[] key = System.Security.Cryptography.RandomNumberGenerator.GetBytes(32);
        SharedStorage storage = new();
        using Protection worker = new(key, storage);
        using Protection api = new(key, storage);
        byte[] report = Encoding.UTF8.GetBytes("private scan report");
        string name = await worker.StoreAsync(report, CancellationToken.None);
        Assert.IsFalse(storage.Objects[name].SequenceEqual(report));
        CollectionAssert.AreEqual(report, await api.ReadAsync(name, CancellationToken.None));
        using Protection wrongKey = new(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32), storage);
        await Assert.ThrowsAsync<System.Security.Cryptography.AuthenticationTagMismatchException>(() => wrongKey.ReadAsync(name, CancellationToken.None));
        await api.RemoveAsync(name, CancellationToken.None);
        Assert.IsFalse(storage.Objects.ContainsKey(name));
    }
    [TestMethod]
    public void KeyRingSurvivesApiRestartAndDoesNotStorePlaintextXml()
    {
        byte[] key = System.Security.Cryptography.RandomNumberGenerator.GetBytes(32);
        SharedStorage storage = new();
        using Protection first = new(key, storage);
        SessionKeyRepository repository = new(storage, first);
        XElement element = XElement.Parse("<key id=\"test\"><secret>private-data</secret></key>");
        repository.StoreElement(element, "ignored");
        Assert.IsFalse(Encoding.UTF8.GetString(storage.Objects.Values.Single()).Contains("private-data", StringComparison.Ordinal));
        using Protection restarted = new(key, storage);
        Assert.IsTrue(XNode.DeepEquals(element, new SessionKeyRepository(storage, restarted).GetAllElements().Single()));
    }
    [TestMethod]
    public void RenderDatabaseUrlDecodesCredentialsAndUsesTls()
    {
        var connection = CoreConfiguration.ParseConnectionString("postgresql://app:p%40ss%3Aword@db.example.test:5432/htqlhdk?sslmode=require");
        Assert.AreEqual("p@ss:word", connection.Password);
        Assert.AreEqual("app", connection.Username);
        Assert.AreEqual("db.example.test", connection.Host);
        Assert.AreEqual(Npgsql.SslMode.Require, connection.SslMode);
    }
    [TestMethod]
    public async Task ArtifactNamesCannotEscapeNamespace()
    {
        using Protection protection = new(new byte[32], new SharedStorage());
        await Assert.ThrowsAsync<BusinessException>(() => protection.ReadAsync("../session/key.enc", CancellationToken.None));
    }
}
