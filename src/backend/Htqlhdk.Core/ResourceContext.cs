using System.Text.Json.Nodes;

namespace Htqlhdk.Core;

public sealed partial class CoreService
{
    // Describe the actual linked revisions, never the asset's newest scope by default.
    private static async Task AddReadContextAsync(DbSession db, Actor actor, string resource, JsonNode result, CancellationToken ct)
    {
        if (resource == "notifications")
        {
            foreach ((string workKey, string type) in new[] { ("urgentFindings", "findings"), ("overdueTickets", "tickets"), ("failedRuns", "runs"), ("pendingPlans", "plans"), ("pendingReports", "workflow-reports") })
            {
                if (result[workKey] is JsonObject list) { await AddReadContextAsync(db, actor, type, list, ct); }
            }
            return;
        }
        if (resource is not ("profiles" or "plans" or "runs" or "findings" or "tickets" or "workflow-reports")) { return; }
        List<JsonObject> rows = result is JsonObject obj && obj["items"] is JsonArray items
            ? items.OfType<JsonObject>().ToList() : result is JsonObject single ? [single] : [];
        if (rows.Count == 0) { return; }
        (string key, string joins) = resource switch
        {
            "profiles" => ("z.id", "zap_scan_profile z JOIN scan_plan p ON p.zap_profile_id=z.id JOIN asset_scope_revision s ON s.id=p.scope_id JOIN asset a ON a.id=s.asset_id LEFT JOIN scan_run r ON false"),
            "plans" => ("p.id", "scan_plan p JOIN zap_scan_profile z ON z.id=p.zap_profile_id JOIN asset_scope_revision s ON s.id=p.scope_id JOIN asset a ON a.id=s.asset_id LEFT JOIN scan_run r ON false"),
            "runs" => ("r.id", "scan_run r JOIN scan_plan p ON p.id=r.plan_id JOIN zap_scan_profile z ON z.id=p.zap_profile_id JOIN asset_scope_revision s ON s.id=p.scope_id JOIN asset a ON a.id=s.asset_id"),
            "findings" => ("f.id", "finding f JOIN asset a ON a.id=f.asset_id LEFT JOIN finding_occurrence o ON o.finding_id=f.id LEFT JOIN scan_run r ON r.id=o.scan_run_id LEFT JOIN scan_plan p ON p.id=r.plan_id LEFT JOIN zap_scan_profile z ON z.id=p.zap_profile_id LEFT JOIN asset_scope_revision s ON s.id=p.scope_id"),
            "tickets" => ("t.id", "remediation_ticket t JOIN finding f ON f.id=t.finding_id JOIN asset a ON a.id=f.asset_id LEFT JOIN finding_occurrence o ON o.finding_id=f.id LEFT JOIN scan_run r ON r.id=o.scan_run_id LEFT JOIN scan_plan p ON p.id=r.plan_id LEFT JOIN zap_scan_profile z ON z.id=p.zap_profile_id LEFT JOIN asset_scope_revision s ON s.id=p.scope_id"),
            _ => ("w.id", "workflow_report w JOIN asset a ON a.id=w.asset_id LEFT JOIN remediation_ticket t ON t.id=w.ticket_id LEFT JOIN finding f ON f.id=t.finding_id LEFT JOIN finding_occurrence o ON o.finding_id=f.id AND w.run_id IS NULL LEFT JOIN scan_run r ON r.id=coalesce(w.run_id,o.scan_run_id) LEFT JOIN scan_plan p ON p.id=r.plan_id LEFT JOIN zap_scan_profile z ON z.id=p.zap_profile_id LEFT JOIN asset_scope_revision s ON s.id=p.scope_id")
        };
        string findingColumns = resource is "tickets" or "workflow-reports" ? ",f.id AS finding_id,f.code AS finding_code,f.title_masked AS finding_title,t.id AS ticket_id,t.code AS ticket_code" : "";
        List<JsonObject> links = await db.QueryAsync($"""
            SELECT DISTINCT {key} AS resource_id,a.id AS asset_id,a.code AS asset_code,a.name AS asset_name,a.base_url AS asset_url,
                s.id AS scope_id,s.version_no AS scope_version_no,p.id AS plan_id,p.code AS plan_code,p.name AS plan_name,p.version_no AS plan_version_no,
                z.id AS zap_profile_id,z.code AS profile_code,z.name AS profile_name,z.version_no AS profile_version_no,
                r.id AS run_id,r.code AS run_code,r.scheduled_for{findingColumns}
            FROM {joins} WHERE {key}=ANY(@ids) AND {AllowedAsset}
            ORDER BY resource_id,scheduled_for DESC NULLS LAST,plan_id DESC
            """, ct, ("ids", rows.Select(r => r.Number("id")).ToArray()), ("actor", actor.Id));
        ILookup<long, JsonObject> grouped = links.ToLookup(link => link.Number("resourceId"));
        foreach (JsonObject row in rows)
        {
            List<JsonObject> sources = grouped[row.Number("id")].ToList();
            if (resource != "profiles" && sources.FirstOrDefault() is JsonObject first)
            {
                foreach (string field in new[] { "assetId", "assetCode", "assetName", "assetUrl", "findingId", "findingCode", "findingTitle", "ticketId", "ticketCode" })
                {
                    if (first[field] is JsonNode value) { row[field] = value.DeepClone(); }
                }
            }
            row["scanSources"] = new JsonArray(sources.Where(source => source["planId"] is not null).Select(source => { JsonObject copy = (JsonObject)source.DeepClone(); copy.Remove("resourceId"); return (JsonNode)copy; }).ToArray());
            if (row["sourceRun"] is JsonObject run) { await AddReadContextAsync(db, actor, "runs", run, ct); }
            if (row["sourceTicket"] is JsonObject ticket) { await AddReadContextAsync(db, actor, "tickets", ticket, ct); }
            if (row["verificationRuns"] is JsonObject runs) { await AddReadContextAsync(db, actor, "runs", runs, ct); }
        }
    }
}
