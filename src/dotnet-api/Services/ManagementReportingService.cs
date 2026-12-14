using System.Data;
using Microsoft.Data.SqlClient;
using ProjectIntelligence.Api.Authorization;
using ProjectIntelligence.Api.Contracts;

namespace ProjectIntelligence.Api.Services;

public sealed class ManagementReportingService : IManagementReportingService
{
    private const int DashboardDetailLimit = 10;
    private const int MaximumProjectParameters = 2000;

    private static readonly string[] OperationalActionStatuses =
        ["Open", "InProgress", "Blocked", "Delayed", "Completed", "Cancelled"];

    private readonly SqlServerConnectionFactory _dbFactory;
    private readonly IAuthorizationPolicyEngine _policy;

    public ManagementReportingService(
        SqlServerConnectionFactory dbFactory,
        IAuthorizationPolicyEngine policy)
    {
        _dbFactory = dbFactory;
        _policy = policy;
    }

    public async Task<ManagementDashboardResponse> GetDashboardAsync(
        UserPrincipal actor,
        CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(actor.Uid, out var actorUserId))
            throw new UnauthorizedAccessException("An authenticated project identity is required.");

        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);

        var projects = await GetAuthorizedProjectsAsync(
            connection,
            actor,
            actorUserId,
            projectId: null,
            cancellationToken);
        var asOf = await GetDatabaseUtcNowAsync(connection, cancellationToken);
        var aggregate = new DashboardAggregate();

        foreach (var projectBatch in projects.Select(project => project.Id)
                     .Chunk(MaximumProjectParameters))
        {
            await AddDashboardBatchAsync(
                connection,
                projectBatch,
                asOf,
                aggregate,
                cancellationToken);
        }

        var projectStatuses = projects
            .GroupBy(project => project.Status, StringComparer.Ordinal)
            .Select(group => new ReportingStatusCountResponse(group.Key, group.LongCount()))
            .OrderBy(item => item.Status, StringComparer.Ordinal)
            .ToArray();

        return new ManagementDashboardResponse(
            asOf,
            projects.Count,
            aggregate.ActionCount,
            aggregate.PendingAiProposalCount,
            aggregate.CriticalOrHighCount,
            aggregate.OverdueCount,
            aggregate.UpcomingCount,
            projectStatuses,
            BuildStatusCounts(aggregate.ActionStatusCounts),
            projects.Select(ToDashboardProject).ToArray(),
            SortCriticalAndHigh(aggregate.CriticalAndHighActions).Take(DashboardDetailLimit).ToArray(),
            aggregate.OverdueActions
                .OrderBy(item => item.DueAt)
                .Take(DashboardDetailLimit)
                .ToArray(),
            aggregate.UpcomingActions
                .OrderBy(item => item.DueAt)
                .Take(DashboardDetailLimit)
                .ToArray(),
            aggregate.RecentActivities
                .OrderByDescending(item => item.OccurredAt)
                .ThenByDescending(item => item.Id)
                .Take(DashboardDetailLimit)
                .ToArray());
    }

    public async Task<InstantProjectReportResponse?> GetInstantProjectReportAsync(
        UserPrincipal actor,
        int projectId,
        CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(actor.Uid, out var actorUserId))
            throw new UnauthorizedAccessException("An authenticated project identity is required.");

        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);

        var authorizedProjects = await GetAuthorizedProjectsAsync(
            connection,
            actor,
            actorUserId,
            projectId,
            cancellationToken);
        var project = authorizedProjects.SingleOrDefault();
        if (project is null)
            return null;

        var generatedAt = await GetDatabaseUtcNowAsync(connection, cancellationToken);
        var summary = await GetProjectActionSummaryAsync(
            connection,
            projectId,
            generatedAt,
            cancellationToken);
        var actions = await GetProjectActionsAsync(
            connection,
            projectId,
            generatedAt,
            cancellationToken);
        var history = await GetProjectHistoryAsync(connection, projectId, cancellationToken);

        var completedCount = summary.StatusCounts.GetValueOrDefault("Completed");
        var openCount = summary.StatusCounts
            .Where(item => item.Key is not ("Completed" or "Cancelled"))
            .Sum(item => item.Value);
        var sourceReferenceCount = actions.LongCount(action =>
            !string.IsNullOrWhiteSpace(action.SourceReference));

        var coverage = new[]
        {
            new InstantReportSectionCoverageResponse("Project", true, 1),
            new InstantReportSectionCoverageResponse("Actions", true, summary.ActionCount),
            new InstantReportSectionCoverageResponse("ActionHistory", true, history.Count),
            new InstantReportSectionCoverageResponse("ActionSourceReferences", true, sourceReferenceCount),
            new InstantReportSectionCoverageResponse("Meetings", false, null),
            new InstantReportSectionCoverageResponse("MeetingDecisions", false, null),
            new InstantReportSectionCoverageResponse("Risks", false, null),
            new InstantReportSectionCoverageResponse("Dependencies", false, null),
            new InstantReportSectionCoverageResponse("Documents", false, null)
        };

        return new InstantProjectReportResponse(
            generatedAt,
            ToInstantReportProject(project),
            summary.ActionCount,
            completedCount,
            openCount,
            summary.OverdueCount,
            summary.CriticalOrHighCount,
            summary.PendingAiProposalCount,
            BuildStatusCounts(summary.StatusCounts),
            actions,
            history,
            coverage);
    }

    private async Task<List<ProjectContext>> GetAuthorizedProjectsAsync(
        SqlConnection connection,
        UserPrincipal actor,
        Guid actorUserId,
        int? projectId,
        CancellationToken cancellationToken)
    {
        await using var command = new SqlCommand(
            """
            SELECT p.id, p.code, p.name, p.project_type, p.status, p.approval_status,
                   p.access_scope, p.department, p.progress_pct, p.owner_uid, p.updated_at
            FROM dbo.projects p
            WHERE (@ProjectId IS NULL OR p.id = @ProjectId)
              AND EXISTS (
                  SELECT 1
                  FROM dbo.project_members member
                  WHERE member.project_id = p.id
                    AND member.user_id = @ActorUserId
                    AND member.is_active = 1
              )
            ORDER BY p.updated_at DESC, p.id DESC;
            """,
            connection);
        command.Parameters.Add("@ProjectId", SqlDbType.Int).Value =
            projectId.HasValue ? projectId.Value : DBNull.Value;
        command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;

        var projects = new List<ProjectContext>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            if (!Enum.TryParse<AccessScope>(reader.GetString(6), out var accessScope) ||
                !Enum.IsDefined(accessScope))
                continue;

            var project = new ProjectContext(
                reader.GetInt32(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.GetString(3),
                reader.GetString(4),
                reader.GetString(5),
                reader.GetString(7),
                reader.GetInt32(8),
                reader.GetString(9),
                AsUtcOffset(reader.GetDateTime(10)));

            if (_policy.CanAccessScope(actor, accessScope, project.OwnerUid, project.Department, true))
                projects.Add(project);
        }

        return projects;
    }

    private static async Task<DateTimeOffset> GetDatabaseUtcNowAsync(
        SqlConnection connection,
        CancellationToken cancellationToken)
    {
        await using var command = new SqlCommand("SELECT SYSUTCDATETIME();", connection);
        return AsUtcOffset((DateTime)(await command.ExecuteScalarAsync(cancellationToken))!);
    }

    private static async Task AddDashboardBatchAsync(
        SqlConnection connection,
        int[] projectIds,
        DateTimeOffset asOf,
        DashboardAggregate aggregate,
        CancellationToken cancellationToken)
    {
        var projectIdParameters = AddProjectIdParameters(projectIds, out var projectIdList);
        await using var command = new SqlCommand(
            $"""
            SELECT a.review_status, a.is_ai_candidate, a.status, COUNT_BIG(*)
            FROM dbo.actions a
            WHERE a.project_id IN ({projectIdList})
            GROUP BY a.review_status, a.is_ai_candidate, a.status;

            SELECT COUNT_BIG(CASE WHEN a.priority IN (N'Critical', N'High')
                                       AND a.status NOT IN (N'Completed', N'Cancelled') THEN 1 END),
                   COUNT_BIG(CASE WHEN a.due_date < @AsOf
                                       AND a.status NOT IN (N'Completed', N'Cancelled') THEN 1 END),
                   COUNT_BIG(CASE WHEN a.due_date >= @AsOf
                                       AND a.status NOT IN (N'Completed', N'Cancelled') THEN 1 END)
            FROM dbo.actions a
            WHERE a.project_id IN ({projectIdList})
              AND a.review_status IN (N'NotRequired', N'Approved');

            SELECT TOP (@DetailLimit)
                   a.id, p.id, p.code, p.name, a.title, a.status, a.priority,
                   COALESCE(NULLIF(assignee.DisplayName, N''), NULLIF(a.owner_name, N''), N''),
                   COALESCE(assignee.Department, N''), a.due_date, a.source_type, a.source_reference
            FROM dbo.actions a
            JOIN dbo.projects p ON p.id = a.project_id
            LEFT JOIN dbo.AppUsers assignee ON assignee.Id = a.assigned_to_user_id
            WHERE a.project_id IN ({projectIdList})
              AND a.review_status IN (N'NotRequired', N'Approved')
              AND a.priority IN (N'Critical', N'High')
              AND a.status NOT IN (N'Completed', N'Cancelled')
            ORDER BY CASE a.priority WHEN N'Critical' THEN 0 ELSE 1 END,
                     CASE WHEN a.due_date IS NULL THEN 1 ELSE 0 END,
                     a.due_date, a.id DESC;

            SELECT TOP (@DetailLimit)
                   a.id, p.id, p.code, p.name, a.title, a.status, a.priority,
                   COALESCE(NULLIF(assignee.DisplayName, N''), NULLIF(a.owner_name, N''), N''),
                   COALESCE(assignee.Department, N''), a.due_date, a.source_type, a.source_reference
            FROM dbo.actions a
            JOIN dbo.projects p ON p.id = a.project_id
            LEFT JOIN dbo.AppUsers assignee ON assignee.Id = a.assigned_to_user_id
            WHERE a.project_id IN ({projectIdList})
              AND a.review_status IN (N'NotRequired', N'Approved')
              AND a.due_date < @AsOf
              AND a.status NOT IN (N'Completed', N'Cancelled')
            ORDER BY a.due_date, a.id DESC;

            SELECT TOP (@DetailLimit)
                   a.id, p.id, p.code, p.name, a.title, a.status, a.priority,
                   COALESCE(NULLIF(assignee.DisplayName, N''), NULLIF(a.owner_name, N''), N''),
                   COALESCE(assignee.Department, N''), a.due_date, a.source_type, a.source_reference
            FROM dbo.actions a
            JOIN dbo.projects p ON p.id = a.project_id
            LEFT JOIN dbo.AppUsers assignee ON assignee.Id = a.assigned_to_user_id
            WHERE a.project_id IN ({projectIdList})
              AND a.review_status IN (N'NotRequired', N'Approved')
              AND a.due_date >= @AsOf
              AND a.status NOT IN (N'Completed', N'Cancelled')
            ORDER BY a.due_date, a.id DESC;

            SELECT TOP (@DetailLimit)
                   h.id, p.id, p.name, a.id,
                   COALESCE(NULLIF(h.new_title, N''), a.title),
                   h.event_type, actor.DisplayName, h.occurred_at_utc
            FROM dbo.action_history h
            JOIN dbo.actions a ON a.id = h.action_id
            JOIN dbo.projects p ON p.id = a.project_id
            JOIN dbo.AppUsers actor ON actor.Id = h.actor_user_id
            WHERE p.id IN ({projectIdList})
              AND a.review_status IN (N'NotRequired', N'Approved')
            ORDER BY h.occurred_at_utc DESC, h.id DESC;
            """,
            connection);
        foreach (var parameter in projectIdParameters)
            command.Parameters.Add(parameter.Name, SqlDbType.Int).Value = parameter.Id;
        command.Parameters.Add("@AsOf", SqlDbType.DateTime2).Value = asOf.UtcDateTime;
        command.Parameters.Add("@DetailLimit", SqlDbType.Int).Value = DashboardDetailLimit;

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var reviewStatusCounts = new List<ActionReviewStatusAggregate>();
        while (await reader.ReadAsync(cancellationToken))
        {
            reviewStatusCounts.Add(new ActionReviewStatusAggregate(
                reader.GetString(0),
                reader.GetBoolean(1),
                reader.GetString(2),
                reader.GetInt64(3)));
        }
        var reviewMetrics = ActionReviewStatusAggregation.Aggregate(reviewStatusCounts);
        aggregate.ActionCount += reviewMetrics.ActionCount;
        aggregate.PendingAiProposalCount += reviewMetrics.PendingAiProposalCount;
        foreach (var statusCount in reviewMetrics.ActionStatusCounts)
            aggregate.ActionStatusCounts[statusCount.Key] =
                aggregate.ActionStatusCounts.GetValueOrDefault(statusCount.Key) + statusCount.Value;

        if (!await reader.NextResultAsync(cancellationToken) || !await reader.ReadAsync(cancellationToken))
            throw new InvalidOperationException("The dashboard aggregate query returned an incomplete result.");
        aggregate.CriticalOrHighCount += reader.GetInt64(0);
        aggregate.OverdueCount += reader.GetInt64(1);
        aggregate.UpcomingCount += reader.GetInt64(2);

        if (!await reader.NextResultAsync(cancellationToken))
            throw new InvalidOperationException("The dashboard priority query returned no result.");
        await ReadDashboardActionsAsync(reader, aggregate.CriticalAndHighActions, cancellationToken);
        if (!await reader.NextResultAsync(cancellationToken))
            throw new InvalidOperationException("The dashboard overdue query returned no result.");
        await ReadDashboardActionsAsync(reader, aggregate.OverdueActions, cancellationToken);
        if (!await reader.NextResultAsync(cancellationToken))
            throw new InvalidOperationException("The dashboard upcoming query returned no result.");
        await ReadDashboardActionsAsync(reader, aggregate.UpcomingActions, cancellationToken);
        if (!await reader.NextResultAsync(cancellationToken))
            throw new InvalidOperationException("The dashboard activity query returned no result.");

        while (await reader.ReadAsync(cancellationToken))
        {
            aggregate.RecentActivities.Add(new ManagementActivityResponse(
                reader.GetInt64(0),
                reader.GetInt32(1),
                reader.GetString(2),
                reader.GetInt32(3),
                reader.GetString(4),
                reader.GetString(5),
                reader.GetString(6),
                AsUtcOffset(reader.GetDateTime(7))));
        }
    }

    private async Task<ProjectActionSummary> GetProjectActionSummaryAsync(
        SqlConnection connection,
        int projectId,
        DateTimeOffset asOf,
        CancellationToken cancellationToken)
    {
        await using var command = new SqlCommand(
            """
            SELECT a.review_status, a.is_ai_candidate, a.status, COUNT_BIG(*)
            FROM dbo.actions a
            WHERE a.project_id = @ProjectId
            GROUP BY a.review_status, a.is_ai_candidate, a.status;

            SELECT COUNT_BIG(CASE WHEN a.priority IN (N'Critical', N'High')
                                       AND a.status NOT IN (N'Completed', N'Cancelled') THEN 1 END),
                   COUNT_BIG(CASE WHEN a.due_date < @AsOf
                                       AND a.status NOT IN (N'Completed', N'Cancelled') THEN 1 END)
            FROM dbo.actions a
            WHERE a.project_id = @ProjectId
              AND a.review_status IN (N'NotRequired', N'Approved');
            """,
            connection);
        command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
        command.Parameters.Add("@AsOf", SqlDbType.DateTime2).Value = asOf.UtcDateTime;

        var reviewStatusCounts = new List<ActionReviewStatusAggregate>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            reviewStatusCounts.Add(new ActionReviewStatusAggregate(
                reader.GetString(0),
                reader.GetBoolean(1),
                reader.GetString(2),
                reader.GetInt64(3)));
        }
        var reviewMetrics = ActionReviewStatusAggregation.Aggregate(reviewStatusCounts);

        if (!await reader.NextResultAsync(cancellationToken) || !await reader.ReadAsync(cancellationToken))
            throw new InvalidOperationException("The instant report aggregate query returned no result.");

        return new ProjectActionSummary(
            reviewMetrics.ActionStatusCounts,
            reviewMetrics.ActionCount,
            reviewMetrics.PendingAiProposalCount,
            reader.GetInt64(0),
            reader.GetInt64(1));
    }

    private static async Task<IReadOnlyList<InstantReportActionResponse>> GetProjectActionsAsync(
        SqlConnection connection,
        int projectId,
        DateTimeOffset asOf,
        CancellationToken cancellationToken)
    {
        await using var command = new SqlCommand(
            """
            SELECT a.id, a.title, a.description, a.status, a.priority,
                   COALESCE(NULLIF(assignee.DisplayName, N''), NULLIF(a.owner_name, N''), N''),
                   COALESCE(assignee.Department, N''), a.due_date, completed.completed_at,
                   a.created_at, a.source_type, a.source_reference
            FROM dbo.actions a
            LEFT JOIN dbo.AppUsers assignee ON assignee.Id = a.assigned_to_user_id
            OUTER APPLY (
                SELECT MAX(h.occurred_at_utc) AS completed_at
                FROM dbo.action_history h
                WHERE h.action_id = a.id AND h.new_status = N'Completed'
            ) completed
            WHERE a.project_id = @ProjectId
              AND a.review_status IN (N'NotRequired', N'Approved')
            ORDER BY CASE a.status WHEN N'Completed' THEN 1 WHEN N'Cancelled' THEN 2 ELSE 0 END,
                     CASE WHEN a.due_date IS NULL THEN 1 ELSE 0 END,
                     a.due_date, a.id DESC;
            """,
            connection);
        command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;

        var actions = new List<InstantReportActionResponse>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            var status = reader.GetString(3);
            DateTimeOffset? dueAt = reader.IsDBNull(7)
                ? null
                : AsUtcOffset(reader.GetDateTime(7));
            actions.Add(new InstantReportActionResponse(
                reader.GetInt32(0),
                reader.GetString(1),
                reader.GetString(2),
                status,
                reader.GetString(4),
                reader.GetString(5),
                reader.GetString(6),
                dueAt,
                reader.IsDBNull(8) ? null : AsUtcOffset(reader.GetDateTime(8)),
                AsUtcOffset(reader.GetDateTime(9)),
                reader.GetString(10),
                reader.GetString(11),
                dueAt is { } due &&
                due < asOf &&
                status is not ("Completed" or "Cancelled")));
        }

        return actions;
    }

    private static async Task<IReadOnlyList<InstantReportHistoryResponse>> GetProjectHistoryAsync(
        SqlConnection connection,
        int projectId,
        CancellationToken cancellationToken)
    {
        await using var command = new SqlCommand(
            """
            SELECT h.id, h.action_id, COALESCE(NULLIF(h.new_title, N''), a.title),
                   h.event_type, actor.DisplayName, h.note, h.occurred_at_utc
            FROM dbo.action_history h
            JOIN dbo.actions a ON a.id = h.action_id
            JOIN dbo.AppUsers actor ON actor.Id = h.actor_user_id
            WHERE a.project_id = @ProjectId
              AND a.review_status IN (N'NotRequired', N'Approved')
            ORDER BY h.occurred_at_utc DESC, h.id DESC;
            """,
            connection);
        command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;

        var history = new List<InstantReportHistoryResponse>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            history.Add(new InstantReportHistoryResponse(
                reader.GetInt64(0),
                reader.GetInt32(1),
                reader.GetString(2),
                reader.GetString(3),
                reader.GetString(4),
                reader.GetString(5),
                AsUtcOffset(reader.GetDateTime(6))));
        }

        return history;
    }

    private static async Task ReadDashboardActionsAsync(
        SqlDataReader reader,
        ICollection<ManagementActionResponse> destination,
        CancellationToken cancellationToken)
    {
        while (await reader.ReadAsync(cancellationToken))
        {
            destination.Add(new ManagementActionResponse(
                reader.GetInt32(0),
                reader.GetInt32(1),
                reader.GetString(2),
                reader.GetString(3),
                reader.GetString(4),
                reader.GetString(5),
                reader.GetString(6),
                reader.GetString(7),
                reader.GetString(8),
                reader.IsDBNull(9) ? null : AsUtcOffset(reader.GetDateTime(9)),
                reader.GetString(10),
                reader.GetString(11)));
        }

        cancellationToken.ThrowIfCancellationRequested();
    }

    private static IReadOnlyList<(string Name, int Id)> AddProjectIdParameters(
        IReadOnlyList<int> projectIds,
        out string projectIdList)
    {
        var parameters = new List<(string Name, int Id)>(projectIds.Count);
        var names = new string[projectIds.Count];
        for (var index = 0; index < projectIds.Count; index++)
        {
            var name = $"@ProjectId{index}";
            names[index] = name;
            parameters.Add((name, projectIds[index]));
        }

        projectIdList = string.Join(", ", names);
        return parameters;
    }

    private static IReadOnlyList<ReportingStatusCountResponse> BuildStatusCounts(
        IReadOnlyDictionary<string, long> statusCounts)
    {
        var results = OperationalActionStatuses
            .Select(status => new ReportingStatusCountResponse(
                status,
                statusCounts.GetValueOrDefault(status)))
            .ToList();
        results.AddRange(statusCounts
            .Where(pair => !OperationalActionStatuses.Contains(pair.Key, StringComparer.Ordinal))
            .OrderBy(pair => pair.Key, StringComparer.Ordinal)
            .Select(pair => new ReportingStatusCountResponse(pair.Key, pair.Value)));
        return results;
    }

    private static IReadOnlyList<ManagementActionResponse> SortCriticalAndHigh(
        IEnumerable<ManagementActionResponse> actions) =>
        actions.OrderBy(action => action.Priority == "Critical" ? 0 : 1)
            .ThenBy(action => action.DueAt is null)
            .ThenBy(action => action.DueAt)
            .ThenByDescending(action => action.Id)
            .ToArray();

    private static ManagementProjectResponse ToDashboardProject(ProjectContext project) =>
        new(
            project.Id,
            project.Code,
            project.Name,
            project.ProjectType,
            project.Status,
            project.ApprovalStatus,
            project.Department,
            project.ProgressPct,
            project.UpdatedAt);

    private static InstantReportProjectResponse ToInstantReportProject(ProjectContext project) =>
        new(
            project.Id,
            project.Code,
            project.Name,
            project.ProjectType,
            project.Status,
            project.ApprovalStatus,
            project.Department,
            project.ProgressPct,
            project.UpdatedAt);

    private static DateTimeOffset AsUtcOffset(DateTime value) =>
        new(DateTime.SpecifyKind(value, DateTimeKind.Utc));

    private sealed record ProjectContext(
        int Id,
        string Code,
        string Name,
        string ProjectType,
        string Status,
        string ApprovalStatus,
        string Department,
        int ProgressPct,
        string OwnerUid,
        DateTimeOffset UpdatedAt);

    private sealed class DashboardAggregate
    {
        public long ActionCount { get; set; }
        public long PendingAiProposalCount { get; set; }
        public long CriticalOrHighCount { get; set; }
        public long OverdueCount { get; set; }
        public long UpcomingCount { get; set; }
        public Dictionary<string, long> ActionStatusCounts { get; } = new(StringComparer.Ordinal);
        public List<ManagementActionResponse> CriticalAndHighActions { get; } = [];
        public List<ManagementActionResponse> OverdueActions { get; } = [];
        public List<ManagementActionResponse> UpcomingActions { get; } = [];
        public List<ManagementActivityResponse> RecentActivities { get; } = [];
    }

    private sealed record ProjectActionSummary(
        IReadOnlyDictionary<string, long> StatusCounts,
        long ActionCount,
        long PendingAiProposalCount,
        long CriticalOrHighCount,
        long OverdueCount);
}

internal sealed record ActionReviewStatusAggregate(
    string ReviewStatus,
    bool IsAiCandidate,
    string ActionStatus,
    long Count);

internal sealed record ActionReviewAggregation(
    IReadOnlyDictionary<string, long> ActionStatusCounts,
    long ActionCount,
    long PendingAiProposalCount);

internal static class ActionReviewStatusAggregation
{
    internal static ActionReviewAggregation Aggregate(
        IEnumerable<ActionReviewStatusAggregate> statusAggregates)
    {
        var actionStatusCounts = new Dictionary<string, long>(StringComparer.Ordinal);
        long actionCount = 0;
        long pendingAiProposalCount = 0;

        foreach (var item in statusAggregates)
        {
            if (item.IsAiCandidate && item.ReviewStatus == "PendingApproval")
                pendingAiProposalCount += item.Count;

            if (item.ReviewStatus is not ("NotRequired" or "Approved"))
                continue;

            actionCount += item.Count;
            actionStatusCounts[item.ActionStatus] =
                actionStatusCounts.GetValueOrDefault(item.ActionStatus) + item.Count;
        }

        return new ActionReviewAggregation(
            actionStatusCounts,
            actionCount,
            pendingAiProposalCount);
    }
}
