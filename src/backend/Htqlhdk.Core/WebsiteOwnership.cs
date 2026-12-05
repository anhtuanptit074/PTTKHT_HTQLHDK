using System.Security.Cryptography;
using System.Text.Json.Nodes;

namespace Htqlhdk.Core;

public static class WebsiteOwnership
{
    public static string Origin(string url) => ScopeRules.SafeUrl(url).GetLeftPart(UriPartial.Authority).TrimEnd('/').ToLowerInvariant();

    public static bool IsCurrent(JsonObject asset, DateTime now)
    {
        if (asset["ownership"] is not JsonObject proof) { return false; }
        return proof.Optional("status") == "Verified" && proof.NullableNumber("ownerId") == asset.Number("ownerId") &&
            proof.Optional("targetUrl") == asset.Text("baseUrl") && proof.NullableDate("validUntil") is DateTime until && until > now;
    }

    public static void RequireCurrent(JsonObject asset, DateTime now) => Fields.Require(IsCurrent(asset, now),
        "Website chưa được xác minh quyền kiểm soát hoặc xác minh đã hết hiệu lực. Chủ tài sản cần xác minh bằng file hoặc DNS TXT trước khi quét.", 409, "OWNERSHIP_REQUIRED");

    public static void RequireSameOrigin(IEnumerable<ScopeRule> rules, string target)
    {
        Uri url = ScopeRules.SafeUrl(target);
        foreach (ScopeRule rule in rules.Where(r => r.Effect == "Include"))
        {
            bool permitted = rule.TargetType == "Domain" ?
                rule.TargetValue.TrimEnd('.').Equals(url.IdnHost, StringComparison.OrdinalIgnoreCase) :
                rule.TargetType == "URL" && Origin(rule.TargetValue) == Origin(target);
            Fields.Require(permitted, "Luật cho phép chỉ được bao gồm đúng website đã khai báo. Hãy khai báo và xác minh tài sản riêng cho hostname hoặc cổng khác.", 422, "OWNERSHIP_SCOPE");
        }
    }

    public static string FilePath(JsonObject proof) => "/.well-known/htqlhdk-verification/" + proof.Text("challengeId") + ".txt";
    public static string ExpectedValue(JsonObject proof) => "htqlhdk-verification=" + proof.Text("token");
}

public sealed partial class CoreService
{
    private static async Task<JsonObject> OwnershipAssetAsync(DbSession db, Actor actor, long id, bool update, CancellationToken ct)
    {
        return await db.OneAsync($"SELECT a.id,a.owner_id,a.base_url,a.ownership,a.xmin::text::bigint AS version FROM asset a WHERE a.id=@id AND {AllowedAsset}" + (update ? " FOR UPDATE OF a" : ""), ct, ("id", id), ("actor", actor.Id));
    }

    private static JsonObject OwnershipView(JsonObject asset, Actor actor)
    {
        JsonObject proof = (asset["ownership"] as JsonObject) ?? [];
        string status = proof.Optional("status") ?? "Unverified";
        if (status == "Verified" && !WebsiteOwnership.IsCurrent(asset, DateTime.UtcNow)) { status = "Expired"; }
        if ((status is "Challenge" or "Pending" or "Checking" or "Failed") && proof.NullableDate("expiresAt") is DateTime expiry && expiry <= DateTime.UtcNow) { status = "Expired"; }
        JsonObject result = new()
        {
            ["status"] = status, ["method"] = proof.Optional("method"), ["version"] = asset.Number("version"),
            ["verifiedAt"] = proof["verifiedAt"]?.DeepClone(), ["validUntil"] = proof["validUntil"]?.DeepClone(),
            ["expiresAt"] = proof["expiresAt"]?.DeepClone(), ["message"] = proof.Optional("message"),
            ["canManage"] = actor.Id == asset.Number("ownerId"), ["targetOrigin"] = WebsiteOwnership.Origin(asset.Text("baseUrl"))
        };
        if (actor.Id == asset.Number("ownerId") && proof.Optional("challengeId") is not null)
        {
            result["fileUrl"] = WebsiteOwnership.Origin(asset.Text("baseUrl")) + WebsiteOwnership.FilePath(proof);
            result["fileName"] = proof.Text("challengeId") + ".txt";
            result["dnsName"] = "_htqlhdk-verification." + ScopeRules.SafeUrl(asset.Text("baseUrl")).IdnHost;
            result["value"] = WebsiteOwnership.ExpectedValue(proof);
        }
        return result;
    }

    private static async Task<JsonNode> OwnershipActionAsync(DbSession db, Actor actor, long id, string action, JsonObject input, string? etag, CancellationToken ct)
    {
        JsonObject asset = await OwnershipAssetAsync(db, actor, id, action != "view", ct);
        if (action == "view") { return OwnershipView(asset, actor); }
        Access.Demand(actor.Id == asset.Number("ownerId"));
        Version(asset, etag);
        DateTime now = DateTime.UtcNow;
        JsonObject old = (asset["ownership"] as JsonObject) ?? [];
        JsonObject proof;
        if (action == "challenge")
        {
            Fields.Require(input.All(pair => pair.Key == "method"), "Chỉ gửi phương thức xác minh.");
            string method = input.Text("method");
            Fields.Require(method is "File" or "DnsTxt", "Chọn xác minh bằng file hoặc DNS TXT.");
            Fields.Require(old.NullableDate("issuedAt") is not DateTime issued || now - issued >= TimeSpan.FromSeconds(30), "Vui lòng đợi 30 giây trước khi tạo mã mới.", 429, "OWNERSHIP_RATE_LIMIT");
            if (method == "DnsTxt") { Fields.Require(OwnershipNetwork.IsDnsName(ScopeRules.SafeUrl(asset.Text("baseUrl")).IdnHost), "DNS TXT cần một tên miền công khai; website nội bộ hoặc địa chỉ IP dùng phương thức file."); }
            proof = new JsonObject
            {
                ["status"] = "Challenge", ["method"] = method, ["challengeId"] = Guid.NewGuid().ToString("N"),
                ["token"] = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32)), ["ownerId"] = actor.Id,
                ["targetUrl"] = asset.Text("baseUrl"), ["issuedAt"] = now, ["expiresAt"] = now.AddMinutes(30)
            };
        }
        else
        {
            Fields.Require(action == "check", "Thao tác xác minh không tồn tại.", 404);
            Fields.Require(input.Count == 0, "Không gửi kết quả xác minh từ trình duyệt.");
            Fields.Require(old.Optional("challengeId") is not null && old.NullableDate("expiresAt") > now &&
                old.NullableNumber("ownerId") == actor.Id && old.Optional("targetUrl") == asset.Text("baseUrl"), "Mã xác minh đã hết hạn hoặc không còn khớp với website. Hãy tạo mã mới.", 409, "OWNERSHIP_CHALLENGE");
            Fields.Require(old.Optional("status") is "Challenge" or "Failed", "Yêu cầu đang được xử lý hoặc website đã được xác minh.", 409);
            Fields.Require(old.NullableDate("requestedAt") is not DateTime requested || now - requested >= TimeSpan.FromSeconds(30), "Vui lòng đợi 30 giây trước khi kiểm tra lại.", 429, "OWNERSHIP_RATE_LIMIT");
            await db.ExecuteAsync("SELECT pg_advisory_xact_lock(hashtextextended('htqlhdk:ownership-rate:'||@owner::text,0))", ct, ("owner", actor.Id));
            JsonObject rate = await db.OneAsync("SELECT count(*) AS total FROM (SELECT 1 FROM audit_log WHERE actor_id=@owner AND action='assets.check' AND outcome='Success' AND occurred_at>now()-interval '1 minute' LIMIT 5) recent", ct, ("owner", actor.Id));
            Fields.Require(rate.Number("total") < 5, "Tối đa 5 yêu cầu xác minh mỗi phút.", 429, "OWNERSHIP_RATE_LIMIT");
            proof = old.DeepClone().AsObject(); proof["status"] = "Pending"; proof["requestedAt"] = now;
            proof["message"] = "Đang chờ worker kiểm tra bằng chứng xác minh.";
        }
        JsonObject updated = await db.OneAsync("UPDATE asset SET ownership=@proof::jsonb,updated_at=now() WHERE id=@id RETURNING id,owner_id,base_url,ownership,xmin::text::bigint AS version", ct,
            ("id", id), ("proof", proof.ToJsonString()));
        if (action == "challenge")
        {
            await db.ExecuteAsync("UPDATE scan_plan SET status='Paused' WHERE scope_id IN(SELECT id FROM asset_scope_revision WHERE asset_id=@id) AND status='Active'", ct, ("id", id));
        }
        return OwnershipView(updated, actor);
    }
}
