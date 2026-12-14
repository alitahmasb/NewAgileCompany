using ProjectIntelligence.Api.Services;

namespace ProjectIntelligence.Api.Tests;

public sealed class ManagementReportingAggregationTests
{
    [Fact]
    public void PendingAiProposalsAreCountedSeparatelyFromApprovedActions()
    {
        var result = ActionReviewStatusAggregation.Aggregate(
        [
            new ActionReviewStatusAggregate("PendingApproval", true, "Blocked", 2),
            new ActionReviewStatusAggregate("Approved", true, "Open", 3),
            new ActionReviewStatusAggregate("NotRequired", false, "Completed", 4),
            new ActionReviewStatusAggregate("Rejected", true, "Delayed", 5)
        ]);

        Assert.Equal(2, result.PendingAiProposalCount);
        Assert.Equal(7, result.ActionCount);
        Assert.Equal(3, result.ActionStatusCounts["Open"]);
        Assert.Equal(4, result.ActionStatusCounts["Completed"]);
        Assert.False(result.ActionStatusCounts.ContainsKey("Blocked"));
        Assert.False(result.ActionStatusCounts.ContainsKey("Delayed"));
    }
}
