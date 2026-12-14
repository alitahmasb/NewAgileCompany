using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using ProjectIntelligence.Api.Contracts;
using ProjectIntelligence.Api.Services;

namespace ProjectIntelligence.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/v1/actions")]
public sealed class ActionsController : ControllerBase
{
    private readonly IActionManagementService _service;

    public ActionsController(IActionManagementService service)
    {
        _service = service;
    }

    /// <summary>Lists actions visible through the caller's active project memberships.</summary>
    [HttpGet]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<IActionResult> List(
        [FromQuery] int? projectId,
        [FromQuery] Guid? assigneeUserId,
        [FromQuery] bool includeUnassigned,
        [FromQuery] string[]? priority,
        [FromQuery] string? status,
        [FromQuery] DateTimeOffset? dueFrom,
        [FromQuery] DateTimeOffset? dueTo,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        if (assigneeUserId.HasValue && includeUnassigned)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Choose an assignee or unassigned actions, not both." });
        if (!ActionFilterParser.TryParse(
                projectId, assigneeUserId, includeUnassigned, priority, status, dueFrom, dueTo,
                out var filters, out var error))
            return BadRequest(new ProblemDetails { Status = 400, Title = error });

        var items = await _service.ListActionsAsync(actorUserId, filters!, ct);
        return Ok(new { items, count = items.Count });
    }

    /// <summary>Returns summary counts using the same project, owner, priority and due-date filters.</summary>
    [HttpGet("summary")]
    [ProducesResponseType(typeof(ActionSummaryResponse), StatusCodes.Status200OK)]
    public async Task<IActionResult> Summary(
        [FromQuery] int? projectId,
        [FromQuery] Guid? assigneeUserId,
        [FromQuery] bool includeUnassigned,
        [FromQuery] string[]? priority,
        [FromQuery] DateTimeOffset? dueFrom,
        [FromQuery] DateTimeOffset? dueTo,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        if (assigneeUserId.HasValue && includeUnassigned)
            return BadRequest(new ProblemDetails { Status = 400, Title = "Choose an assignee or unassigned actions, not both." });
        if (!ActionFilterParser.TryParse(
                projectId, assigneeUserId, includeUnassigned, priority, null, dueFrom, dueTo,
                out var filters, out var error))
            return BadRequest(new ProblemDetails { Status = 400, Title = error });
        return Ok(await _service.GetSummaryAsync(actorUserId, filters!, ct));
    }

    /// <summary>Returns an action only to an active member of its project.</summary>
    [HttpGet("{actionId:int}")]
    [ProducesResponseType(typeof(ManagedActionResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetAction(int actionId, CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        var action = await _service.GetActionAsync(actorUserId, actionId, ct);
        return action is null ? NotFound() : Ok(action);
    }

    /// <summary>Edits a manual action and records changes to its audit history.</summary>
    [HttpPut("{actionId:int}")]
    [ProducesResponseType(typeof(ManagedActionResponse), StatusCodes.Status200OK)]
    public async Task<IActionResult> UpdateManualAction(
        int actionId,
        [FromBody] UpdateManualActionRequest request,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        try
        {
            var action = await _service.UpdateManualActionAsync(actorUserId, actionId, request, ct);
            return action is null ? NotFound() : Ok(action);
        }
        catch (ArgumentException exception)
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = exception.Message });
        }
    }

    /// <summary>Edits a pending AI proposal without assigning or approving it.</summary>
    [HttpPatch("{actionId:int}/proposal")]
    [ProducesResponseType(typeof(ManagedActionResponse), StatusCodes.Status200OK)]
    public async Task<IActionResult> UpdateProposal(
        int actionId,
        [FromBody] UpdateAiActionProposalRequest request,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        try
        {
            var action = await _service.UpdateAiProposalAsync(actorUserId, actionId, request, ct);
            return action is null ? NotFound() : Ok(action);
        }
        catch (ArgumentException exception)
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = exception.Message });
        }
    }

    /// <summary>Approves a pending proposal and assigns it to an active project member.</summary>
    [HttpPost("{actionId:int}/approve")]
    [ProducesResponseType(typeof(ManagedActionResponse), StatusCodes.Status200OK)]
    public async Task<IActionResult> ApproveProposal(
        int actionId,
        [FromBody] ApproveAiActionRequest request,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        try
        {
            var action = await _service.ApproveAiProposalAsync(actorUserId, actionId, request, ct);
            return action is null ? NotFound() : Ok(action);
        }
        catch (ArgumentException exception)
        {
            return BadRequest(new ProblemDetails { Status = 400, Title = exception.Message });
        }
    }

    /// <summary>Rejects a pending proposal without deleting its source evidence.</summary>
    [HttpPost("{actionId:int}/reject")]
    [ProducesResponseType(typeof(ManagedActionResponse), StatusCodes.Status200OK)]
    public async Task<IActionResult> RejectProposal(
        int actionId,
        [FromBody] RejectAiActionRequest request,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        var action = await _service.RejectAiProposalAsync(actorUserId, actionId, request, ct);
        return action is null ? NotFound() : Ok(action);
    }

    /// <summary>Adds a follow-up note to an action's audit trail.</summary>
    [HttpPost("{actionId:int}/follow-ups")]
    [ProducesResponseType(typeof(ActionHistoryResponse), StatusCodes.Status201Created)]
    public async Task<IActionResult> AddFollowUp(
        int actionId,
        [FromBody] AddActionFollowUpRequest request,
        CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        var history = await _service.AddFollowUpAsync(actorUserId, actionId, request, ct);
        return history is null
            ? NotFound()
            : CreatedAtAction(nameof(GetHistory), new { actionId }, history);
    }

    /// <summary>Returns status, ownership, priority and review history to project members.</summary>
    [HttpGet("{actionId:int}/history")]
    [ProducesResponseType(typeof(IReadOnlyList<ActionHistoryResponse>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetHistory(int actionId, CancellationToken ct)
    {
        if (!TryGetActor(out var actorUserId))
            return Unauthorized();
        var history = await _service.GetHistoryAsync(actorUserId, actionId, ct);
        return history is null ? NotFound() : Ok(history);
    }

    private bool TryGetActor(out Guid actorUserId)
    {
        var value = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return Guid.TryParse(value, out actorUserId);
    }
}
