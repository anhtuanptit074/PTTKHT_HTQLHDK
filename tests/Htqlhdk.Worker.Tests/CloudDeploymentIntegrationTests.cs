using System.Text;
using Amazon.Runtime;
using Amazon.S3;
using Amazon.S3.Model;
using Htqlhdk.Core;
using Npgsql;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.Extensions.DependencyInjection;

namespace Htqlhdk.Worker.Tests;

[TestClass]
[DoNotParallelize]
public sealed class CloudDeploymentIntegrationTests
{
    [TestMethod]
    [TestCategory("CloudIntegration")]
    public async Task FreshDatabaseMigrationBootstrapAndS3RoundTrip()
    {
        if (Environment.GetEnvironmentVariable("HTQLHDK_CLOUD_TEST_ENABLED") != "true") { Assert.Inconclusive("Run the isolated cloud integration harness."); }
        var settings = CoreConfiguration.ParseConnectionString(Environment.GetEnvironmentVariable("HTQLHDK_MIGRATION_DATABASE_URL")!);
        Assert.IsTrue(settings.Database!.EndsWith("_test", StringComparison.Ordinal));
        Assert.IsTrue(settings.Host is "127.0.0.1" or "localhost");
        await DeploymentCommands.TryRunAsync(["--migrate"]);
        await DeploymentCommands.TryRunAsync(["--migrate"]);
        await DeploymentCommands.TryRunAsync(["--bootstrap-admin"]);
        await DeploymentCommands.TryRunAsync(["--bootstrap-admin"]);
        await using NpgsqlConnection connection = new(CoreConfiguration.ConnectionString());
        await connection.OpenAsync();
        await using NpgsqlCommand command = new("SELECT count(*) FROM htqlhdk.user_role WHERE role_code='ADMIN' AND revoked_at IS NULL", connection);
        Assert.AreEqual(1L, (long)(await command.ExecuteScalarAsync())!);
        await using NpgsqlCommand privileged = new("CREATE TABLE htqlhdk.must_not_create(id int)", connection);
        PostgresException denied = await Assert.ThrowsAsync<PostgresException>(() => privileged.ExecuteNonQueryAsync());
        Assert.AreEqual("42501", denied.SqlState);
        using (AmazonS3Client client = new(new BasicAWSCredentials(Environment.GetEnvironmentVariable("HTQLHDK_S3_ACCESS_KEY_ID"), Environment.GetEnvironmentVariable("HTQLHDK_S3_SECRET_ACCESS_KEY")),
            new AmazonS3Config { ServiceURL = Environment.GetEnvironmentVariable("HTQLHDK_S3_ENDPOINT"), ForcePathStyle = true, AuthenticationRegion = "us-east-1" }))
        { await client.PutBucketAsync(new PutBucketRequest { BucketName = Environment.GetEnvironmentVariable("HTQLHDK_S3_BUCKET") }); }
        using Protection worker = CoreConfiguration.Storage(development: true);
        using Protection api = CoreConfiguration.Storage(development: true);
        byte[] content = Encoding.UTF8.GetBytes("cloud report " + Guid.NewGuid());
        string name = await worker.StoreAsync(content, CancellationToken.None);
        try
        {
            CollectionAssert.AreEqual(content, await api.ReadAsync(name, CancellationToken.None));
            Assert.IsFalse((await api.ObjectStorage.GetAsync(name, CancellationToken.None)).SequenceEqual(content));
            ServiceCollection first = new();
            first.AddDataProtection().SetApplicationName("HTQLHDK.Core13");
            first.Configure<KeyManagementOptions>(options => options.XmlRepository = new SessionKeyRepository(worker.ObjectStorage, worker));
            using ServiceProvider instance = first.BuildServiceProvider();
            string cookie = instance.GetRequiredService<IDataProtectionProvider>().CreateProtector("cloud-test").Protect("session-value");
            ServiceCollection second = new();
            second.AddDataProtection().SetApplicationName("HTQLHDK.Core13");
            second.Configure<KeyManagementOptions>(options => options.XmlRepository = new SessionKeyRepository(api.ObjectStorage, api));
            using ServiceProvider restarted = second.BuildServiceProvider();
            Assert.AreEqual("session-value", restarted.GetRequiredService<IDataProtectionProvider>().CreateProtector("cloud-test").Unprotect(cookie));
        }
        finally { await api.RemoveAsync(name, CancellationToken.None); }
        await Assert.ThrowsAsync<IOException>(() => api.ReadAsync(name, CancellationToken.None));
    }
}
