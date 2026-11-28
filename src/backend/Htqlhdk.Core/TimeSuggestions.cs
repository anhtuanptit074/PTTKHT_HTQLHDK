namespace Htqlhdk.Core;

public sealed record SuggestedTime(DateTime StartsAt, DateTime EndsAt);
public sealed record SuggestedTimes(IReadOnlyList<SuggestedTime> Slots, int MaxAvailableMinutes, DateTime SearchUntil);

public static class TimeSuggestions
{
    public static string? Conflict(IEnumerable<ScanWindow> windows, DateTime start, double minutes, DateTime from, DateTime? until)
    {
        if (start < from) { return "Thời điểm quét trước ngày bắt đầu hiệu lực của phạm vi."; }
        if (until is DateTime end && start >= end) { return "Thời điểm quét sau ngày kết thúc hiệu lực của phạm vi."; }
        DateTime finish = start.AddMinutes(minutes);
        if (until is DateTime limit && finish > limit) { return "Thời lượng quét vượt ngày kết thúc hiệu lực của phạm vi."; }
        DateTime? windowEnd = ScopeRules.WindowEnd(windows, start);
        if (windowEnd is null) { return "Thời điểm quét nằm ngoài thứ/khung giờ đã được duyệt."; }
        if (finish > windowEnd) { return "Khung giờ còn lại ngắn hơn thời lượng tối đa của cấu hình quét."; }
        return null;
    }

    // Existing plans retain their approved anchor; choosing a new plan anchor resets its phase.
    public static SuggestedTimes Find(IReadOnlyList<ScanWindow> windows, DateTime from, DateTime? until, DateTime earliest,
        int minutes, string timezone, string? rule = null, DateTime? fixedAnchor = null, DateTime? fixedTime = null,
        IReadOnlySet<DateTime>? occupied = null)
    {
        Fields.Require(minutes is >= 1 and <= 1440, "Thời lượng phải từ 1 đến 1440 phút.");
        TimeZoneInfo scheduleZone = TimeZoneInfo.FindSystemTimeZoneById(timezone);
        DateTime lower = RoundMinute(earliest > from ? earliest : from);
        DateTime horizon = lower.AddDays(90);
        DateTime upper = until is DateTime end && end < horizon ? end : horizon;
        Dictionary<string, string>? parts = null;
        if (rule is not null)
        {
            _ = Recurrence.Next(rule, timezone, fixedAnchor ?? lower, lower.AddTicks(-1));
            parts = rule.Split(';').Select(part => part.Split('=')).ToDictionary(pair => pair[0], pair => pair[1]);
        }
        List<SuggestedTime> slots = [];
        int available = 0;
        if (upper <= lower) { return new(slots, available, upper); }
        bool Fits(DateTime at) => at >= lower && at.AddMinutes(minutes) <= upper &&
            Conflict(windows, at, minutes, from, until) is null && !(occupied?.Contains(at) ?? false);
        if (fixedTime is DateTime once)
        {
            if (Fits(once)) { slots.Add(new(once, once.AddMinutes(minutes))); }
            return new(slots, available, upper);
        }
        if (fixedAnchor is DateTime anchor && rule is not null)
        {
            DateTime cursor = lower.AddTicks(-1);
            for (int i = 0; i < 1000 && slots.Count < 8; i++)
            {
                DateTime? next = Recurrence.Next(rule, timezone, anchor, cursor, upper);
                if (next is not DateTime at || at >= upper) { break; }
                if (Fits(at)) { slots.Add(new(at, at.AddMinutes(minutes))); }
                cursor = at;
            }
            return new(slots, available, upper);
        }
        bool MatchesNewAnchor(DateTime at)
        {
            if (parts is null) { return true; }
            DateTime local = TimeZoneInfo.ConvertTimeFromUtc(at, scheduleZone);
            if (parts.TryGetValue("BYDAY", out string? weekday)) { return new[] { "SU", "MO", "TU", "WE", "TH", "FR", "SA" }[(int)local.DayOfWeek] == weekday; }
            return !parts.TryGetValue("BYMONTHDAY", out string? day) || local.Day.ToString(System.Globalization.CultureInfo.InvariantCulture) == day;
        }
        foreach (ScanWindow window in windows)
        {
            TimeZoneInfo zone = TimeZoneInfo.FindSystemTimeZoneById(window.Timezone);
            DateTime localFirst = TimeZoneInfo.ConvertTimeFromUtc(lower, zone).Date.AddDays(-1);
            for (int day = 0; day < 93; day++)
            {
                DateTime date = localFirst.AddDays(day);
                int weekday = date.DayOfWeek == DayOfWeek.Sunday ? 7 : (int)date.DayOfWeek;
                if (weekday != window.Weekday) { continue; }
                DateTime localStart = DateTime.SpecifyKind(date + window.Start, DateTimeKind.Unspecified);
                DateTime localEnd = DateTime.SpecifyKind(date + window.End + (window.NextDay ? TimeSpan.FromDays(1) : TimeSpan.Zero), DateTimeKind.Unspecified);
                if (zone.IsInvalidTime(localStart) || zone.IsInvalidTime(localEnd)) { continue; }
                DateTime start = TimeZoneInfo.ConvertTimeToUtc(localStart, zone);
                DateTime finish = TimeZoneInfo.ConvertTimeToUtc(localEnd, zone);
                if (start >= upper || finish <= lower) { continue; }
                DateTime candidate = RoundMinute(start < lower ? lower : start);
                if (finish > upper) { finish = upper; }
                available = Math.Max(available, (int)Math.Min(1440, Math.Max(0, (finish - candidate).TotalMinutes)));
                int added = 0;
                while (candidate.AddMinutes(minutes) <= finish)
                {
                    if (MatchesNewAnchor(candidate) && Fits(candidate))
                    {
                        slots.Add(new(candidate, candidate.AddMinutes(minutes)));
                        if (++added == 3) { break; }
                        candidate = candidate.AddMinutes(30);
                    }
                    else { candidate = candidate.AddMinutes(1); }
                }
            }
        }
        return new(slots.DistinctBy(s => s.StartsAt).OrderBy(s => s.StartsAt).Take(8).ToList(), available, upper);
    }
    private static DateTime RoundMinute(DateTime time) => new((time.Ticks + TimeSpan.TicksPerMinute - 1) / TimeSpan.TicksPerMinute * TimeSpan.TicksPerMinute, DateTimeKind.Utc);
}
