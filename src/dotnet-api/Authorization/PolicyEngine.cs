using ProjectIntelligence.Api.Contracts;

namespace ProjectIntelligence.Api.Authorization;

public sealed record UserPrincipal(
    string Uid,
    string Email,
    string Role,
    string Department,
    string Organization
);

/// <summary>
/// Enforces RBAC + ABAC policy checks (ADR-009, SEC-004) BEFORE retrieval or LLM calls:
/// Authorization First -> Retrieval Second -> LLM Third.
/// Fails closed if caller identity or resource metadata is missing.
/// SystemAdmin does NOT implicitly gain read access to confidential project content.
/// </summary>
public interface IAuthorizationPolicyEngine
{
    bool CanAccessScope(
        UserPrincipal actor,
        AccessScope resourceScope,
        string resourceOwnerUid,
        string resourceDepartment,
        bool isProjectMember
    );
}

public sealed class AuthorizationPolicyEngine : IAuthorizationPolicyEngine
{
    public bool CanAccessScope(
        UserPrincipal actor,
        AccessScope resourceScope,
        string resourceOwnerUid,
        string resourceDepartment,
        bool isProjectMember)
    {
        if (string.IsNullOrWhiteSpace(actor.Uid))
            return false; // Fail closed

        return resourceScope switch
        {
            AccessScope.Personal => string.Equals(actor.Uid, resourceOwnerUid, StringComparison.Ordinal),
            AccessScope.Project => isProjectMember || string.Equals(actor.Uid, resourceOwnerUid, StringComparison.Ordinal),
            AccessScope.Department => string.Equals(actor.Department, resourceDepartment, StringComparison.OrdinalIgnoreCase)
                && actor.Role is "DepartmentManager" or "Executive",
            AccessScope.Organization => actor.Role == "Executive",
            AccessScope.System => actor.Role == "SystemAdmin",
            _ => false
        };
    }
}
