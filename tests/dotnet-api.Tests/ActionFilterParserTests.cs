using ProjectIntelligence.Api.Services;

namespace ProjectIntelligence.Api.Tests;

public sealed class ActionFilterParserTests
{
    [Fact]
    public void ParsesSupportedActionFilters()
    {
        var assigneeId = Guid.NewGuid();
        var dueFrom = new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
        var dueTo = dueFrom.AddDays(10);

        var valid = ActionFilterParser.TryParse(
            12,
            assigneeId,
            includeUnassigned: false,
            ["Critical", "High"],
            "InProgress",
            dueFrom,
            dueTo,
            out var filters,
            out var error);

        Assert.True(valid, error);
        Assert.Equal(12, filters!.ProjectId);
        Assert.Equal(assigneeId, filters.AssigneeUserId);
        Assert.Equal(new[] { "Critical", "High" }, filters.Priorities);
        Assert.Equal("InProgress", filters.Status);
    }

    [Theory]
    [InlineData("Urgent", null)]
    [InlineData(null, "UnknownStatus")]
    public void RejectsUnsupportedFilterValues(string? priority, string? status)
    {
        var valid = ActionFilterParser.TryParse(
            null,
            null,
            includeUnassigned: false,
            priority is null ? null : [priority],
            status,
            null,
            null,
            out _,
            out _);

        Assert.False(valid);
    }

    [Fact]
    public void RejectsReversedDueDateRange()
    {
        var start = new DateTimeOffset(2026, 2, 1, 0, 0, 0, TimeSpan.Zero);
        var valid = ActionFilterParser.TryParse(
            null, null, false, null, null, start.AddDays(1), start, out _, out _);

        Assert.False(valid);
    }
}
