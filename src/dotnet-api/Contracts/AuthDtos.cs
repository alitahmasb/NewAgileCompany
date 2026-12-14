using System.ComponentModel.DataAnnotations;

namespace ProjectIntelligence.Api.Contracts;

public sealed record LocalLoginRequest(
    [param: Required, StringLength(256)] string Username,
    [param: Required, StringLength(256)] string Password
);

public sealed record AuthenticatedUserDto(
    string Id,
    string Uid,
    string Username,
    string Email,
    string DisplayName,
    string Role,
    string Department,
    string Organization
);

public sealed record AuthenticatedSessionDto(
    AuthenticatedUserDto User,
    AuthenticatedCapabilitiesDto Capabilities
);

public sealed record AuthenticatedCapabilitiesDto(bool CanReviewProjects);

public sealed record CsrfTokenDto(string RequestToken);
