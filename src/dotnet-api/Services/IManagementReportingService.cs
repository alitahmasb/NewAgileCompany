using ProjectIntelligence.Api.Authorization;
using ProjectIntelligence.Api.Contracts;

namespace ProjectIntelligence.Api.Services;

public interface IManagementReportingService
{
    Task<ManagementDashboardResponse> GetDashboardAsync(
        UserPrincipal actor,
        CancellationToken cancellationToken);

    Task<InstantProjectReportResponse?> GetInstantProjectReportAsync(
        UserPrincipal actor,
        int projectId,
        CancellationToken cancellationToken);
}
