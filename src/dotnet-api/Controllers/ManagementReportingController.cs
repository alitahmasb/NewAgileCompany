using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ProjectIntelligence.Api.Authorization;
using ProjectIntelligence.Api.Contracts;
using ProjectIntelligence.Api.Services;

namespace ProjectIntelligence.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/v1")]
public sealed class ManagementReportingController : ControllerBase
{
    private readonly IManagementReportingService _reportingService;

    public ManagementReportingController(IManagementReportingService reportingService)
    {
        _reportingService = reportingService;
    }

    /// <summary>Returns server-aggregated dashboard metrics for currently authorized project memberships.</summary>
    [HttpGet("management-dashboard")]
    [ProducesResponseType(typeof(ManagementDashboardResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<ManagementDashboardResponse>> GetDashboard(
        CancellationToken cancellationToken)
    {
        if (!TryResolveActor(out var actor))
            return Unauthorized();

        return Ok(await _reportingService.GetDashboardAsync(actor, cancellationToken));
    }

    /// <summary>Builds an on-demand printable report from authorized SQL Server project and action records.</summary>
    [HttpGet("projects/{projectId:int}/instant-report")]
    [ProducesResponseType(typeof(InstantProjectReportResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<InstantProjectReportResponse>> GetInstantProjectReport(
        int projectId,
        CancellationToken cancellationToken)
    {
        if (!TryResolveActor(out var actor))
            return Unauthorized();

        var report = await _reportingService.GetInstantProjectReportAsync(
            actor,
            projectId,
            cancellationToken);
        return report is null ? NotFound() : Ok(report);
    }

    private bool TryResolveActor(out UserPrincipal actor)
    {
        var uid = User.FindFirstValue(ClaimTypes.NameIdentifier) ??
                  User.FindFirst("sub")?.Value ??
                  User.FindFirst("user_id")?.Value ??
                  string.Empty;
        if (string.IsNullOrWhiteSpace(uid) || !Guid.TryParse(uid, out _))
        {
            actor = new UserPrincipal(string.Empty, string.Empty, string.Empty, string.Empty, string.Empty);
            return false;
        }

        actor = new UserPrincipal(
            uid,
            User.FindFirst("email")?.Value ?? string.Empty,
            User.FindFirst("role")?.Value ?? string.Empty,
            User.FindFirst("department")?.Value ?? string.Empty,
            User.FindFirst("organization")?.Value ?? string.Empty);
        return true;
    }
}
