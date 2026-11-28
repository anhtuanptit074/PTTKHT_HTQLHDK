using System.Text.Json.Nodes;

namespace Htqlhdk.Core;

public sealed partial class CoreService
{
    private const string WorkflowColumns = "w.id,w.asset_id,w.report_kind,w.run_id,w.ticket_id,w.revision_no,w.status,w.content,w.author_id,w.submitted_at,w.reviewed_by,w.reviewed_at,w.review_reason,w.ticket_version,w.created_at,w.xmin::text::bigint AS version";

    private static async Task<JsonNode> SubmitPlanAsync(DbSession db, Actor actor, long id, JsonObject input, string? etag, CancellationToken ct)
    {
        JsonObject plan = await db.OneAsync("SELECT " + PlanColumns + " FROM scan_plan p WHERE id=@id FOR UPDATE", ct, ("id", id));
        JsonObject reference = await db.OneAsync("SELECT asset_id FROM asset_scope_revision WHERE id=@id", ct, ("id", plan.Number("scopeId")));
        JsonObject asset = await RequireAssetAsync(db, actor, reference.Number("assetId"), ct);
        Version(plan, etag); Access.Demand(Access.IsOperator(actor, asset) && plan.Number("createdBy") == actor.Id && plan.Number("operatorId") == actor.Id);
        Fields.Require(plan.Text("status") is "Draft" or "Changes Requested", "Chỉ gửi duyệt kế hoạch nháp hoặc được trả lại.", 409);
        _ = input.Text("reason");
        DateTime when = Recurrence.Next(plan.Text("recurrenceRule"), plan.Text("timezone"), plan.Date("effectiveFrom"), DateTime.UtcNow, plan.NullableDate("effectiveUntil")) ?? throw new BusinessException(422, "SCHEDULE", "Không còn kỳ quét hợp lệ.");
        await ValidatePlanAsync(db, plan, when, ct);
        return await db.OneAsync("UPDATE scan_plan p SET status='Pending Approval',submitted_at=now(),approved_by=NULL,approved_at=NULL,review_reason=NULL WHERE id=@id RETURNING " + PlanColumns, ct, ("id", id));
    }

    private static async Task<JsonNode> DecidePlanAsync(DbSession db, Actor actor, long id, JsonObject input, string? etag, CancellationToken ct)
    {
        JsonObject plan = await db.OneAsync("SELECT " + PlanColumns + " FROM scan_plan p WHERE id=@id FOR UPDATE", ct, ("id", id));
        JsonObject reference = await db.OneAsync("SELECT asset_id FROM asset_scope_revision WHERE id=@id", ct, ("id", plan.Number("scopeId")));
        await RequireAssetAsync(db, actor, reference.Number("assetId"), ct, true);
        Version(plan, etag); Fields.Require(plan.Text("status") == "Pending Approval", "Kế hoạch chưa gửi duyệt.", 409);
        Fields.Require(plan.Number("createdBy") != actor.Id && plan.Number("operatorId") != actor.Id, "Người lập hoặc thực hiện không tự duyệt kế hoạch.");
        string decision = input.Text("decision"); string reason = Protection.Mask(input.Text("reason"));
        Fields.Require(decision is "Approved" or "Changes Requested", "Quyết định không hợp lệ.");
        if (decision == "Approved")
        {
            DateTime when = Recurrence.Next(plan.Text("recurrenceRule"), plan.Text("timezone"), plan.Date("effectiveFrom"), DateTime.UtcNow, plan.NullableDate("effectiveUntil")) ?? throw new BusinessException(422, "SCHEDULE", "Không còn kỳ quét hợp lệ.");
            await ValidatePlanAsync(db, plan, when, ct);
        }
        return await db.OneAsync("UPDATE scan_plan p SET status=@status,approved_by=CASE WHEN @status='Active' THEN @actor END,approved_at=CASE WHEN @status='Active' THEN now() END,review_reason=@reason WHERE id=@id RETURNING " + PlanColumns, ct,
            ("id", id), ("status", decision == "Approved" ? "Active" : "Changes Requested"), ("actor", actor.Id), ("reason", reason));
    }

    private static async Task<JsonNode> WorkflowReportsAsync(DbSession db, Actor actor, long after, int limit, CancellationToken ct) =>
        Page(await db.QueryAsync("SELECT " + WorkflowColumns + ",a.name AS asset_name FROM workflow_report w JOIN asset a ON a.id=w.asset_id WHERE " + AllowedAsset + " AND w.id>@after ORDER BY w.id LIMIT @limit", ct, ("actor", actor.Id), ("after", after), ("limit", limit)));

    private static async Task<JsonObject> WorkflowReportAsync(DbSession db, Actor actor, long id, CancellationToken ct)
    {
        JsonObject row = await db.OneAsync("SELECT " + WorkflowColumns + " FROM workflow_report w WHERE id=@id FOR UPDATE", ct, ("id", id));
        await RequireAssetAsync(db, actor, row.Number("assetId"), ct);
        if (row.Text("reportKind") == "Analysis")
        {
            row["sourceRun"] = await RunDetailAsync(db, actor, row.Number("runId"), ct);
        }
        else { row["sourceTicket"] = await TicketDetailAsync(db, actor, row.Number("ticketId"), ct); }
        row["revisions"] = Page(await db.QueryAsync("SELECT id,revision_no,status,author_id,reviewed_by,reviewed_at,review_reason FROM workflow_report WHERE report_kind=@kind AND run_id IS NOT DISTINCT FROM @run::bigint AND ticket_id IS NOT DISTINCT FROM @ticket::bigint ORDER BY revision_no", ct,
            ("kind", row.Text("reportKind")), ("run", row.NullableNumber("runId")), ("ticket", row.NullableNumber("ticketId"))));
        return row;
    }

    private static async Task DemandReportAuthorAsync(DbSession db, Actor actor, JsonObject row, CancellationToken ct)
    {
        JsonObject asset = await RequireAssetAsync(db, actor, row.Number("assetId"), ct);
        if (row.Text("reportKind") == "Analysis")
        {
            Access.Demand(Access.IsOperator(actor, asset));
            JsonObject run = (await RunDetailAsync(db, actor, row.Number("runId"), ct)).AsObject();
            Fields.Require(run.Text("scanStatus") == "Completed" && run.Text("reportStatus") == "Processed", "Cần lượt quét hoàn thành và báo cáo nguồn đã xử lý.");
        }
        else
        {
            JsonObject ticket = (await TicketDetailAsync(db, actor, row.Number("ticketId"), ct)).AsObject();
            Access.Demand(Access.IsRemediator(actor, asset) && ticket.Number("assigneeId") == actor.Id);
            Fields.Require(((JsonObject)ticket["finding"]!).Text("status") is "Assigned" or "In Progress", "Phiếu không còn trong giai đoạn khắc phục.", 409);
        }
    }

    private static JsonObject ReportContent(JsonObject input, string kind)
    {
        string[] keys = kind switch
        {
            "Analysis" => ["summary", "coverage", "technicalAnalysis", "severityProposal", "recommendations"],
            "RemediationPlan" => ["rootCause", "proposedAction", "implementationSteps", "verificationSteps"],
            "RemediationResult" => ["remediationAction", "evidenceSummary", "selfTestResults", "remainingIssues"],
            _ => throw new BusinessException(422, "VALIDATION", "Loại hồ sơ không hợp lệ.")
        };
        JsonObject content = [];
        foreach (string key in keys) { content[key] = Protection.Mask(input.Text(key)); }
        return content;
    }

    private static async Task<JsonNode> SaveWorkflowReportAsync(DbSession db, Actor actor, long? id, JsonObject input, string? etag, CancellationToken ct)
    {
        JsonObject row;
        if (id is not null)
        {
            row = await WorkflowReportAsync(db, actor, id.Value, ct); Version(row, etag);
            await DemandReportAuthorAsync(db, actor, row, ct);
            Access.Demand(row.Number("authorId") == actor.Id);
            Fields.Require(row.Text("status") == "Draft", "Chỉ sửa hồ sơ nháp; hồ sơ đã xét cần tạo phiên bản mới.", 409);
        }
        else
        {
            string kind = input.Text("reportKind");
            Fields.Require(kind is "Analysis" or "RemediationPlan" or "RemediationResult", "Loại hồ sơ không hợp lệ.");
            long assetId;
            long? runId = null, ticketId = null;
            if (kind == "Analysis") { runId = input.Number("runId"); assetId = (await RunDetailAsync(db, actor, runId.Value, ct)).AsObject().Number("assetId"); }
            else { ticketId = input.Number("ticketId"); assetId = ((await TicketDetailAsync(db, actor, ticketId.Value, ct))["finding"]!.AsObject()).Number("assetId"); }
            row = new JsonObject { ["assetId"] = assetId, ["reportKind"] = kind, ["runId"] = runId, ["ticketId"] = ticketId };
            await DemandReportAuthorAsync(db, actor, row, ct);
            if (kind == "RemediationResult") { await RequireApprovedReportAsync(db, "RemediationPlan", null, ticketId, ct); }
            // Serialize revision allocation per asset and keep every reviewed snapshot.
            await db.ExecuteAsync("SELECT pg_advisory_xact_lock(@asset)", ct, ("asset", assetId));
            List<JsonObject> previous = await db.QueryAsync("SELECT id,status,revision_no FROM workflow_report WHERE report_kind=@kind AND run_id IS NOT DISTINCT FROM @run::bigint AND ticket_id IS NOT DISTINCT FROM @ticket::bigint ORDER BY revision_no DESC LIMIT 1", ct,
                ("kind", kind), ("run", runId), ("ticket", ticketId));
            Fields.Require(previous.Count == 0 || previous[0].Text("status") is "Changes Requested" or "Approved", "Đã có hồ sơ nháp hoặc đang chờ duyệt.", 409);
            return await db.OneAsync("INSERT INTO workflow_report(asset_id,report_kind,run_id,ticket_id,revision_no,author_id,content) VALUES(@asset,@kind,@run,@ticket,@revision,@author,@content::jsonb) RETURNING id,asset_id,report_kind,status,revision_no,xmin::text::bigint AS version", ct,
                ("asset", assetId), ("kind", kind), ("run", runId), ("ticket", ticketId), ("revision", previous.Count == 0 ? 1 : previous[0].Number("revisionNo") + 1), ("author", actor.Id), ("content", ReportContent(input, kind).ToJsonString()));
        }
        return await db.OneAsync("UPDATE workflow_report w SET content=@content::jsonb WHERE id=@id RETURNING " + WorkflowColumns, ct,
            ("id", id), ("content", ReportContent(input, row.Text("reportKind")).ToJsonString()));
    }

    private static async Task<JsonNode> ReviewWorkflowReportAsync(DbSession db, Actor actor, long id, string action, JsonObject input, string? etag, CancellationToken ct)
    {
        JsonObject row = await WorkflowReportAsync(db, actor, id, ct); Version(row, etag);
        JsonObject asset = await RequireAssetAsync(db, actor, row.Number("assetId"), ct);
        if (action == "submit")
        {
            await DemandReportAuthorAsync(db, actor, row, ct); Access.Demand(row.Number("authorId") == actor.Id);
            Fields.Require(row.Text("status") == "Draft", "Hồ sơ không ở trạng thái nháp.", 409);
            long? ticketVersion = null;
            if (row.Text("reportKind") == "RemediationResult")
            {
                await RequireApprovedReportAsync(db, "RemediationPlan", null, row.Number("ticketId"), ct);
                ticketVersion = (await TicketDetailAsync(db, actor, row.Number("ticketId"), ct)).AsObject().Number("version");
            }
            _ = input.Text("reason");
            return await db.OneAsync("UPDATE workflow_report w SET status='Pending Approval',submitted_at=now(),ticket_version=@ticketVersion WHERE id=@id RETURNING " + WorkflowColumns, ct, ("id", id), ("ticketVersion", ticketVersion));
        }
        Fields.Require(action == "decision", "Thao tác không tồn tại.", 404);
        Access.Demand(Access.IsSecurity(actor, asset));
        Fields.Require(row.Number("authorId") != actor.Id, "Người lập không tự duyệt hồ sơ.");
        Fields.Require(row.Text("status") == "Pending Approval", "Hồ sơ chưa gửi duyệt.", 409);
        string decision = input.Text("decision"); string reason = Protection.Mask(input.Text("reason"));
        Fields.Require(decision is "Approved" or "Changes Requested", "Quyết định không hợp lệ.");
        if (decision == "Approved")
        {
            if (row.Text("reportKind") == "Analysis") { Fields.Require(asset.NullableNumber("operatorId") == row.Number("authorId"), "Operator đã thay đổi; cần hồ sơ của người phụ trách hiện tại."); }
            else
            {
                JsonObject assignedTicket = (await TicketDetailAsync(db, actor, row.Number("ticketId"), ct)).AsObject();
                Fields.Require(asset.NullableNumber("remediatorId") == row.Number("authorId") && assignedTicket.Number("assigneeId") == row.Number("authorId"), "Remediator đã thay đổi; cần hồ sơ mới.");
            }
        }
        if (decision == "Approved" && row.Text("reportKind") == "RemediationResult")
        {
            JsonObject ticket = (await TicketDetailAsync(db, actor, row.Number("ticketId"), ct)).AsObject();
            Fields.Require(ticket.Number("version") == row.Number("ticketVersion"), "Phiếu hoặc bằng chứng đã đổi; yêu cầu lập lại hồ sơ khắc phục.", 409);
            Fields.Require(ticket.Number("assigneeId") == row.Number("authorId") && asset.NullableNumber("remediatorId") == row.Number("authorId"), "Nhân sự khắc phục đã thay đổi; cần hồ sơ của người phụ trách hiện tại.");
            await RequireApprovedReportAsync(db, "RemediationPlan", null, row.Number("ticketId"), ct);
            JsonObject content = row["content"]!.AsObject();
            JsonObject finding = ticket["finding"]!.AsObject();
            Fields.Require(finding.Text("status") is "Assigned" or "In Progress", "Phát hiện không còn trong giai đoạn khắc phục.", 409);
            await db.ExecuteAsync("UPDATE remediation_ticket SET progress_percent=100,remediation_action_masked=@action,evidence_summary_masked=@evidence,remediated_at=now(),updated_by=@author,updated_at=now() WHERE id=@id", ct,
                ("id", row.Number("ticketId")), ("action", content.Text("remediationAction")), ("evidence", content.Text("evidenceSummary")), ("author", row.Number("authorId")));
            if (finding.Text("status") == "Assigned") { await db.ExecuteAsync("UPDATE finding SET status='In Progress' WHERE id=@id", ct, ("id", finding.Number("id"))); }
            await db.ExecuteAsync("UPDATE finding SET status='Pending Verification' WHERE id=@id", ct, ("id", finding.Number("id")));
        }
        return await db.OneAsync("UPDATE workflow_report w SET status=@status,reviewed_by=@reviewer,reviewed_at=now(),review_reason=@reason WHERE id=@id RETURNING " + WorkflowColumns, ct,
            ("id", id), ("status", decision), ("reviewer", actor.Id), ("reason", reason));
    }

    private static async Task RequireApprovedReportAsync(DbSession db, string kind, long? run, long? ticket, CancellationToken ct)
    {
        List<JsonObject> reports = await db.QueryAsync("SELECT status FROM workflow_report WHERE report_kind=@kind AND run_id IS NOT DISTINCT FROM @run::bigint AND ticket_id IS NOT DISTINCT FROM @ticket::bigint ORDER BY revision_no DESC LIMIT 1 FOR SHARE", ct, ("kind", kind), ("run", run), ("ticket", ticket));
        Fields.Require(reports.Count == 1 && reports[0].Text("status") == "Approved", "Hồ sơ " + kind + " phiên bản mới nhất phải được phê duyệt.", 409, "REVIEW_REQUIRED");
    }

    private static async Task RequireFindingAnalysisAsync(DbSession db, long finding, CancellationToken ct)
    {
        List<JsonObject> source = await db.QueryAsync("SELECT r.id,p.workflow_required FROM finding_occurrence o JOIN scan_run r ON r.id=o.scan_run_id JOIN scan_plan p ON p.id=r.plan_id WHERE o.finding_id=@finding ORDER BY r.started_at DESC,r.id DESC LIMIT 1", ct, ("finding", finding));
        if (source.Count > 0 && source[0].Flag("workflowRequired")) { await RequireApprovedReportAsync(db, "Analysis", source[0].Number("id"), null, ct); }
    }
}
