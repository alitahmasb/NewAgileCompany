using System.Data;
using System.Text;
using Microsoft.Data.SqlClient;
using ProjectIntelligence.Api.Authorization;
using ProjectIntelligence.Api.Contracts;

namespace ProjectIntelligence.Api.Services;

public sealed partial class ActionManagementService
{
    private const string ActionSelect =
        """
        SELECT a.id, a.project_id, p.name, a.title, a.description, a.status, a.priority,
               a.assigned_to_user_id, COALESCE(assignee.DisplayName, N''), a.due_date,
               a.source_type, a.source_reference, a.evidence_text, a.confidence,
               a.is_ai_candidate, a.review_status, a.created_by_user_id, a.reviewed_by_user_id,
               a.created_at, a.updated_at
        FROM dbo.actions a
        JOIN dbo.projects p ON p.id = a.project_id
        LEFT JOIN dbo.AppUsers assignee ON assignee.Id = a.assigned_to_user_id
        """;

    public async Task<IReadOnlyList<ManagedActionResponse>> ListActionsAsync(
        Guid actorUserId,
        ActionFilters filters,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        using var command = BuildActionQuery(
            connection,
            ActionSelect + "\n" + """
            WHERE EXISTS (
                SELECT 1 FROM dbo.project_members member
                WHERE member.project_id = a.project_id
                  AND member.user_id = @ActorUserId
                  AND member.is_active = 1
            )
            """,
            actorUserId,
            filters,
            includeStatus: true);
        command.CommandText += " ORDER BY CASE a.priority WHEN N'Critical' THEN 0 WHEN N'High' THEN 1 WHEN N'Medium' THEN 2 ELSE 3 END, a.due_date, a.id DESC;";

        var actions = new List<ManagedActionResponse>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
            actions.Add(ReadAction(reader));
        return actions;
    }

    public async Task<ActionSummaryResponse> GetSummaryAsync(
        Guid actorUserId,
        ActionFilters filters,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        using var command = BuildActionQuery(
            connection,
            """
            SELECT COUNT_BIG(*) AS total,
                   SUM(CASE WHEN a.review_status IN (N'NotRequired', N'Approved')
                                 AND a.status = N'Open' THEN 1 ELSE 0 END) AS new_count,
                   SUM(CASE WHEN a.review_status = N'PendingApproval' THEN 1 ELSE 0 END) AS pending_count,
                   SUM(CASE WHEN a.review_status IN (N'NotRequired', N'Approved')
                                 AND a.status = N'InProgress' THEN 1 ELSE 0 END) AS in_progress_count,
                   SUM(CASE WHEN a.review_status IN (N'NotRequired', N'Approved')
                                 AND a.due_date < SYSUTCDATETIME()
                                 AND a.status NOT IN (N'Completed', N'Cancelled') THEN 1 ELSE 0 END) AS overdue_count,
                   SUM(CASE WHEN a.review_status IN (N'NotRequired', N'Approved')
                                 AND a.status = N'Completed' THEN 1 ELSE 0 END) AS completed_count
            FROM dbo.actions a
            WHERE EXISTS (
                SELECT 1 FROM dbo.project_members member
                WHERE member.project_id = a.project_id
                  AND member.user_id = @ActorUserId
                  AND member.is_active = 1
            )
            """,
            actorUserId,
            filters,
            includeStatus: false);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct))
            return new ActionSummaryResponse(0, 0, 0, 0, 0, 0);

        return new ActionSummaryResponse(
            ReadCount(reader, 0),
            ReadCount(reader, 1),
            ReadCount(reader, 2),
            ReadCount(reader, 3),
            ReadCount(reader, 4),
            ReadCount(reader, 5));
    }

    public async Task<ManagedActionResponse?> GetActionAsync(
        Guid actorUserId,
        int actionId,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var command = new SqlCommand(
            ActionSelect + "\n" + """
            WHERE a.id = @ActionId
              AND EXISTS (
                  SELECT 1 FROM dbo.project_members member
                  WHERE member.project_id = a.project_id
                    AND member.user_id = @ActorUserId
                    AND member.is_active = 1
              );
            """,
            connection);
        command.Parameters.Add("@ActionId", SqlDbType.Int).Value = actionId;
        command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? ReadAction(reader) : null;
    }

    public async Task<ManagedActionResponse?> CreateManualActionAsync(
        Guid actorUserId,
        int projectId,
        CreateManualActionRequest request,
        CancellationToken ct)
    {
        ValidatePriority(request.Priority);
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, ct);

        if (!await HasProjectAccessAsync(connection, transaction, actorUserId, projectId, ct))
            return null;

        var assigneeName = string.Empty;
        if (request.AssigneeUserId is { } assigneeId)
        {
            assigneeName = await GetActiveMemberDisplayNameAsync(
                connection, transaction, projectId, assigneeId, ct)
                ?? throw new ArgumentException("The assignee must be an enabled member of this project.");
        }

        int actionId;
        DateTime createdAt;
        await using (var command = new SqlCommand(
            """
            INSERT dbo.actions
                (project_id, title, description, status, priority, assigned_to_user_id, owner_name,
                 due_date, source_type, created_by_user_id)
            OUTPUT INSERTED.id, INSERTED.created_at
            VALUES
                (@ProjectId, @Title, @Description, N'Open', @Priority, @AssigneeUserId, @OwnerName,
                 @DueDate, N'Manual', @ActorUserId);
            """,
            connection,
            transaction))
        {
            AddActionCreateParameters(
                command, actorUserId, projectId, request.Title, request.Description,
                request.Priority, request.AssigneeUserId, assigneeName, request.DueAt);
            await using var reader = await command.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct))
                throw new InvalidOperationException("The action insert did not return its generated key.");
            actionId = reader.GetInt32(0);
            createdAt = reader.GetDateTime(1);
        }

        await InsertHistoryAsync(connection, transaction, new ActionHistoryEntry(
            actionId, actorUserId, "Created", NewStatus: "Open", NewPriority: request.Priority,
            NewAssigneeUserId: request.AssigneeUserId, NewTitle: request.Title.Trim(),
            NewDescription: request.Description?.Trim() ?? string.Empty), ct);
        await transaction.CommitAsync(ct);
        return await GetActionAsync(actorUserId, actionId, ct);
    }

    public async Task<ManagedActionResponse?> CreateAiProposalAsync(
        Guid actorUserId,
        int projectId,
        CreateAiActionProposalRequest request,
        CancellationToken ct)
    {
        ValidatePriority(request.Priority);
        ValidateSourceType(request.SourceType, allowManual: false);
        if (request.Confidence is < 0 or > 1)
            throw new ArgumentException("Confidence must be between 0 and 1.");

        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, ct);
        if (!await HasProjectAccessAsync(connection, transaction, actorUserId, projectId, ct))
            return null;

        int actionId;
        await using (var command = new SqlCommand(
            """
            INSERT dbo.actions
                (project_id, title, description, status, priority, source_type, source_reference,
                 evidence_text, confidence, is_ai_candidate, review_status, created_by_user_id)
            OUTPUT INSERTED.id
            VALUES
                (@ProjectId, @Title, @Description, N'Open', @Priority, @SourceType, @SourceReference,
                 @EvidenceText, @Confidence, 1, N'PendingApproval', @ActorUserId);
            """,
            connection,
            transaction))
        {
            command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
            command.Parameters.Add("@Title", SqlDbType.NVarChar, 256).Value = request.Title.Trim();
            command.Parameters.Add("@Description", SqlDbType.NVarChar, -1).Value = request.Description?.Trim() ?? string.Empty;
            command.Parameters.Add("@Priority", SqlDbType.NVarChar, 16).Value = request.Priority;
            command.Parameters.Add("@SourceType", SqlDbType.NVarChar, 32).Value = request.SourceType;
            command.Parameters.Add("@SourceReference", SqlDbType.NVarChar, 1024).Value = request.SourceReference.Trim();
            command.Parameters.Add("@EvidenceText", SqlDbType.NVarChar, -1).Value = request.EvidenceText.Trim();
            var confidence = command.Parameters.Add("@Confidence", SqlDbType.Decimal);
            confidence.Precision = 5;
            confidence.Scale = 4;
            confidence.Value = request.Confidence;
            command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
            actionId = Convert.ToInt32(await command.ExecuteScalarAsync(ct));
        }

        await InsertHistoryAsync(connection, transaction, new ActionHistoryEntry(
            actionId, actorUserId, "ProposalCreated", NewStatus: "Open",
            NewPriority: request.Priority, NewReviewStatus: "PendingApproval",
            NewTitle: request.Title.Trim(), NewDescription: request.Description?.Trim() ?? string.Empty,
            NewSourceReference: request.SourceReference.Trim(), NewEvidenceText: request.EvidenceText.Trim(),
            NewConfidence: request.Confidence), ct);
        await transaction.CommitAsync(ct);
        return await GetActionAsync(actorUserId, actionId, ct);
    }

    public async Task<ManagedActionResponse?> UpdateManualActionAsync(
        Guid actorUserId,
        int actionId,
        UpdateManualActionRequest request,
        CancellationToken ct)
    {
        ValidatePriority(request.Priority);
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, ct);
        var state = await GetMutableActionAsync(connection, transaction, actorUserId, actionId, ct);
        if (state is null || state.IsAiProposal || state.ReviewStatus != "NotRequired" ||
            !CanManageAction(actorUserId, state))
            return null;

        var assigneeName = string.Empty;
        if (request.AssigneeUserId is { } assigneeId)
        {
            assigneeName = await GetActiveMemberDisplayNameAsync(
                connection, transaction, state.ProjectId, assigneeId, ct)
                ?? throw new ArgumentException("The assignee must be an enabled member of this project.");
        }

        await using (var command = new SqlCommand(
            """
            UPDATE dbo.actions
            SET title = @Title, description = @Description, priority = @Priority,
                assigned_to_user_id = @AssigneeUserId, owner_name = @OwnerName,
                due_date = @DueDate, updated_at = SYSUTCDATETIME()
            WHERE id = @ActionId;
            """,
            connection,
            transaction))
        {
            command.Parameters.Add("@Title", SqlDbType.NVarChar, 256).Value = request.Title.Trim();
            command.Parameters.Add("@Description", SqlDbType.NVarChar, -1).Value = request.Description?.Trim() ?? string.Empty;
            command.Parameters.Add("@Priority", SqlDbType.NVarChar, 16).Value = request.Priority;
            AddNullableGuid(command, "@AssigneeUserId", request.AssigneeUserId);
            command.Parameters.Add("@OwnerName", SqlDbType.NVarChar, 256).Value = assigneeName;
            AddNullableDate(command, "@DueDate", request.DueAt);
            command.Parameters.Add("@ActionId", SqlDbType.Int).Value = actionId;
            await command.ExecuteNonQueryAsync(ct);
        }

        await InsertHistoryAsync(connection, transaction, new ActionHistoryEntry(
            actionId, actorUserId, "Edited", state.Status, state.Status,
            state.Priority, request.Priority, state.AssigneeUserId, request.AssigneeUserId,
            state.ReviewStatus, state.ReviewStatus, state.Title, request.Title.Trim(),
            state.Description, request.Description?.Trim() ?? string.Empty), ct);
        await transaction.CommitAsync(ct);
        return await GetActionAsync(actorUserId, actionId, ct);
    }

    public async Task<ManagedActionResponse?> UpdateAiProposalAsync(
        Guid actorUserId,
        int actionId,
        UpdateAiActionProposalRequest request,
        CancellationToken ct)
    {
        ValidatePriority(request.Priority);
        ValidateSourceType(request.SourceType, allowManual: false);
        if (request.Confidence is < 0 or > 1)
            throw new ArgumentException("Confidence must be between 0 and 1.");

        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, ct);
        var state = await GetMutableActionAsync(connection, transaction, actorUserId, actionId, ct);
        if (state is null || !state.IsAiProposal || state.ReviewStatus != "PendingApproval" ||
            !ProjectActionAccessPolicy.CanReviewAiProposal(actorUserId, true, state.MembershipRole))
            return null;

        await using (var command = new SqlCommand(
            """
            UPDATE dbo.actions
            SET title = @Title, description = @Description, priority = @Priority,
                source_type = @SourceType, source_reference = @SourceReference,
                evidence_text = @EvidenceText, confidence = @Confidence, updated_at = SYSUTCDATETIME()
            WHERE id = @ActionId AND review_status = N'PendingApproval';
            """,
            connection,
            transaction))
        {
            AddProposalUpdateParameters(command, actionId, request);
            await command.ExecuteNonQueryAsync(ct);
        }

        await InsertHistoryAsync(connection, transaction, new ActionHistoryEntry(
            actionId, actorUserId, "ProposalEdited", state.Status, state.Status,
            state.Priority, request.Priority, state.AssigneeUserId, null,
            state.ReviewStatus, state.ReviewStatus, state.Title, request.Title.Trim(),
            state.Description, request.Description?.Trim() ?? string.Empty,
            state.SourceReference, request.SourceReference.Trim(),
            state.EvidenceText, request.EvidenceText.Trim(), state.Confidence, request.Confidence), ct);
        await transaction.CommitAsync(ct);
        return await GetActionAsync(actorUserId, actionId, ct);
    }

    public async Task<ManagedActionResponse?> ApproveAiProposalAsync(
        Guid actorUserId,
        int actionId,
        ApproveAiActionRequest request,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, ct);
        var state = await GetMutableActionAsync(connection, transaction, actorUserId, actionId, ct);
        if (state is null || !state.IsAiProposal || state.ReviewStatus != "PendingApproval" ||
            !ProjectActionAccessPolicy.CanReviewAiProposal(actorUserId, true, state.MembershipRole))
            return null;

        var assigneeName = await GetActiveMemberDisplayNameAsync(
            connection, transaction, state.ProjectId, request.AssigneeUserId, ct)
            ?? throw new ArgumentException("The assignee must be an enabled member of this project.");

        await using (var command = new SqlCommand(
            """
            UPDATE dbo.actions
            SET assigned_to_user_id = @AssigneeUserId, owner_name = @OwnerName,
                due_date = @DueDate, review_status = N'Approved',
                reviewed_by_user_id = @ActorUserId, reviewed_at_utc = SYSUTCDATETIME(),
                updated_at = SYSUTCDATETIME()
            WHERE id = @ActionId AND review_status = N'PendingApproval';
            """,
            connection,
            transaction))
        {
            command.Parameters.Add("@AssigneeUserId", SqlDbType.UniqueIdentifier).Value = request.AssigneeUserId;
            command.Parameters.Add("@OwnerName", SqlDbType.NVarChar, 256).Value = assigneeName;
            AddNullableDate(command, "@DueDate", request.DueAt);
            command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
            command.Parameters.Add("@ActionId", SqlDbType.Int).Value = actionId;
            await command.ExecuteNonQueryAsync(ct);
        }

        await InsertHistoryAsync(connection, transaction, new ActionHistoryEntry(
            actionId, actorUserId, "ProposalApproved", state.Status, state.Status,
            state.Priority, state.Priority, null, request.AssigneeUserId,
            state.ReviewStatus, "Approved", state.Title, state.Title,
            state.Description, state.Description, Note: request.Note?.Trim() ?? string.Empty), ct);
        await transaction.CommitAsync(ct);
        return await GetActionAsync(actorUserId, actionId, ct);
    }

    public async Task<ManagedActionResponse?> RejectAiProposalAsync(
        Guid actorUserId,
        int actionId,
        RejectAiActionRequest request,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, ct);
        var state = await GetMutableActionAsync(connection, transaction, actorUserId, actionId, ct);
        if (state is null || !state.IsAiProposal || state.ReviewStatus != "PendingApproval" ||
            !ProjectActionAccessPolicy.CanReviewAiProposal(actorUserId, true, state.MembershipRole))
            return null;

        await using (var command = new SqlCommand(
            """
            UPDATE dbo.actions
            SET review_status = N'Rejected', reviewed_by_user_id = @ActorUserId,
                reviewed_at_utc = SYSUTCDATETIME(), updated_at = SYSUTCDATETIME()
            WHERE id = @ActionId AND review_status = N'PendingApproval';
            """,
            connection,
            transaction))
        {
            command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
            command.Parameters.Add("@ActionId", SqlDbType.Int).Value = actionId;
            await command.ExecuteNonQueryAsync(ct);
        }

        await InsertHistoryAsync(connection, transaction, new ActionHistoryEntry(
            actionId, actorUserId, "ProposalRejected", state.Status, state.Status,
            state.Priority, state.Priority, null, null, state.ReviewStatus, "Rejected",
            state.Title, state.Title, state.Description, state.Description,
            Note: request.Note?.Trim() ?? string.Empty), ct);
        await transaction.CommitAsync(ct);
        return await GetActionAsync(actorUserId, actionId, ct);
    }

    public async Task<ManagedActionResponse?> ChangeStatusAsync(
        Guid actorUserId,
        int actionId,
        ChangeActionStatusRequest request,
        CancellationToken ct)
    {
        ValidateStatus(request.Status);
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, ct);
        var state = await GetMutableActionAsync(connection, transaction, actorUserId, actionId, ct);
        if (state is null || state.ReviewStatus == "PendingApproval" ||
            state.ReviewStatus == "Rejected" || !CanManageAction(actorUserId, state))
            return null;

        await using (var command = new SqlCommand(
            """
            UPDATE dbo.actions
            SET status = @Status, updated_at = SYSUTCDATETIME()
            WHERE id = @ActionId;
            """,
            connection,
            transaction))
        {
            command.Parameters.Add("@Status", SqlDbType.NVarChar, 32).Value = request.Status;
            command.Parameters.Add("@ActionId", SqlDbType.Int).Value = actionId;
            await command.ExecuteNonQueryAsync(ct);
        }

        await InsertHistoryAsync(connection, transaction, new ActionHistoryEntry(
            actionId, actorUserId, "StatusChanged", state.Status, request.Status,
            state.Priority, state.Priority, state.AssigneeUserId, state.AssigneeUserId,
            state.ReviewStatus, state.ReviewStatus, Note: request.Note?.Trim() ?? string.Empty), ct);
        await transaction.CommitAsync(ct);
        return await GetActionAsync(actorUserId, actionId, ct);
    }

    public async Task<ActionHistoryResponse?> AddFollowUpAsync(
        Guid actorUserId,
        int actionId,
        AddActionFollowUpRequest request,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, ct);
        var state = await GetMutableActionAsync(connection, transaction, actorUserId, actionId, ct);
        if (state is null || state.ReviewStatus is "PendingApproval" or "Rejected" ||
            !CanManageAction(actorUserId, state))
            return null;

        await InsertHistoryAsync(connection, transaction, new ActionHistoryEntry(
            actionId, actorUserId, "FollowUp", state.Status, state.Status,
            state.Priority, state.Priority, state.AssigneeUserId, state.AssigneeUserId,
            state.ReviewStatus, state.ReviewStatus, Note: request.Note.Trim()), ct);
        await transaction.CommitAsync(ct);

        var history = await GetHistoryAsync(actorUserId, actionId, ct);
        return history?.FirstOrDefault();
    }

    public async Task<IReadOnlyList<ActionHistoryResponse>?> GetHistoryAsync(
        Guid actorUserId,
        int actionId,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var command = new SqlCommand(
            """
            SELECT h.id, h.event_type, h.actor_user_id, actor.DisplayName,
                   h.previous_status, h.new_status, h.previous_priority, h.new_priority,
                   h.previous_assignee_user_id, h.new_assignee_user_id,
                   h.previous_review_status, h.new_review_status,
                   h.previous_title, h.new_title, h.note, h.occurred_at_utc
            FROM dbo.action_history h
            JOIN dbo.AppUsers actor ON actor.Id = h.actor_user_id
            JOIN dbo.actions a ON a.id = h.action_id
            WHERE h.action_id = @ActionId
              AND EXISTS (
                  SELECT 1 FROM dbo.project_members member
                  WHERE member.project_id = a.project_id
                    AND member.user_id = @ActorUserId
                    AND member.is_active = 1
              )
            ORDER BY h.occurred_at_utc DESC, h.id DESC;
            """,
            connection);
        command.Parameters.Add("@ActionId", SqlDbType.Int).Value = actionId;
        command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;

        var items = new List<ActionHistoryResponse>();
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            while (await reader.ReadAsync(ct))
            {
                items.Add(new ActionHistoryResponse(
                    reader.GetInt64(0),
                    reader.GetString(1),
                    reader.GetGuid(2),
                    reader.GetString(3),
                    ReadNullableString(reader, 4),
                    ReadNullableString(reader, 5),
                    ReadNullableString(reader, 6),
                    ReadNullableString(reader, 7),
                    ReadNullableGuid(reader, 8),
                    ReadNullableGuid(reader, 9),
                    ReadNullableString(reader, 10),
                    ReadNullableString(reader, 11),
                    ReadNullableString(reader, 12),
                    ReadNullableString(reader, 13),
                    reader.GetString(14),
                    AsUtcOffset(reader.GetDateTime(15))));
            }
        }

        if (items.Count == 0 && !await ActionExistsForMemberAsync(connection, actionId, actorUserId, ct))
            return null;
        return items;
    }

    private static SqlCommand BuildActionQuery(
        SqlConnection connection,
        string query,
        Guid actorUserId,
        ActionFilters filters,
        bool includeStatus)
    {
        var command = new SqlCommand(query, connection);
        command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
        if (filters.ProjectId is { } projectId)
        {
            command.CommandText += " AND a.project_id = @ProjectId";
            command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
        }
        if (filters.AssigneeUserId is { } assigneeUserId)
        {
            command.CommandText += " AND a.assigned_to_user_id = @AssigneeUserId";
            command.Parameters.Add("@AssigneeUserId", SqlDbType.UniqueIdentifier).Value = assigneeUserId;
        }
        else if (filters.IncludeUnassigned)
        {
            command.CommandText += " AND a.assigned_to_user_id IS NULL";
        }

        for (var index = 0; index < filters.Priorities.Length; index++)
        {
            var parameterName = $"@Priority{index}";
            command.CommandText += index == 0 ? " AND a.priority IN (" : ", ";
            command.CommandText += parameterName;
            command.Parameters.Add(parameterName, SqlDbType.NVarChar, 16).Value = filters.Priorities[index];
        }
        if (filters.Priorities.Length > 0)
            command.CommandText += ")";

        if (includeStatus && !string.IsNullOrWhiteSpace(filters.Status))
        {
            if (filters.Status == "PendingApproval")
                command.CommandText += " AND a.review_status = N'PendingApproval'";
            else if (filters.Status == "Overdue")
                command.CommandText += """
                     AND a.review_status IN (N'NotRequired', N'Approved')
                     AND a.due_date < SYSUTCDATETIME()
                     AND a.status NOT IN (N'Completed', N'Cancelled')
                    """;
            else
            {
                command.CommandText += " AND a.status = @Status";
                command.Parameters.Add("@Status", SqlDbType.NVarChar, 32).Value = filters.Status;
            }
        }
        if (filters.DueFrom is { } dueFrom)
        {
            command.CommandText += " AND a.due_date >= @DueFrom";
            command.Parameters.Add("@DueFrom", SqlDbType.DateTime2).Value = dueFrom.UtcDateTime;
        }
        if (filters.DueTo is { } dueTo)
        {
            command.CommandText += " AND a.due_date < @DueTo";
            command.Parameters.Add("@DueTo", SqlDbType.DateTime2).Value = dueTo.UtcDateTime;
        }

        return command;
    }

    private static ManagedActionResponse ReadAction(SqlDataReader reader)
    {
        DateTimeOffset? dueAt = reader.IsDBNull(9) ? null : AsUtcOffset(reader.GetDateTime(9));
        var status = reader.GetString(5);
        var reviewStatus = reader.GetString(15);
        var isOverdue = dueAt is { } due &&
                        due < DateTimeOffset.UtcNow &&
                        status is not ("Completed" or "Cancelled") &&
                        (reviewStatus is "NotRequired" or "Approved");
        return new ManagedActionResponse(
            reader.GetInt32(0),
            reader.GetInt32(1),
            reader.GetString(2),
            reader.GetString(3),
            reader.GetString(4),
            status,
            reader.GetString(6),
            ReadNullableGuid(reader, 7),
            reader.GetString(8),
            dueAt,
            reader.GetString(10),
            reader.GetString(11),
            reader.GetString(12),
            reader.IsDBNull(13) ? null : reader.GetDecimal(13),
            reader.GetBoolean(14),
            reviewStatus,
            reader.GetGuid(16),
            ReadNullableGuid(reader, 17),
            AsUtcOffset(reader.GetDateTime(18)),
            AsUtcOffset(reader.GetDateTime(19)),
            isOverdue);
    }

    private async Task<ActionMutationState?> GetMutableActionAsync(
        SqlConnection connection,
        SqlTransaction transaction,
        Guid actorUserId,
        int actionId,
        CancellationToken ct)
    {
        await using var command = new SqlCommand(
            """
            SELECT a.id, a.project_id,
                   COALESCE(p.owner_user_id, TRY_CONVERT(uniqueidentifier, p.owner_uid)),
                   a.created_by_user_id, a.assigned_to_user_id, a.status, a.priority,
                   a.is_ai_candidate, a.review_status, a.title, a.description,
                   a.source_reference, a.evidence_text, a.confidence, member.role_code
            FROM dbo.actions a WITH (UPDLOCK, HOLDLOCK)
            JOIN dbo.projects p ON p.id = a.project_id
            JOIN dbo.project_members member
              ON member.project_id = a.project_id AND member.user_id = @ActorUserId AND member.is_active = 1
            WHERE a.id = @ActionId
              AND p.status = N'Active'
              AND p.approval_status = N'Approved';
            """,
            connection,
            transaction);
        command.Parameters.Add("@ActionId", SqlDbType.Int).Value = actionId;
        command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct)
            ? new ActionMutationState(
                reader.GetInt32(0),
                reader.GetInt32(1),
                reader.IsDBNull(2) ? Guid.Empty : reader.GetGuid(2),
                reader.GetGuid(3),
                ReadNullableGuid(reader, 4),
                reader.GetString(5),
                reader.GetString(6),
                reader.GetBoolean(7),
                reader.GetString(8),
                reader.GetString(9),
                reader.GetString(10),
                reader.GetString(11),
                reader.GetString(12),
                reader.IsDBNull(13) ? null : reader.GetDecimal(13),
                reader.GetString(14))
            : null;
    }

    private static bool CanManageAction(Guid actorUserId, ActionMutationState state) =>
        string.Equals(state.MembershipRole, "ProjectManager", StringComparison.Ordinal) ||
        ProjectActionAccessPolicy.CanManageAction(
            actorUserId,
            hasActiveMembership: true,
            state.ProjectOwnerUserId,
            state.CreatorUserId,
            state.AssigneeUserId);

    private static async Task<string?> GetActiveMemberDisplayNameAsync(
        SqlConnection connection,
        SqlTransaction transaction,
        int projectId,
        Guid userId,
        CancellationToken ct)
    {
        await using var command = new SqlCommand(
            """
            SELECT u.DisplayName
            FROM dbo.project_members m
            JOIN dbo.AppUsers u ON u.Id = m.user_id
            WHERE m.project_id = @ProjectId AND m.user_id = @UserId
              AND m.is_active = 1 AND u.IsEnabled = 1;
            """,
            connection,
            transaction);
        command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
        command.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = userId;
        return await command.ExecuteScalarAsync(ct) as string;
    }

    private static async Task InsertHistoryAsync(
        SqlConnection connection,
        SqlTransaction transaction,
        ActionHistoryEntry entry,
        CancellationToken ct)
    {
        await using var command = new SqlCommand(
            """
            INSERT dbo.action_history
                (action_id, actor_user_id, event_type, previous_status, new_status,
                 previous_priority, new_priority, previous_assignee_user_id, new_assignee_user_id,
                 previous_review_status, new_review_status, previous_title, new_title,
                 previous_description, new_description, previous_source_reference,
                 new_source_reference, previous_evidence_text, new_evidence_text,
                 previous_confidence, new_confidence, note)
            VALUES
                (@ActionId, @ActorUserId, @EventType, @PreviousStatus, @NewStatus,
                 @PreviousPriority, @NewPriority, @PreviousAssigneeUserId, @NewAssigneeUserId,
                 @PreviousReviewStatus, @NewReviewStatus, @PreviousTitle, @NewTitle,
                 @PreviousDescription, @NewDescription, @PreviousSourceReference,
                 @NewSourceReference, @PreviousEvidenceText, @NewEvidenceText,
                 @PreviousConfidence, @NewConfidence, @Note);
            """,
            connection,
            transaction);
        command.Parameters.Add("@ActionId", SqlDbType.Int).Value = entry.ActionId;
        command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = entry.ActorUserId;
        command.Parameters.Add("@EventType", SqlDbType.NVarChar, 40).Value = entry.EventType;
        AddNullableString(command, "@PreviousStatus", 32, entry.PreviousStatus);
        AddNullableString(command, "@NewStatus", 32, entry.NewStatus);
        AddNullableString(command, "@PreviousPriority", 16, entry.PreviousPriority);
        AddNullableString(command, "@NewPriority", 16, entry.NewPriority);
        AddNullableGuid(command, "@PreviousAssigneeUserId", entry.PreviousAssigneeUserId);
        AddNullableGuid(command, "@NewAssigneeUserId", entry.NewAssigneeUserId);
        AddNullableString(command, "@PreviousReviewStatus", 32, entry.PreviousReviewStatus);
        AddNullableString(command, "@NewReviewStatus", 32, entry.NewReviewStatus);
        AddNullableString(command, "@PreviousTitle", 256, entry.PreviousTitle);
        AddNullableString(command, "@NewTitle", 256, entry.NewTitle);
        AddNullableString(command, "@PreviousDescription", -1, entry.PreviousDescription);
        AddNullableString(command, "@NewDescription", -1, entry.NewDescription);
        AddNullableString(command, "@PreviousSourceReference", 1024, entry.PreviousSourceReference);
        AddNullableString(command, "@NewSourceReference", 1024, entry.NewSourceReference);
        AddNullableString(command, "@PreviousEvidenceText", -1, entry.PreviousEvidenceText);
        AddNullableString(command, "@NewEvidenceText", -1, entry.NewEvidenceText);
        AddNullableDecimal(command, "@PreviousConfidence", entry.PreviousConfidence);
        AddNullableDecimal(command, "@NewConfidence", entry.NewConfidence);
        command.Parameters.Add("@Note", SqlDbType.NVarChar, 2000).Value = entry.Note ?? string.Empty;
        await command.ExecuteNonQueryAsync(ct);
    }

    private static void AddActionCreateParameters(
        SqlCommand command,
        Guid actorUserId,
        int projectId,
        string title,
        string? description,
        string priority,
        Guid? assigneeUserId,
        string assigneeName,
        DateTimeOffset? dueAt)
    {
        command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
        command.Parameters.Add("@Title", SqlDbType.NVarChar, 256).Value = title.Trim();
        command.Parameters.Add("@Description", SqlDbType.NVarChar, -1).Value = description?.Trim() ?? string.Empty;
        command.Parameters.Add("@Priority", SqlDbType.NVarChar, 16).Value = priority;
        AddNullableGuid(command, "@AssigneeUserId", assigneeUserId);
        command.Parameters.Add("@OwnerName", SqlDbType.NVarChar, 256).Value = assigneeName;
        AddNullableDate(command, "@DueDate", dueAt);
        command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
    }

    private static void AddProposalUpdateParameters(
        SqlCommand command,
        int actionId,
        UpdateAiActionProposalRequest request)
    {
        command.Parameters.Add("@Title", SqlDbType.NVarChar, 256).Value = request.Title.Trim();
        command.Parameters.Add("@Description", SqlDbType.NVarChar, -1).Value = request.Description?.Trim() ?? string.Empty;
        command.Parameters.Add("@Priority", SqlDbType.NVarChar, 16).Value = request.Priority;
        command.Parameters.Add("@SourceType", SqlDbType.NVarChar, 32).Value = request.SourceType;
        command.Parameters.Add("@SourceReference", SqlDbType.NVarChar, 1024).Value = request.SourceReference.Trim();
        command.Parameters.Add("@EvidenceText", SqlDbType.NVarChar, -1).Value = request.EvidenceText.Trim();
        var confidence = command.Parameters.Add("@Confidence", SqlDbType.Decimal);
        confidence.Precision = 5;
        confidence.Scale = 4;
        confidence.Value = request.Confidence;
        command.Parameters.Add("@ActionId", SqlDbType.Int).Value = actionId;
    }

    private static void AddNullableGuid(SqlCommand command, string name, Guid? value)
    {
        var parameter = command.Parameters.Add(name, SqlDbType.UniqueIdentifier);
        parameter.Value = value.HasValue ? value.Value : DBNull.Value;
    }

    private static void AddNullableDate(SqlCommand command, string name, DateTimeOffset? value)
    {
        var parameter = command.Parameters.Add(name, SqlDbType.DateTime2);
        parameter.Value = value.HasValue ? value.Value.UtcDateTime : DBNull.Value;
    }

    private static void AddNullableString(SqlCommand command, string name, int size, string? value)
    {
        var parameter = command.Parameters.Add(name, SqlDbType.NVarChar, size);
        parameter.Value = value is null ? DBNull.Value : value;
    }

    private static void AddNullableDecimal(SqlCommand command, string name, decimal? value)
    {
        var parameter = command.Parameters.Add(name, SqlDbType.Decimal);
        parameter.Precision = 5;
        parameter.Scale = 4;
        parameter.Value = value.HasValue ? value.Value : DBNull.Value;
    }

    private static async Task<bool> ActionExistsForMemberAsync(
        SqlConnection connection,
        int actionId,
        Guid actorUserId,
        CancellationToken ct)
    {
        await using var command = new SqlCommand(
            """
            SELECT CAST(CASE WHEN EXISTS (
                SELECT 1 FROM dbo.actions a
                JOIN dbo.project_members member ON member.project_id = a.project_id
                WHERE a.id = @ActionId AND member.user_id = @ActorUserId AND member.is_active = 1
            ) THEN 1 ELSE 0 END AS bit);
            """,
            connection);
        command.Parameters.Add("@ActionId", SqlDbType.Int).Value = actionId;
        command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
        return (bool)(await command.ExecuteScalarAsync(ct) ?? false);
    }

    private static int ReadCount(SqlDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? 0 : checked((int)Convert.ToInt64(reader.GetValue(ordinal)));

    private static Guid? ReadNullableGuid(SqlDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? null : reader.GetGuid(ordinal);

    private static string? ReadNullableString(SqlDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? null : reader.GetString(ordinal);

    private static void ValidatePriority(string priority)
    {
        if (priority is not ("Critical" or "High" or "Medium" or "Low"))
            throw new ArgumentException("Priority must be Critical, High, Medium, or Low.");
    }

    private static void ValidateStatus(string status)
    {
        if (status is not ("Open" or "InProgress" or "Blocked" or "Delayed" or "Completed" or "Cancelled"))
            throw new ArgumentException("The action status is not supported.");
    }

    private static void ValidateSourceType(string sourceType, bool allowManual)
    {
        if (sourceType is "Email" or "Meeting" or "Contract" or "Document" ||
            allowManual && sourceType == "Manual")
            return;
        throw new ArgumentException("The action source type is not supported.");
    }

    private sealed record ActionMutationState(
        int Id,
        int ProjectId,
        Guid ProjectOwnerUserId,
        Guid CreatorUserId,
        Guid? AssigneeUserId,
        string Status,
        string Priority,
        bool IsAiProposal,
        string ReviewStatus,
        string Title,
        string Description,
        string SourceReference,
        string EvidenceText,
        decimal? Confidence,
        string MembershipRole);

    private sealed record ActionHistoryEntry(
        int ActionId,
        Guid ActorUserId,
        string EventType,
        string? PreviousStatus = null,
        string? NewStatus = null,
        string? PreviousPriority = null,
        string? NewPriority = null,
        Guid? PreviousAssigneeUserId = null,
        Guid? NewAssigneeUserId = null,
        string? PreviousReviewStatus = null,
        string? NewReviewStatus = null,
        string? PreviousTitle = null,
        string? NewTitle = null,
        string? PreviousDescription = null,
        string? NewDescription = null,
        string? PreviousSourceReference = null,
        string? NewSourceReference = null,
        string? PreviousEvidenceText = null,
        string? NewEvidenceText = null,
        decimal? PreviousConfidence = null,
        decimal? NewConfidence = null,
        string? Note = null);
}
