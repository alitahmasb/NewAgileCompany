using ProjectIntelligence.Api.Contracts;

namespace ProjectIntelligence.Api.Services;

public sealed record ActionFilters(
    int? ProjectId,
    Guid? AssigneeUserId,
    bool IncludeUnassigned,
    string[] Priorities,
    string? Status,
    DateTimeOffset? DueFrom,
    DateTimeOffset? DueTo);

public interface IActionManagementService
{
    Task<IReadOnlyList<ActionProjectResponse>> ListProjectsAsync(Guid actorUserId, CancellationToken ct);
    Task<ActionProjectResponse?> CreateProjectAsync(Guid actorUserId, CreateOperationalProjectRequest request, CancellationToken ct);
    Task<IReadOnlyList<ProjectMemberResponse>?> ListMembersAsync(Guid actorUserId, int projectId, CancellationToken ct);
    Task<IReadOnlyList<EligibleProjectUserResponse>?> ListEligibleUsersAsync(Guid actorUserId, int projectId, CancellationToken ct);
    Task<ProjectMemberResponse?> AddMemberAsync(Guid actorUserId, int projectId, AddProjectMemberRequest request, CancellationToken ct);
    Task<bool?> DeactivateMemberAsync(Guid actorUserId, int projectId, Guid userId, string? reason, CancellationToken ct);

    Task<IReadOnlyList<ManagedActionResponse>> ListActionsAsync(Guid actorUserId, ActionFilters filters, CancellationToken ct);
    Task<ActionSummaryResponse> GetSummaryAsync(Guid actorUserId, ActionFilters filters, CancellationToken ct);
    Task<ManagedActionResponse?> GetActionAsync(Guid actorUserId, int actionId, CancellationToken ct);
    Task<ManagedActionResponse?> CreateManualActionAsync(Guid actorUserId, int projectId, CreateManualActionRequest request, CancellationToken ct);
    Task<ManagedActionResponse?> CreateAiProposalAsync(Guid actorUserId, int projectId, CreateAiActionProposalRequest request, CancellationToken ct);
    Task<ManagedActionResponse?> UpdateManualActionAsync(Guid actorUserId, int actionId, UpdateManualActionRequest request, CancellationToken ct);
    Task<ManagedActionResponse?> UpdateAiProposalAsync(Guid actorUserId, int actionId, UpdateAiActionProposalRequest request, CancellationToken ct);
    Task<ManagedActionResponse?> ApproveAiProposalAsync(Guid actorUserId, int actionId, ApproveAiActionRequest request, CancellationToken ct);
    Task<ManagedActionResponse?> RejectAiProposalAsync(Guid actorUserId, int actionId, RejectAiActionRequest request, CancellationToken ct);
    Task<ManagedActionResponse?> ChangeStatusAsync(Guid actorUserId, int actionId, ChangeActionStatusRequest request, CancellationToken ct);
    Task<ActionHistoryResponse?> AddFollowUpAsync(Guid actorUserId, int actionId, AddActionFollowUpRequest request, CancellationToken ct);
    Task<IReadOnlyList<ActionHistoryResponse>?> GetHistoryAsync(Guid actorUserId, int actionId, CancellationToken ct);
}
