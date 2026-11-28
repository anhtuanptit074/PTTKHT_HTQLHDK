using System.Globalization;
using System.Text.Json.Nodes;

namespace Htqlhdk.Core;

public sealed record OwnerRegistration(string Username, string DisplayName, string Password)
{
    public override string ToString() => nameof(OwnerRegistration);
    public static OwnerRegistration Parse(JsonObject input)
    {
        Fields.Require(input.All(field => field.Key is "username" or "displayName" or "password"), "Đăng ký công khai chỉ tạo tài khoản chủ tài sản; không được tự chọn vai trò hoặc quyền.");
        string username = input.Text("username").Trim().ToLowerInvariant();
        string name = input.Text("displayName").Trim();
        string password = input["password"]?.GetValue<string>() ?? "";
        Fields.Require(username.Length is >= 3 and <= 64 && username.All(c => char.IsAsciiLetterOrDigit(c) || c is '.' or '_' or '-') && char.IsAsciiLetterOrDigit(username[0]), "Tên đăng nhập cần 3–64 ký tự, bắt đầu bằng chữ/số và chỉ gồm chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.");
        Fields.Require(name.Length is >= 2 and <= 120 && !name.Any(char.IsControl), "Họ tên cần từ 2 đến 120 ký tự hợp lệ.");
        Fields.Require(password.Length is >= 12 and <= 256, "Mật khẩu cần từ 12 đến 256 ký tự.");
        return new(username, name, password);
    }

    public async Task<JsonObject> SaveAsync(DbSession db, Guid correlation, CancellationToken ct)
    {
        List<JsonObject> users = await db.QueryAsync("INSERT INTO app_user(username,display_name,account_kind,password_hash) VALUES(@username,@name,'Human',@hash) ON CONFLICT(username) DO NOTHING RETURNING id,username,display_name", ct,
            ("username", Username), ("name", DisplayName), ("hash", Credentials.Hash(Password)));
        Fields.Require(users.Count > 0, "Tên đăng nhập đã được sử dụng. Hãy chọn tên khác.", 409, "USERNAME_TAKEN");
        JsonObject user = users[0];
        // Ownership is established only when this user declares an asset. Public
        // registration never inserts grants or creates a Service account.
        await Access.AuditAsync(db, null, "auth.register-owner", "users", user.Number("id").ToString(CultureInfo.InvariantCulture), correlation, ct,
            after: new JsonObject { ["id"] = user.Number("id"), ["accountKind"] = "Human" });
        return user;
    }
}
