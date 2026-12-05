using System.Globalization;
using System.Text.Json.Nodes;

namespace Htqlhdk.Core;

public sealed class WebsiteOwnershipProcessor(CoreDatabase database, IWebsiteOwnershipProbe probe)
{
    public async Task<bool> ProcessOneAsync(CancellationToken ct)
    {
        JsonObject asset;
        JsonObject proof;
        string lease = Guid.NewGuid().ToString("N");
        await using (DbSession claim = await database.OpenAsync(ct))
        {
            List<JsonObject> rows = await claim.QueryAsync("SELECT id,owner_id,base_url,ownership FROM asset WHERE (ownership->>'expiresAt')::timestamptz>now() AND (ownership->>'status'='Pending' OR (ownership->>'status'='Checking' AND (ownership->>'startedAt')::timestamptz<now()-interval '2 minutes')) ORDER BY ownership->>'requestedAt',id LIMIT 1 FOR UPDATE SKIP LOCKED", ct);
            if (rows.Count == 0) { return false; }
            asset = rows[0]; proof = asset["ownership"]!.DeepClone().AsObject();
            if (proof.Number("ownerId") != asset.Number("ownerId") || proof.Text("targetUrl") != asset.Text("baseUrl")) { return false; }
            proof["status"] = "Checking"; proof["startedAt"] = DateTime.UtcNow; proof["checkId"] = lease;
            await claim.ExecuteAsync("UPDATE asset SET ownership=@proof::jsonb WHERE id=@id", ct, ("id", asset.Number("id")), ("proof", proof.ToJsonString()));
            await claim.CommitAsync(ct);
        }
        OwnershipProbeResult result = await probe.CheckAsync(proof, ct);
        DateTime now = DateTime.UtcNow;
        proof["status"] = result.Verified ? "Verified" : "Failed"; proof["message"] = result.Message; proof["checkedAt"] = now;
        if (result.Verified) { proof["verifiedAt"] = now; proof["validUntil"] = now.AddDays(30); }
        await using DbSession finish = await database.OpenAsync(ct);
        int changed = await finish.ExecuteAsync("UPDATE asset SET ownership=@proof::jsonb,updated_at=now() WHERE id=@id AND owner_id=@owner AND base_url=@url AND ownership->>'checkId'=@lease AND ownership->>'status'='Checking' AND (ownership->>'expiresAt')::timestamptz>now()", ct,
            ("id", asset.Number("id")), ("owner", asset.Number("ownerId")), ("url", asset.Text("baseUrl")), ("lease", lease), ("proof", proof.ToJsonString()));
        if (changed == 1) { await Access.AuditAsync(finish, null, result.Verified ? "worker.ownership-verified" : "worker.ownership-failed", "assets", asset.Number("id").ToString(CultureInfo.InvariantCulture), Guid.NewGuid(), ct, reason: result.Message); }
        await finish.CommitAsync(ct);
        return true;
    }
}
