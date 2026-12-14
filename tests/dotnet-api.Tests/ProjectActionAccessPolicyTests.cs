using ProjectIntelligence.Api.Authorization;

namespace ProjectIntelligence.Api.Tests;

public sealed class ProjectActionAccessPolicyTests
{
    private static readonly Guid Actor = Guid.NewGuid();
    private static readonly Guid OtherUser = Guid.NewGuid();

    [Fact]
    public void IsProjectMemberRequiresAnIdentityAndActiveMembership()
    {
        Assert.False(ProjectActionAccessPolicy.IsProjectMember(Guid.Empty, true));
        Assert.False(ProjectActionAccessPolicy.IsProjectMember(Actor, false));
        Assert.True(ProjectActionAccessPolicy.IsProjectMember(Actor, true));
    }

    [Fact]
    public void ActionManagementRequiresActiveMembershipAndOwnershipRelationship()
    {
        Assert.False(ProjectActionAccessPolicy.CanManageAction(Actor, false, Actor, Actor, Actor));
        Assert.True(ProjectActionAccessPolicy.CanManageAction(Actor, true, Actor, OtherUser, OtherUser));
        Assert.True(ProjectActionAccessPolicy.CanManageAction(Actor, true, OtherUser, Actor, OtherUser));
        Assert.True(ProjectActionAccessPolicy.CanManageAction(Actor, true, OtherUser, OtherUser, Actor));
        Assert.False(ProjectActionAccessPolicy.CanManageAction(Actor, true, OtherUser, OtherUser, OtherUser));
    }

    [Fact]
    public void AiProposalReviewRequiresProjectManagerMembership()
    {
        Assert.True(ProjectActionAccessPolicy.CanReviewAiProposal(Actor, true, "ProjectManager"));
        Assert.False(ProjectActionAccessPolicy.CanReviewAiProposal(Actor, false, "ProjectManager"));
        Assert.False(ProjectActionAccessPolicy.CanReviewAiProposal(Actor, true, "ProjectMember"));
        Assert.False(ProjectActionAccessPolicy.CanReviewAiProposal(Actor, true, "SystemAdmin"));
    }
}
