using Htqlhdk.Core;

namespace Htqlhdk.Worker.Tests;

[TestClass]
public sealed class TimeSuggestionsTests
{
    private static DateTime Utc(string value) => DateTime.Parse(value, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AdjustToUniversal);
    private static ScanWindow[] FullWeek(string zone = "Asia/Bangkok") => Enumerable.Range(1, 7).Select(day => new ScanWindow(day, TimeSpan.Zero, TimeSpan.Zero, true, zone)).ToArray();

    [TestMethod]
    public void ExpiringSundayScopeCannotSuggestNextWeekOrEarlierExpiredWindow()
    {
        ScanWindow[] windows = [new(7, TimeSpan.FromHours(1), TimeSpan.FromHours(5), false, "Asia/Bangkok")];
        DateTime from = Utc("2026-10-11T09:01:00Z");
        DateTime until = Utc("2026-10-12T09:01:00Z");
        SuggestedTimes result = TimeSuggestions.Find(windows, from, until, Utc("2026-10-11T09:30:00Z"), 10, "Asia/Bangkok", "FREQ=WEEKLY;BYDAY=SU");
        Assert.HasCount(0, result.Slots);
        StringAssert.Contains(TimeSuggestions.Conflict(windows, Utc("2026-10-17T19:13:00Z"), 10, from, until)!, "kết thúc");
    }

    [TestMethod]
    public void NewAnchorsAreFutureRoundedAndFitFullDuration()
    {
        DateTime earliest = Utc("2026-10-11T09:30:12Z");
        SuggestedTimes result = TimeSuggestions.Find(FullWeek(), earliest.AddDays(-1), earliest.AddHours(2), earliest, 10, "Asia/Bangkok", "FREQ=DAILY");
        Assert.IsTrue(result.Slots.Count > 0);
        Assert.AreEqual(Utc("2026-10-11T09:31:00Z"), result.Slots[0].StartsAt);
        foreach (SuggestedTime slot in result.Slots)
        {
            Assert.IsTrue(slot.StartsAt >= earliest && slot.EndsAt <= earliest.AddHours(2));
            Assert.IsNull(TimeSuggestions.Conflict(FullWeek(), slot.StartsAt, 10, earliest.AddDays(-1), earliest.AddHours(2)));
            Assert.AreEqual(slot.StartsAt, Recurrence.Next("FREQ=DAILY", "Asia/Bangkok", slot.StartsAt, slot.StartsAt.AddTicks(-1)));
        }
    }

    [TestMethod]
    public void ExistingAnchorAndOccupiedRunsArePreserved()
    {
        DateTime anchor = Utc("2026-10-11T02:00:00Z");
        HashSet<DateTime> occupied = [anchor.AddDays(1)];
        SuggestedTimes result = TimeSuggestions.Find(FullWeek(), anchor.AddDays(-1), anchor.AddDays(6), anchor.AddHours(1), 10, "Asia/Bangkok", "FREQ=DAILY;INTERVAL=1", anchor, null, occupied);
        Assert.AreEqual(anchor.AddDays(2), result.Slots[0].StartsAt);
        Assert.IsFalse(result.Slots.Any(slot => occupied.Contains(slot.StartsAt)));
    }

    [TestMethod]
    public void OvernightWindowsIncludeNextDayAndRespectExpiry()
    {
        ScanWindow[] windows = [new(7, TimeSpan.FromHours(23), TimeSpan.FromHours(2), true, "Asia/Bangkok")];
        DateTime from = Utc("2026-10-11T16:00:00Z");
        DateTime until = Utc("2026-10-11T18:00:00Z");
        SuggestedTimes result = TimeSuggestions.Find(windows, from, until, Utc("2026-10-11T17:30:00Z"), 20, "Asia/Bangkok");
        Assert.HasCount(1, result.Slots);
        Assert.AreEqual(Utc("2026-10-11T17:50:00Z"), result.Slots[0].EndsAt);
        Assert.IsNotNull(TimeSuggestions.Conflict(windows, Utc("2026-10-11T17:45:00Z"), 20, from, until));
    }

    [TestMethod]
    public void DurationCannotExceedWindowAndSuggestedMaximumIsBounded()
    {
        ScanWindow[] windows = [new(1, TimeSpan.FromHours(8), TimeSpan.FromHours(9), false, "UTC")];
        SuggestedTimes result = TimeSuggestions.Find(windows, Utc("2026-10-12T00:00:00Z"), Utc("2026-10-13T00:00:00Z"), Utc("2026-10-12T07:00:00Z"), 61, "UTC");
        Assert.HasCount(0, result.Slots);
        Assert.AreEqual(60, result.MaxAvailableMinutes);
    }

    [TestMethod]
    public void Monthly31NeverSuggestsAnInvalidDay()
    {
        SuggestedTimes result = TimeSuggestions.Find(FullWeek("UTC"), Utc("2026-02-01T00:00:00Z"), Utc("2026-04-01T00:00:00Z"), Utc("2026-02-01T01:00:00Z"), 10, "UTC", "FREQ=MONTHLY;BYMONTHDAY=31");
        Assert.IsTrue(result.Slots.Count > 0);
        Assert.IsTrue(result.Slots.All(slot => slot.StartsAt.Month == 3 && slot.StartsAt.Day == 31));
    }

    [TestMethod]
    public void NonexistentDstBoundaryIsSkipped()
    {
        ScanWindow[] windows = [new(7, TimeSpan.FromHours(2.5), TimeSpan.FromHours(4), false, "America/New_York")];
        SuggestedTimes result = TimeSuggestions.Find(windows, Utc("2026-03-08T00:00:00Z"), Utc("2026-03-09T00:00:00Z"), Utc("2026-03-08T06:00:00Z"), 10, "America/New_York");
        Assert.HasCount(0, result.Slots);
    }

    [TestMethod]
    public void VerificationTimeIsNeverMovedAndOccupiedTimeIsExcluded()
    {
        DateTime time = Utc("2026-10-11T10:00:00Z");
        SuggestedTimes result = TimeSuggestions.Find(FullWeek(), time.AddDays(-1), time.AddDays(1), time.AddMinutes(-15), 10, "Asia/Bangkok", fixedTime: time);
        Assert.HasCount(1, result.Slots);
        Assert.AreEqual(time, result.Slots[0].StartsAt);
        Assert.HasCount(0, TimeSuggestions.Find(FullWeek(), time.AddDays(-1), time.AddDays(1), time.AddMinutes(-15), 10, "Asia/Bangkok", fixedTime: time, occupied: new HashSet<DateTime> { time }).Slots);
    }
}
