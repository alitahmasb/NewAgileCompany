using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using ProjectIntelligence.Api.Contracts;
using ProjectIntelligence.Api.Services;

namespace ProjectIntelligence.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/v1/action-projects")]
public sealed class ActionProjectsController : ControllerBase
{
    private readonly IActionManagementService _service;

    public ActionProjectsController(IActionManagementService service)
    {
        _service = service;
    }

    /// <summary>Lists active projects where the authenticated user is an active member.</summary>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<ActionProjectResponse>), StatusCodes.Status200OK)]
    public async Task<IActionResult> ListProjects(CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        return Ok(await _service.ListProjectsAsync(actorUserId, ct));
    }

    /// <summary>Creates an operational project and adds its creator as ProjectManager.</summary>
    [HttpPost]
    [ProducesResponseType(typeof(ActionProjectResponse), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreateProject(
        [FromBody] CreateOperationalProjectRequest request,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();

        try
        {
            var project = await _service.CreateProjectAsync(actorUserId, request, ct);
            return project is null
                ? Unauthorized()
                : CreatedAtAction(nameof(GetProject), new { projectId = project.Id }, project);
        }
        catch (SqlException exception) when (exception.Number is 2601 or 2627)
        {
            return Conflict(new ProblemDetails
            {
                Status = StatusCodes.Status409Conflict,
                Title = "A project with this code already exists."
            });
        }
    }

    /// <summary>Returns a project only when the caller has active membership.</summary>
    [HttpGet("{projectId:int}")]
    [ProducesResponseType(typeof(ActionProjectResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetProject(int projectId, CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        var projects = await _service.ListProjectsAsync(actorUserId, ct);
        var project = projects.FirstOrDefault(item => item.Id == projectId);
        return project is null ? NotFound() : Ok(project);
    }

    /// <summary>Lists current and deactivated members visible to project members.</summary>
    [HttpGet("{projectId:int}/members")]
    public async Task<IActionResult> ListMembers(int projectId, CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        var members = await _service.ListMembersAsync(actorUserId, projectId, ct);
        return members is null ? NotFound() : Ok(members);
    }

    /// <summary>Lists accounts that only this project's owner may add.</summary>
    [HttpGet("{projectId:int}/eligible-users")]
    public async Task<IActionResult> ListEligibleUsers(int projectId, CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        var users = await _service.ListEligibleUsersAsync(actorUserId, projectId, ct);
        return users is null ? NotFound() : Ok(users);
    }

    /// <summary>Adds or reactivates an existing enabled account as a project member.</summary>
    [HttpPost("{projectId:int}/members")]
    [ProducesResponseType(typeof(ProjectMemberResponse), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> AddMember(
        int projectId,
        [FromBody] AddProjectMemberRequest request,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();

        try
        {
            var member = await _service.AddMemberAsync(actorUserId, projectId, request, ct);
            return member is null
                ? NotFound()
                : CreatedAtAction(nameof(ListMembers), new { projectId }, member);
        }
        catch (ArgumentException exception)
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = exception.Message });
        }
        catch (InvalidOperationException exception)
        {
            return Conflict(new ProblemDetails { Status = 409, Title = exception.Message });
        }
    }

    /// <summary>Deactivates a member and unassigns their open actions with history.</summary>
    [HttpDelete("{projectId:int}/members/{userId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> DeactivateMember(
        int projectId,
        Guid userId,
        [FromBody] DeactivateProjectMemberRequest request,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();

        try
        {
            var deactivated = await _service.DeactivateMemberAsync(
                actorUserId, projectId, userId, request.Reason, ct);
            return deactivated is null ? NotFound() : NoContent();
        }
        catch (InvalidOperationException exception)
        {
            return Conflict(new ProblemDetails { Status = 409, Title = exception.Message });
        }
    }

    /// <summary>Lists only actions in projects where the caller is an active member.</summary>
    [HttpGet("{projectId:int}/actions")]
    public async Task<IActionResult> ListProjectActions(
        int projectId,
        [FromQuery] Guid? assigneeUserId,
        [FromQuery] string[]? priority,
        [FromQuery] string? status,
        [FromQuery] DateTimeOffset? dueFrom,
        [FromQuery] DateTimeOffset? dueTo,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        if (!ActionFilterParser.TryParse(projectId, assigneeUserId, includeUnassigned: false, priority, status, dueFrom, dueTo, out var filters, out var error))
            return BadRequest(new ProblemDetails { Status = 400, Title = error });

        var items = await _service.ListActionsAsync(actorUserId, filters!, ct);
        return Ok(new { items, count = items.Count });
    }

    /// <summary>Creates a manual action in a project the caller can access.</summary>
    [HttpPost("{projectId:int}/actions")]
    [ProducesResponseType(typeof(ManagedActionResponse), StatusCodes.Status201Created)]
    public async Task<IActionResult> CreateManualAction(
        int projectId,
        [FromBody] CreateManualActionRequest request,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        try
        {
            var action = await _service.CreateManualActionAsync(actorUserId, projectId, request, ct);
            return action is null
                ? NotFound()
                : CreatedAtAction("GetAction", "Actions", new { actionId = action.Id }, action);
        }
        catch (ArgumentException exception)
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = exception.Message });
        }
    }

    /// <summary>Submits an evidence-backed AI proposal without assigning or activating it.</summary>
    [HttpPost("{projectId:int}/action-proposals")]
    [ProducesResponseType(typeof(ManagedActionResponse), StatusCodes.Status201Created)]
    public async Task<IActionResult> CreateAiProposal(
        int projectId,
        [FromBody] CreateAiActionProposalRequest request,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        try
        {
            var action = await _service.CreateAiProposalAsync(actorUserId, projectId, request, ct);
            return action is null
                ? NotFound()
                : CreatedAtAction("GetAction", "Actions", new { actionId = action.Id }, action);
        }
        catch (ArgumentException exception)
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = exception.Message });
        }
    }

    private bool TryGetActor(out Guid actorUserId)
    {
        var value = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.TryParse(value, out actorUserId);
    }

}
