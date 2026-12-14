namespace ProjectIntelligence.Api.Services;

public static class ActionFilterParser
{
    public static bool TryParse(
        int? projectId,
        Guid? assigneeUserId,
        bool includeUnassigned,
        string[]? priorities,
        string? status,
        DateTimeOffset? dueFrom,
        DateTimeOffset? dueTo,
        out ActionFilters? filters,
        out string error)
    {
        filters = null;
        error = string.Empty;
        var normalizedPriorities = (priorities ?? Array.Empty<string>())
            .Select(value => value.Trim())
            .Distinct(StringComparer.Ordinal)
            .ToArray();
        if (normalizedPriorities.Any(value => value is not ("Critical" or "High" or "Medium" or "Low")))
        {
            error = "Priority must be Critical, High, Medium, or Low.";
            return false;
        }
        if (status is not null &&
            status is not ("PendingApproval" or "Overdue" or "Open" or "InProgress" or "Blocked" or "Delayed" or "Completed" or "Cancelled"))
        {
            error = "The action status filter is not supported.";
            return false;
        }
        if (dueFrom.HasValue && dueTo.HasValue && dueFrom.Value > dueTo.Value)
        {
            error = "The due-date range start must not be after its end.";
            return false;
        }

        filters = new ActionFilters(
            projectId, assigneeUserId, includeUnassigned, normalizedPriorities, status, dueFrom, dueTo);
        return true;
    }
}
