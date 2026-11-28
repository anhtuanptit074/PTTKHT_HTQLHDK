using Npgsql;
using Amazon.Runtime;
using Amazon.S3;

namespace Htqlhdk.Core;

public static class CoreConfiguration
{
    public static string Root()
    {
        string? configured = Environment.GetEnvironmentVariable("HTQLHDK_APP_ROOT");
        if (!string.IsNullOrEmpty(configured)) { return Path.GetFullPath(configured); }
        DirectoryInfo? directory = new(Environment.CurrentDirectory);
        while (directory is not null)
        {
            if (File.Exists(Path.Combine(directory.FullName, "HTQLHDK.slnx"))) { return directory.FullName; }
            directory = directory.Parent;
        }
        return Environment.CurrentDirectory;
    }
    public static void LoadLocalEnvironment(bool development)
    {
        if (!development) { return; }
        string file = Path.Combine(Root(), ".env.local");
        if (!File.Exists(file)) { return; }
        foreach (string line in File.ReadLines(file))
        {
            int separator = line.IndexOf('=');
            if (separator < 1 || !line.StartsWith("HTQLHDK_", StringComparison.Ordinal)) { continue; }
            string name = line[..separator];
            if (Environment.GetEnvironmentVariable(name) is null) { Environment.SetEnvironmentVariable(name, line[(separator + 1)..]); }
        }
    }
    public static string ConnectionString()
    {
        string? direct = Environment.GetEnvironmentVariable("HTQLHDK_DATABASE_URL");
        NpgsqlConnectionStringBuilder settings = !string.IsNullOrEmpty(direct) ? ParseConnectionString(direct) : new()
        {
            Host = Environment.GetEnvironmentVariable("HTQLHDK_DB_HOST") ?? "127.0.0.1",
            Port = int.Parse(Environment.GetEnvironmentVariable("HTQLHDK_DB_PORT") ?? "54329", System.Globalization.CultureInfo.InvariantCulture),
            Database = Environment.GetEnvironmentVariable("HTQLHDK_DB_NAME") ?? throw new InvalidOperationException("Database configuration is required."),
            Username = Environment.GetEnvironmentVariable("HTQLHDK_DB_APP_USER") ?? throw new InvalidOperationException("Database account configuration is required."),
            Password = Environment.GetEnvironmentVariable("HTQLHDK_DB_APP_PASSWORD") ?? throw new InvalidOperationException("Database credential configuration is required."),
            Timezone = "UTC", ApplicationName = "HTQLHDK Core13", IncludeErrorDetail = false,
            SslMode = Environment.GetEnvironmentVariable("HTQLHDK_ENVIRONMENT") == "Production" ? SslMode.Require : SslMode.Prefer
        };
        if (Environment.GetEnvironmentVariable("HTQLHDK_ENVIRONMENT") == "Local")
        {
            Fields.Require(settings.Database?.EndsWith("_local", StringComparison.Ordinal) == true && settings.Host is "127.0.0.1" or "localhost" or "::1", "Môi trường Local chỉ sử dụng database cục bộ có tên kết thúc bằng _local.");
        }
        return settings.ConnectionString;
    }
    public static NpgsqlConnectionStringBuilder ParseConnectionString(string value)
    {
        if (!value.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) && !value.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase)) { return new(value); }
        Uri uri = new(value);
        string[] credentials = uri.UserInfo.Split(':', 2);
        Fields.Require(credentials.Length == 2, "Database URL requires username and password.");
        NpgsqlConnectionStringBuilder settings = new() {
            Host = uri.Host, Port = uri.IsDefaultPort || uri.Port < 1 ? 5432 : uri.Port,
            Username = Uri.UnescapeDataString(credentials[0]), Password = Uri.UnescapeDataString(credentials[1]),
            Database = Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/')), SslMode = SslMode.Require,
            Timezone = "UTC", IncludeErrorDetail = false };
        foreach (string item in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            string[] pair = item.Split('=', 2);
            if (pair.Length == 2 && pair[0] == "sslmode") { settings.SslMode = Enum.Parse<SslMode>(pair[1].Replace("-", "", StringComparison.Ordinal), true); }
        }
        return settings;
    }
    public static Protection Storage(bool development)
    {
        string provider = Environment.GetEnvironmentVariable("HTQLHDK_STORAGE_PROVIDER") ?? "Local";
        if (provider.Equals("S3", StringComparison.OrdinalIgnoreCase))
        {
            string Required(string name) => Environment.GetEnvironmentVariable(name) is { Length: > 0 } result ? result : throw new InvalidOperationException("Missing configuration: " + name);
            byte[] key = Convert.FromBase64String(Required("HTQLHDK_ENCRYPTION_KEY_BASE64"));
            Fields.Require(key.Length == 32, "Khóa mã hóa phải có 32 byte.");
            Uri endpoint = new(Required("HTQLHDK_S3_ENDPOINT"));
            Fields.Require(endpoint.Scheme == "https" || development && endpoint.IsLoopback, "S3 endpoint requires HTTPS.");
            bool disablePayloadSigning = Environment.GetEnvironmentVariable("HTQLHDK_S3_DISABLE_PAYLOAD_SIGNING") is { Length: > 0 } flag
                ? bool.Parse(flag) : endpoint.Host.EndsWith(".r2.cloudflarestorage.com", StringComparison.OrdinalIgnoreCase);
            Fields.Require(!disablePayloadSigning || endpoint.Scheme == "https", "Unsigned S3 payloads require HTTPS.");
            AmazonS3Config config = new() {
                ServiceURL = endpoint.AbsoluteUri, ForcePathStyle = true,
                AuthenticationRegion = Required("HTQLHDK_S3_REGION"),
                RequestChecksumCalculation = RequestChecksumCalculation.WHEN_REQUIRED,
                ResponseChecksumValidation = ResponseChecksumValidation.WHEN_REQUIRED };
            AmazonS3Client client = new(new BasicAWSCredentials(Required("HTQLHDK_S3_ACCESS_KEY_ID"), Required("HTQLHDK_S3_SECRET_ACCESS_KEY")), config);
            return new(key, new S3ObjectStorage(client, Required("HTQLHDK_S3_BUCKET"), Environment.GetEnvironmentVariable("HTQLHDK_S3_PREFIX") ?? "htqlhdk", disablePayloadSigning));
        }
        if (!provider.Equals("Local", StringComparison.OrdinalIgnoreCase)) { throw new InvalidOperationException("Unsupported storage provider."); }
        string keyFile = Environment.GetEnvironmentVariable("HTQLHDK_ENCRYPTION_KEY_FILE") ?? Path.Combine(Root(), "local-data", "keys", "core13.key");
        string storageRoot = Environment.GetEnvironmentVariable("HTQLHDK_ARTIFACT_ROOT") ?? Path.Combine(Root(), "local-data", "core13", "artifacts");
        if (!File.Exists(keyFile))
        {
            if (!development) { throw new InvalidOperationException("A provisioned encryption key is required."); }
            Directory.CreateDirectory(Path.GetDirectoryName(keyFile)!);
            using FileStream file = new(keyFile, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            file.Write(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32));
        }
        return new(keyFile, storageRoot);
    }
}
