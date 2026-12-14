using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace ProjectIntelligence.Api.Contracts;

/// <summary>Creates an operational project for action tracking.</summary>
public sealed record CreateOperationalProjectRequest
{
    [Required, StringLength(64, MinimumLength = 1)]
    public required string Code { get; init; }

    [Required, StringLength(256, MinimumLength = 1)]
    public required string Name { get; init; }

    [Required]
    [JsonConverter(typeof(JsonStringEnumConverter))]
    public required ProjectType ProjectType { get; init; }
}

/// <summary>Project available to the authenticated user for action tracking.</summary>
public sealed record ActionProjectResponse(
    int Id,
    string Code,
    string Name,
    string ProjectType,
    string Status,
    Guid OwnerUserId,
    string OwnerDisplayName,
    string CurrentUserRole,
    DateTimeOffset CreatedAt);

/// <summary>Adds or reactivates a project member without changing their account role.</summary>
public sealed record AddProjectMemberRequest
{
    [Required]
    public required Guid UserId { get; init; }

    [Required, RegularExpression("^(ProjectManager|ProjectMember|ITExpert|RequesterExpert)$")]
    public string RoleCode { get; init; } = "ProjectMember";

    [StringLength(1000)]
    public string? Note { get; init; }
}

/// <summary>Project membership and the account's display identity.</summary>
public sealed record ProjectMemberResponse(
    Guid UserId,
    string UserName,
    string DisplayName,
    string RoleCode,
    bool IsActive,
    DateTimeOffset AddedAt);

/// <summary>Account eligible to be added to a project by its owner.</summary>
public sealed record EligibleProjectUserResponse(Guid UserId, string UserName, string DisplayName);

/// <summary>Deactivates a member while retaining membership and assignment history.</summary>
public sealed record DeactivateProjectMemberRequest
{
    [StringLength(1000)]
    public string? Reason { get; init; }
}

/// <summary>Creates a human-authored project action.</summary>
public sealed record CreateManualActionRequest
{
    [Required, StringLength(256, MinimumLength = 1)]
    public required string Title { get; init; }

    [StringLength(8000)]
    public string? Description { get; init; }

    [Required, RegularExpression("^(Critical|High|Medium|Low)$")]
    public string Priority { get; init; } = "Medium";

    public Guid? AssigneeUserId { get; init; }
    public DateTimeOffset? DueAt { get; init; }
}

/// <summary>Stores an extracted action as an unassigned candidate for human review.</summary>
public sealed record CreateAiActionProposalRequest
{
    [Required, StringLength(256, MinimumLength = 1)]
    public required string Title { get; init; }

    [StringLength(8000)]
    public string? Description { get; init; }

    [Required, RegularExpression("^(Email|Meeting|Contract|Document)$")]
    public required string SourceType { get; init; }

    [Required, StringLength(1024, MinimumLength = 1)]
    public required string SourceReference { get; init; }

    [Required, StringLength(12000, MinimumLength = 1)]
    public required string EvidenceText { get; init; }

    [Range(typeof(decimal), "0", "1")]
    public required decimal Confidence { get; init; }

    [Required, RegularExpression("^(Critical|High|Medium|Low)$")]
    public string Priority { get; init; } = "Medium";
}

/// <summary>Edits a pending AI proposal without approving or assigning it.</summary>
public sealed record UpdateAiActionProposalRequest
{
    [Required, StringLength(256, MinimumLength = 1)]
    public required string Title { get; init; }

    [StringLength(8000)]
    public string? Description { get; init; }

    [Required, RegularExpression("^(Email|Meeting|Contract|Document)$")]
    public required string SourceType { get; init; }

    [Required, StringLength(1024, MinimumLength = 1)]
    public required string SourceReference { get; init; }

    [Required, StringLength(12000, MinimumLength = 1)]
    public required string EvidenceText { get; init; }

    [Range(typeof(decimal), "0", "1")]
    public required decimal Confidence { get; init; }

    [Required, RegularExpression("^(Critical|High|Medium|Low)$")]
    public required string Priority { get; init; }
}

/// <summary>Edits a manual action's title, description, priority, owner, or due date.</summary>
public sealed record UpdateManualActionRequest
{
    [Required, StringLength(256, MinimumLength = 1)]
    public required string Title { get; init; }

    [StringLength(8000)]
    public string? Description { get; init; }

    [Required, RegularExpression("^(Critical|High|Medium|Low)$")]
    public required string Priority { get; init; }

    public Guid? AssigneeUserId { get; init; }
    public DateTimeOffset? DueAt { get; init; }
}

/// <summary>Approves a candidate and assigns it as an actionable commitment.</summary>
public sealed record ApproveAiActionRequest
{
    [Required]
    public required Guid AssigneeUserId { get; init; }

    public DateTimeOffset? DueAt { get; init; }

    [StringLength(2000)]
    public string? Note { get; init; }
}

/// <summary>Rejects a pending AI proposal without deleting its provenance.</summary>
public sealed record RejectAiActionRequest
{
    [StringLength(2000)]
    public string? Note { get; init; }
}

/// <summary>Changes an action's canonical lifecycle status.</summary>
public sealed record ChangeActionStatusRequest
{
    [Required, RegularExpression("^(Open|InProgress|Blocked|Delayed|Completed|Cancelled)$")]
    public required string Status { get; init; }

    [StringLength(2000)]
    public string? Note { get; init; }
}

/// <summary>Adds a follow-up note to an action's immutable history.</summary>
public sealed record AddActionFollowUpRequest
{
    [Required, StringLength(2000, MinimumLength = 1)]
    public required string Note { get; init; }
}

/// <summary>Action list item with source evidence and human-review state.</summary>
public sealed record ManagedActionResponse(
    int Id,
    int ProjectId,
    string ProjectName,
    string Title,
    string Description,
    string Status,
    string Priority,
    Guid? AssigneeUserId,
    string AssigneeDisplayName,
    DateTimeOffset? DueAt,
    string SourceType,
    string SourceReference,
    string EvidenceText,
    decimal? Confidence,
    bool IsAiProposal,
    string ReviewStatus,
    Guid CreatedByUserId,
    Guid? ReviewedByUserId,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    bool IsOverdue);

/// <summary>Filtered action counts for the worklist summary cards.</summary>
public sealed record ActionSummaryResponse(
    int Total,
    int New,
    int PendingApproval,
    int InProgress,
    int Overdue,
    int Completed);

/// <summary>One auditable project-action lifecycle or assignment event.</summary>
public sealed record ActionHistoryResponse(
    long Id,
    string EventType,
    Guid ActorUserId,
    string ActorDisplayName,
    string? PreviousStatus,
    string? NewStatus,
    string? PreviousPriority,
    string? NewPriority,
    Guid? PreviousAssigneeUserId,
    Guid? NewAssigneeUserId,
    string? PreviousReviewStatus,
    string? NewReviewStatus,
    string? PreviousTitle,
    string? NewTitle,
    string Note,
    DateTimeOffset OccurredAt);
