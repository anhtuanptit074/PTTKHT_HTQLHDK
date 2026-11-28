using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Htqlhdk.Core;

public sealed partial class CoreService
{
    private static async Task<JsonNode> SuggestScheduleAsync(DbSession db, Actor actor, JsonObject input, CancellationToken ct)
    {
        string kind = input.Text("kind");
        Fields.Require(kind is "plan" or "verification" or "run" or "scope" or "profile", "Loại đề xuất không hợp lệ.");
        DateTime now = DateTime.UtcNow;
        DateTime earliest = now.AddMinutes(kind == "run" ? 0 : 10);
        JsonObject? plan = null;
        JsonObject? ticket = null;
        long scopeId;
        if (kind == "run")
        {
            JsonObject reference = await db.OneAsync("SELECT s.asset_id FROM scan_plan p JOIN asset_scope_revision s ON s.id=p.scope_id WHERE p.id=@id", ct, ("id", input.Number("planId")));
            JsonObject asset = await RequireAssetAsync(db, actor, reference.Number("assetId"), ct);
            plan = await db.OneAsync("SELECT " + PlanColumns + " FROM scan_plan p WHERE p.id=@id", ct, ("id", input.Number("planId")));
            Access.Demand(Access.IsSecurity(actor, asset) || actor.Has("SCAN_OPERATOR", asset.Number("id")) && plan.Number("operatorId") == actor.Id);
            scopeId = plan.Number("scopeId");
        }
        else if (kind == "scope")
        {
            JsonObject asset = await RequireAssetAsync(db, actor, input.Number("assetId"), ct);
            Access.Demand(asset.Number("ownerId") == actor.Id || Access.IsSecurity(actor, asset));
            scopeId = input.NullableNumber("scopeId") ?? 0;
        }
        else { scopeId = input.Number("scopeId"); }
        JsonObject? scope = scopeId > 0 ? await db.OneAsync("SELECT " + ScopeColumns + " FROM asset_scope_revision s WHERE s.id=@id", ct, ("id", scopeId)) : null;
        JsonObject? target = null;
        if (scope is not null)
        {
            target = await RequireAssetAsync(db, actor, scope.Number("assetId"), ct, kind == "verification");
            if (kind == "plan") { Access.Demand(Access.IsOperator(actor, target)); }
            if (kind == "scope") { Fields.Require(scope.Number("assetId") == input.Number("assetId"), "Phạm vi không thuộc tài sản."); }
        }
        if (kind == "verification")
        {
            ticket = (await TicketDetailAsync(db, actor, input.Number("ticketId"), ct)).AsObject();
            JsonObject finding = ticket["finding"]!.AsObject();
            Fields.Require(finding.Number("assetId") == scope!.Number("assetId"), "Phạm vi xác minh phải cùng tài sản.");
            Fields.Require(finding.Text("status") == "Pending Verification" && ticket.NullableDate("remediatedAt") is not null, "Phiếu chưa được gửi xác minh.");
            if (ticket.Date("remediatedAt") > earliest) { earliest = ticket.Date("remediatedAt"); }
        }
        if (kind == "profile") { Access.Demand(actor.Eligible("SCAN_OPERATOR") || actor.Eligible("SECURITY")); }
        List<string> warnings = [];
        if (kind != "scope")
        {
            if (target!.Text("status") != "Active") { warnings.Add("Tài sản chưa ở trạng thái Đang hoạt động."); }
            if (scope!.Text("status") != "Approved") { warnings.Add("Phạm vi chưa được phê duyệt."); }
        }
        DateTime from = kind == "scope" ? input.NullableDate("effectiveFrom") ?? now : scope!.Date("effectiveFrom");
        DateTime? until = kind == "scope" ? input.NullableDate("effectiveUntil") : scope!.NullableDate("effectiveUntil");
        Fields.Require(until is null || until > from, "Ngày kết thúc phải sau ngày bắt đầu hiệu lực.");
        List<ScanWindow> windows;
        if (kind == "scope" && input["windows"] is JsonArray proposed)
        {
            Fields.Require(scope is null || scope.Text("status") == "Draft", "Khung giờ đã xác nhận không được thay đổi trong đề xuất.");
            Fields.Require(proposed.Count is > 0 and <= 28, "Cần từ 1 đến 28 khung giờ.");
            windows = proposed.Select(node =>
            {
                JsonObject item = node!.AsObject();
                long weekdayValue = item.Number("weekdayIso");
                Fields.Require(weekdayValue is >= 1 and <= 7, "Thứ phải từ 1 đến 7.");
                int weekday = (int)weekdayValue;
                TimeSpan start = TimeSpan.Parse(item.Text("startTime"), CultureInfo.InvariantCulture);
                TimeSpan end = TimeSpan.Parse(item.Text("endTime"), CultureInfo.InvariantCulture);
                bool overnight = item.Flag("endsNextDay");
                Fields.Require(weekday is >= 1 and <= 7 && start >= TimeSpan.Zero && start < TimeSpan.FromDays(1) && end >= TimeSpan.Zero && end < TimeSpan.FromDays(1) && (overnight ? end <= start : end > start), "Khung giờ không hợp lệ.");
                _ = TimeZoneInfo.FindSystemTimeZoneById(item.Text("timezone", "Asia/Bangkok"));
                return new ScanWindow(weekday, start, end, overnight, item.Text("timezone", "Asia/Bangkok"));
            }).ToList();
        }
        else { windows = await WindowsAsync(db, scopeId, ct); }
        long requestedDuration = input.NullableNumber("maxDurationMinutes") ?? 10;
        Fields.Require(requestedDuration is >= 1 and <= 1440, "Thời lượng phải từ 1 đến 1440 phút.");
        int duration = (int)requestedDuration;
        if (kind is "plan" or "verification" or "run")
        {
            long profileId = plan?.Number("zapProfileId") ?? input.Number("zapProfileId");
            JsonObject profile = await db.OneAsync("SELECT status,max_duration_minutes,service_user_id FROM zap_scan_profile WHERE id=@id", ct, ("id", profileId));
            duration = (int)profile.Number("maxDurationMinutes");
            if (profile.Text("status") != "Active") { warnings.Add("Cấu hình quét chưa được phê duyệt hoặc đã ngừng sử dụng."); }
            JsonObject service = await db.OneAsync("SELECT account_kind,is_active FROM app_user WHERE id=@id", ct, ("id", profile.Number("serviceUserId")));
            if (!service.Flag("isActive") || service.Text("accountKind") != "Service") { warnings.Add("Tài khoản dịch vụ không còn hiệu lực."); }
            await RequireEligibleAsync(db, plan?.Number("operatorId") ?? input.Number("operatorId"), "SCAN_OPERATOR", scope!.Number("assetId"), ct);
            if (!ScopeRules.Contains(await RulesAsync(db, scopeId, ct), target!.Text("baseUrl"))) { warnings.Add("URL tài sản nằm ngoài phạm vi đã duyệt."); }
        }
        if (kind == "run" && plan!.Text("status") != "Active" && !(input.Flag("activating") && plan!.Text("status") is "Draft" or "Paused")) { warnings.Add("Kế hoạch chưa ở trạng thái Đang hoạt động."); }
        if (kind == "scope")
        {
            bool overlaps = (await db.QueryAsync("SELECT id FROM asset_scope_revision WHERE asset_id=@asset AND id<>@scope AND status='Approved' AND tstzrange(effective_from,effective_until,'[)') && tstzrange(@from::timestamptz,@until::timestamptz,'[)')", ct,
                ("asset", input.Number("assetId")), ("scope", scopeId), ("from", from), ("until", until))).Count > 0;
            if (overlaps) { warnings.Add("Khoảng hiệu lực chồng lên phiên bản phạm vi đã duyệt. Cần chọn ngày bắt đầu sau khi phiên bản cũ kết thúc."); }
        }
        DateTime? planUntil = kind == "plan" ? input.NullableDate("effectiveUntil") : plan?.NullableDate("effectiveUntil");
        if (planUntil is DateTime planEnd && (until is null || planEnd < until)) { until = planEnd; }
        string timezone = plan?.Text("timezone") ?? input.Text("timezone", "Asia/Bangkok");
        string? rule = kind == "plan" ? input.Text("recurrenceRule", "FREQ=DAILY") : plan?.Optional("recurrenceRule");
        DateTime? anchor = plan?.NullableDate("effectiveFrom");
        DateTime? fixedTime = plan?.Optional("planKind") == "Verification" ? plan.Date("requestedFor") : null;
        HashSet<DateTime>? occupied = kind == "run" ? (await db.QueryAsync("SELECT scheduled_for FROM scan_run WHERE plan_id=@id AND scheduled_for>=@now AND scheduled_for<=@end", ct,
            ("id", plan!.Number("id")), ("now", now), ("end", now.AddDays(91)))).Select(row => row.Date("scheduledFor")).ToHashSet() : null;
        SuggestedTimes suggestions = TimeSuggestions.Find(windows, from, until, earliest, duration, timezone, rule, anchor, fixedTime, occupied);
        DateTime? current = kind switch
        {
            "plan" => Recurrence.Next(rule!, timezone, input.NullableDate("effectiveFrom") ?? earliest, now, input.NullableDate("effectiveUntil")),
            "verification" => input.NullableDate("requestedFor"),
            "run" => fixedTime ?? Recurrence.Next(rule!, timezone, anchor!.Value, now, plan!.NullableDate("effectiveUntil")),
            _ => null
        };
        string? conflict = current is DateTime chosen ? TimeSuggestions.Conflict(windows, chosen, duration, from, until) : null;
        if (current is DateTime outdated && outdated < earliest && kind == "verification") { conflict = "Chọn thời điểm sau khi gửi khắc phục và dành ít nhất 10 phút chuẩn bị."; }
        if (current is DateTime taken && (occupied?.Contains(taken) ?? false)) { conflict = "Kỳ này đã có lần quét; chọn kỳ chưa được tạo."; }
        if (suggestions.Slots.Count == 0 && warnings.Count == 0)
        {
            warnings.Add(until is DateTime expired && expired <= earliest ? "Phạm vi/kế hoạch hết hiệu lực trước thời điểm có thể chuẩn bị chạy." :
                "Không tìm được thời điểm phù hợp trong tối đa 90 ngày: kiểm tra ngày hiệu lực, thứ/khung giờ, chu kỳ và thời lượng cấu hình quét.");
        }
        return new JsonObject
        {
            ["kind"] = kind, ["generatedAt"] = now, ["timezone"] = timezone, ["durationMinutes"] = duration,
            ["effectiveFrom"] = from, ["effectiveUntil"] = until, ["searchUntil"] = suggestions.SearchUntil,
            ["maxAvailableMinutes"] = suggestions.MaxAvailableMinutes,
            ["current"] = current is DateTime selected ? new JsonObject { ["startsAt"] = selected, ["endsAt"] = selected.AddMinutes(duration), ["valid"] = conflict is null && warnings.Count == 0, ["reason"] = conflict } : null,
            ["warnings"] = new JsonArray(warnings.Select(warning => (JsonNode)JsonValue.Create(warning)!).ToArray()),
            ["slots"] = warnings.Count > 0 ? new JsonArray() : JsonSerializer.SerializeToNode(suggestions.Slots, WebJson)
        };
    }
}
