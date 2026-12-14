namespace ProjectIntelligence.Api.Contracts;

/// <summary>Count for one persisted project or action status.</summary>
public sealed record ReportingStatusCountResponse(string Status, long Count);

/// <summary>Project metadata visible to the authenticated management dashboard user.</summary>
public sealed record ManagementProjectResponse(
    int Id,
    string Code,
    string Name,
    string ProjectType,
    string Status,
    string ApprovalStatus,
    string Department,
    int ProgressPct,
    DateTimeOffset UpdatedAt);

/// <summary>An authorized, committed action highlighted by the management dashboard.</summary>
public sealed record ManagementActionResponse(
    int Id,
    int ProjectId,
    string ProjectCode,
    string ProjectName,
    string Title,
    string Status,
    string Priority,
    string OwnerName,
    string Department,
    DateTimeOffset? DueAt,
    string SourceType,
    string SourceReference);

/// <summary>A recent action-history event from an authorized project.</summary>
public sealed record ManagementActivityResponse(
    long Id,
    int ProjectId,
    string ProjectName,
    int ActionId,
    string ActionTitle,
    string EventType,
    string ActorDisplayName,
    DateTimeOffset OccurredAt);

/// <summary>Aggregated management metrics and bounded detail lists for authorized projects.</summary>
public sealed record ManagementDashboardResponse(
    DateTimeOffset AsOf,
    int ProjectCount,
    long ActionCount,
    long PendingAiProposalCount,
    long CriticalOrHighCount,
    long OverdueCount,
    long UpcomingCount,
    IReadOnlyList<ReportingStatusCountResponse> ProjectStatuses,
    IReadOnlyList<ReportingStatusCountResponse> ActionStatuses,
    IReadOnlyList<ManagementProjectResponse> Projects,
    IReadOnlyList<ManagementActionResponse> CriticalAndHighActions,
    IReadOnlyList<ManagementActionResponse> OverdueActions,
    IReadOnlyList<ManagementActionResponse> UpcomingActions,
    IReadOnlyList<ManagementActivityResponse> RecentActivities);

/// <summary>Authorized project information included in an instant report.</summary>
public sealed record InstantReportProjectResponse(
    int Id,
    string Code,
    string Name,
    string ProjectType,
    string Status,
    string ApprovalStatus,
    string Department,
    int ProgressPct,
    DateTimeOffset UpdatedAt);

/// <summary>A committed action and its persisted completion, ownership and source data.</summary>
public sealed record InstantReportActionResponse(
    int Id,
    string Title,
    string Description,
    string Status,
    string Priority,
    string OwnerName,
    string Department,
    DateTimeOffset? DueAt,
    DateTimeOffset? CompletedAt,
    DateTimeOffset CreatedAt,
    string SourceType,
    string SourceReference,
    bool IsOverdue);

/// <summary>A persisted action history event or follow-up.</summary>
public sealed record InstantReportHistoryResponse(
    long Id,
    int ActionId,
    string ActionTitle,
    string EventType,
    string ActorDisplayName,
    string Note,
    DateTimeOffset OccurredAt);

/// <summary>Availability and record count for one report source section.</summary>
public sealed record InstantReportSectionCoverageResponse(
    string Section,
    bool Available,
    long? RecordCount);

/// <summary>On-demand project report assembled from currently authorized SQL Server records.</summary>
public sealed record InstantProjectReportResponse(
    DateTimeOffset GeneratedAt,
    InstantReportProjectResponse Project,
    long ActionCount,
    long CompletedActionCount,
    long OpenActionCount,
    long OverdueActionCount,
    long CriticalOrHighActionCount,
    long PendingAiProposalCount,
    IReadOnlyList<ReportingStatusCountResponse> ActionStatuses,
    IReadOnlyList<InstantReportActionResponse> Actions,
    IReadOnlyList<InstantReportHistoryResponse> History,
    IReadOnlyList<InstantReportSectionCoverageResponse> Coverage);
