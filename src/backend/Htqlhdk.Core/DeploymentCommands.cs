using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Npgsql;

namespace Htqlhdk.Core;

public static partial class DeploymentCommands
{
    public static async Task<bool> TryRunAsync(string[] args)
    {
        bool migrate = args.Contains("--migrate", StringComparer.Ordinal);
        bool admin = args.Contains("--bootstrap-admin", StringComparer.Ordinal);
        bool storage = args.Contains("--check-storage", StringComparer.Ordinal);
        if (!migrate && !admin && !storage) { return false; }
        if ((migrate ? 1 : 0) + (admin ? 1 : 0) + (storage ? 1 : 0) != 1) { throw new InvalidOperationException("Run deployment commands separately."); }
        try
        {
            if (migrate) { await MigrateAsync(CancellationToken.None); }
            else if (admin) { await BootstrapAdminAsync(CancellationToken.None); }
            else
            {
                using Protection protection = CoreConfiguration.Storage(development: false);
                byte[] probe = RandomNumberGenerator.GetBytes(32);
                string name = await protection.StoreAsync(probe, CancellationToken.None);
                try
                {
                    byte[] returned = await protection.ReadAsync(name, CancellationToken.None);
                    Fields.Require(probe.SequenceEqual(returned), "Storage probe mismatch.");
                }
                finally { await protection.RemoveAsync(name, CancellationToken.None); }
                Console.WriteLine("PASS: encrypted object storage upload/read/delete.");
            }
        }
        catch (Exception exception) when (exception is NpgsqlException or BusinessException or IOException or FormatException or JsonException)
        {
            throw new InvalidOperationException("Deployment command failed. Check database permissions, configuration and migration checksums.");
        }
        return true;
    }

    private static string Required(string name) => Environment.GetEnvironmentVariable(name) is { Length: > 0 } value ? value : throw new InvalidOperationException("Missing configuration: " + name);

    private static async Task MigrateAsync(CancellationToken ct)
    {
        string connectionString = CoreConfiguration.ParseConnectionString(Required("HTQLHDK_MIGRATION_DATABASE_URL")).ConnectionString;
        string appUser = Required("HTQLHDK_DB_APP_USER");
        string appPassword = Required("HTQLHDK_DB_APP_PASSWORD");
        Fields.Require(Identifier().IsMatch(appUser) && appPassword.Length >= 16, "Use a valid runtime role and a password of at least 16 characters.");
        string migrations = Path.Combine(AppContext.BaseDirectory, "migrations");
        if (!Directory.Exists(migrations)) { migrations = Path.Combine(CoreConfiguration.Root(), "ops", "core-migrations"); }
        // Validate the complete set before making any database changes.
        List<(string Version, string Hash, string Sql)> sources = [];
        foreach (string version in new[] { "V001", "V002", "V003", "V004" })
        {
            using JsonDocument manifest = JsonDocument.Parse(await File.ReadAllTextAsync(Path.Combine(migrations, version + "__manifest.json"), ct));
            string filename = Path.GetFileName(manifest.RootElement.GetProperty("file").GetString()!);
            string sql = (await File.ReadAllTextAsync(Path.Combine(migrations, filename), ct)).Replace("\r\n", "\n", StringComparison.Ordinal).Replace("\r", "\n", StringComparison.Ordinal);
            string hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(sql)));
            Fields.Require(hash == manifest.RootElement.GetProperty("sha256").GetString(), "Migration checksum mismatch.");
            sources.Add((version, hash, TransactionBoundary().Replace(sql, "")));
        }
        await using NpgsqlConnection connection = new(connectionString);
        await connection.OpenAsync(ct);
        Fields.Require(appUser != connection.UserName, "Runtime and migrator roles must differ.");
        await using NpgsqlCommand lockCommand = new("SELECT pg_advisory_lock(hashtextextended('htqlhdk:cloud-migration',0))", connection);
        await lockCommand.ExecuteNonQueryAsync(ct);
        await using (NpgsqlCommand setup = new("CREATE SCHEMA IF NOT EXISTS htqlhdk_migration; REVOKE ALL ON SCHEMA htqlhdk_migration FROM PUBLIC; CREATE TABLE IF NOT EXISTS htqlhdk_migration.cloud_migration(version text PRIMARY KEY,sha256 text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now()); REVOKE ALL ON htqlhdk_migration.cloud_migration FROM PUBLIC;", connection))
        { await setup.ExecuteNonQueryAsync(ct); }
        foreach ((string version, string hash, string sql) in sources)
        {
            await using NpgsqlCommand check = new("SELECT sha256 FROM htqlhdk_migration.cloud_migration WHERE version=@version", connection);
            check.Parameters.AddWithValue("version", version);
            object? existing = await check.ExecuteScalarAsync(ct);
            if (existing is string applied)
            {
                Fields.Require(applied == hash, "Applied migration checksum differs.");
                continue;
            }
            // Each migration and its ledger entry commit atomically; reruns skip applied versions.
            await using NpgsqlTransaction transaction = await connection.BeginTransactionAsync(ct);
            await using NpgsqlCommand apply = new(sql, connection, transaction) { CommandTimeout = 120 };
            await apply.ExecuteNonQueryAsync(ct);
            await using NpgsqlCommand record = new("INSERT INTO htqlhdk_migration.cloud_migration(version,sha256) VALUES(@version,@hash)", connection, transaction);
            record.Parameters.AddWithValue("version", version); record.Parameters.AddWithValue("hash", hash);
            await record.ExecuteNonQueryAsync(ct);
            await transaction.CommitAsync(ct);
        }
        await using NpgsqlCommand roleCheck = new("SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=@name)", connection);
        roleCheck.Parameters.AddWithValue("name", appUser);
        bool roleExists = (bool)(await roleCheck.ExecuteScalarAsync(ct))!;
        if (roleExists)
        {
            await using NpgsqlCommand privilegeCheck = new("SELECT rolsuper OR rolcreatedb OR rolcreaterole OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='htqlhdk' AND nspowner=pg_roles.oid) FROM pg_roles WHERE rolname=@name", connection);
            privilegeCheck.Parameters.AddWithValue("name", appUser);
            Fields.Require(!(bool)(await privilegeCheck.ExecuteScalarAsync(ct))!, "Runtime role must not own the schema or have administration privileges.");
        }
        string role = "\"" + appUser + "\"";
        if (!roleExists)
        {
            string passwordLiteral = "'" + appPassword.Replace("'", "''", StringComparison.Ordinal) + "'";
            await using NpgsqlCommand create = new($"CREATE ROLE {role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD {passwordLiteral}", connection);
            await create.ExecuteNonQueryAsync(ct);
        }
        string database = "\"" + connection.Database.Replace("\"", "\"\"", StringComparison.Ordinal) + "\"";
        await using NpgsqlCommand grants = new($"GRANT CONNECT ON DATABASE {database} TO {role}; GRANT USAGE ON SCHEMA htqlhdk TO {role}; GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA htqlhdk TO {role}; GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA htqlhdk TO {role}; ALTER DEFAULT PRIVILEGES IN SCHEMA htqlhdk GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO {role}; ALTER DEFAULT PRIVILEGES IN SCHEMA htqlhdk GRANT USAGE,SELECT ON SEQUENCES TO {role};", connection);
        await grants.ExecuteNonQueryAsync(ct);
        Console.WriteLine("PASS: cloud migrations and runtime grants applied. Existing role passwords were not changed.");
    }

    public static async Task BootstrapAdminAsync(CancellationToken ct)
    {
        await using NpgsqlDataSource source = NpgsqlDataSource.Create(CoreConfiguration.ConnectionString());
        CoreDatabase database = new(source);
        await using DbSession db = await database.OpenAsync(ct);
        await db.ExecuteAsync("SELECT pg_advisory_xact_lock(hashtextextended('htqlhdk:bootstrap-admin',0))", ct);
        if ((await db.QueryAsync("SELECT 1 FROM user_role WHERE role_code='ADMIN' AND revoked_at IS NULL LIMIT 1", ct)).Count > 0)
        {
            Console.WriteLine("ADMIN already exists; no changes made.");
            return;
        }
        string username = Required("HTQLHDK_BOOTSTRAP_ADMIN_USERNAME").Trim().ToLowerInvariant();
        Fields.Require(Username().IsMatch(username), "Invalid admin username.");
        string password = Required("HTQLHDK_BOOTSTRAP_ADMIN_PASSWORD");
        JsonObject created = await db.OneAsync("INSERT INTO app_user(username,display_name,account_kind,password_hash) VALUES(@username,@name,'Human',@hash) RETURNING id", ct,
            ("username", username), ("name", "Quản trị hệ thống"), ("hash", Credentials.Hash(password)));
        long id = created.Number("id");
        await db.ExecuteAsync("INSERT INTO user_role(user_id,role_code,granted_by) VALUES(@id,'ADMIN',@id)", ct, ("id", id));
        await Access.AuditAsync(db, await Actor.LoadAsync(db, id, ct), "user.bootstrap-admin", "users", id.ToString(System.Globalization.CultureInfo.InvariantCulture), Guid.NewGuid(), ct);
        await db.CommitAsync(ct);
        Console.WriteLine("PASS: first ADMIN created. Remove bootstrap credentials from the environment.");
    }

    [GeneratedRegex("^[a-z_][a-z0-9_]{0,62}$", RegexOptions.CultureInvariant)]
    private static partial Regex Identifier();
    [GeneratedRegex("^[a-z0-9][a-z0-9._-]{2,119}$", RegexOptions.CultureInvariant)]
    private static partial Regex Username();
    [GeneratedRegex(@"(?m)^\s*(?:BEGIN|COMMIT);\s*$", RegexOptions.CultureInvariant)]
    private static partial Regex TransactionBoundary();
}
