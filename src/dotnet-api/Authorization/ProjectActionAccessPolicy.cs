namespace ProjectIntelligence.Api.Authorization;

public static class ProjectActionAccessPolicy
{
    public static bool IsProjectMember(Guid actorUserId, bool hasActiveMembership) =>
        actorUserId != Guid.Empty && hasActiveMembership;

    public static bool CanManageAction(
        Guid actorUserId,
        bool hasActiveMembership,
        Guid projectOwnerUserId,
        Guid creatorUserId,
        Guid? assigneeUserId) =>
        IsProjectMember(actorUserId, hasActiveMembership) &&
        (actorUserId == projectOwnerUserId ||
         actorUserId == creatorUserId ||
         actorUserId == assigneeUserId);

    public static bool CanReviewAiProposal(
        Guid actorUserId,
        bool hasActiveMembership,
        string membershipRole) =>
        IsProjectMember(actorUserId, hasActiveMembership) &&
        string.Equals(membershipRole, "ProjectManager", StringComparison.Ordinal);
}
