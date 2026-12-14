using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using ProjectIntelligence.Api.Authorization;
using ProjectIntelligence.Api.Contracts;
using ProjectIntelligence.Api.Controllers;
using ProjectIntelligence.Api.Services;

namespace ProjectIntelligence.Api.Tests;

public sealed class ManagementReportingControllerTests
{
    [Fact]
    public async Task GetDashboardRejectsAnInvalidActorIdentity()
    {
        var service = new StubManagementReportingService();
        var controller = new ManagementReportingController(service);
        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext()
        };

        var result = await controller.GetDashboard(CancellationToken.None);

        Assert.IsType<UnauthorizedResult>(result.Result);
        Assert.False(service.DashboardWasRequested);
    }

    [Fact]
    public async Task GetInstantProjectReportConcealsProjectsNotReturnedByAuthorization()
    {
        var service = new StubManagementReportingService();
        var controller = CreateController(service, Guid.NewGuid().ToString());

        var result = await controller.GetInstantProjectReport(
            42,
            CancellationToken.None);

        Assert.IsType<NotFoundResult>(result.Result);
        Assert.Equal(42, service.LastProjectId);
    }

    private static ManagementReportingController CreateController(
        StubManagementReportingService service,
        string actorUid)
    {
        var controller = new ManagementReportingController(service);
        var identity = new ClaimsIdentity(
            [new Claim(ClaimTypes.NameIdentifier, actorUid)],
            authenticationType: "test");
        controller.ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(identity)
            }
        };
        return controller;
    }

    private sealed class StubManagementReportingService : IManagementReportingService
    {
        public bool DashboardWasRequested { get; private set; }

        public int? LastProjectId { get; private set; }

        public Task<ManagementDashboardResponse> GetDashboardAsync(
            UserPrincipal actor,
            CancellationToken cancellationToken)
        {
            DashboardWasRequested = true;
            return Task.FromResult(new ManagementDashboardResponse(
                DateTimeOffset.UnixEpoch,
                0,
                0,
                0,
                0,
                0,
                0,
                [],
                [],
                [],
                [],
                [],
                [],
                []));
        }

        public Task<InstantProjectReportResponse?> GetInstantProjectReportAsync(
            UserPrincipal actor,
            int projectId,
            CancellationToken cancellationToken)
        {
            LastProjectId = projectId;
            return Task.FromResult<InstantProjectReportResponse?>(null);
        }
    }
}
