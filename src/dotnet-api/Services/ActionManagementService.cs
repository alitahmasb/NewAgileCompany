using System.Data;
using System.Globalization;
using System.Security.Claims;
using System.Text;
using Microsoft.Data.SqlClient;
using ProjectIntelligence.Api.Authorization;
using ProjectIntelligence.Api.Contracts;

namespace ProjectIntelligence.Api.Services;

public sealed partial class ActionManagementService : IActionManagementService
{
    private readonly SqlServerConnectionFactory _dbFactory;

    public ActionManagementService(SqlServerConnectionFactory dbFactory)
    {
        _dbFactory = dbFactory;
    }

    public async Task<IReadOnlyList<ActionProjectResponse>> ListProjectsAsync(
        Guid actorUserId,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var command = new SqlCommand(
            """
            SELECT p.id, p.code, p.name, p.project_type, p.status,
                   COALESCE(p.owner_user_id, TRY_CONVERT(uniqueidentifier, p.owner_uid)),
                   owner.DisplayName, member.role_code, p.created_at
            FROM dbo.projects p
            JOIN dbo.project_members member
              ON member.project_id = p.id AND member.user_id = @ActorUserId AND member.is_active = 1
            JOIN dbo.AppUsers owner
              ON owner.Id = COALESCE(p.owner_user_id, TRY_CONVERT(uniqueidentifier, p.owner_uid))
            WHERE p.status = N'Active' AND p.approval_status = N'Approved'
            ORDER BY p.updated_at DESC, p.id DESC;
            """,
            connection);
        command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;

        var projects = new List<ActionProjectResponse>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            projects.Add(new ActionProjectResponse(
                reader.GetInt32(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.GetString(3),
                reader.GetString(4),
                reader.GetGuid(5),
                reader.GetString(6),
                reader.GetString(7),
                AsUtcOffset(reader.GetDateTime(8))));
        }

        return projects;
    }

    public async Task<ActionProjectResponse?> CreateProjectAsync(
        Guid actorUserId,
        CreateOperationalProjectRequest request,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, ct);

        var actor = await FindEnabledUserAsync(connection, transaction, actorUserId, ct);
        if (actor is null)
            return null;

        int projectId;
        DateTime createdAt;
        await using (var command = new SqlCommand(
            """
            INSERT dbo.projects
                (code, name, project_type, status, approval_status, source_channel,
                 access_scope, owner_uid, owner_user_id)
            OUTPUT INSERTED.id, INSERTED.created_at
            VALUES
                (@Code, @Name, @ProjectType, N'Active', N'Approved', N'Web',
                 N'Project', @OwnerUid, @OwnerUserId);
            """,
            connection,
            transaction))
        {
            command.Parameters.Add("@Code", SqlDbType.NVarChar, 64).Value =
                request.Code.Trim().ToUpperInvariant();
            command.Parameters.Add("@Name", SqlDbType.NVarChar, 256).Value = request.Name.Trim();
            command.Parameters.Add("@ProjectType", SqlDbType.NVarChar, 32).Value = request.ProjectType.ToString();
            command.Parameters.Add("@OwnerUid", SqlDbType.NVarChar, 128).Value = actorUserId.ToString();
            command.Parameters.Add("@OwnerUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
            await using var reader = await command.ExecuteReaderAsync(ct);
            if (!await reader.ReadAsync(ct))
                throw new InvalidOperationException("The project insert did not return its generated key.");
            projectId = reader.GetInt32(0);
            createdAt = reader.GetDateTime(1);
        }

        await AddOrReactivateMemberAsync(
            connection,
            transaction,
            projectId,
            actorUserId,
            actorUserId,
            "ProjectManager",
            "Project creator",
            ct);
        await transaction.CommitAsync(ct);

        return new ActionProjectResponse(
            projectId,
            request.Code.Trim().ToUpperInvariant(),
            request.Name.Trim(),
            request.ProjectType.ToString(),
            "Active",
            actorUserId,
            actor.Value.DisplayName,
            "ProjectManager",
            AsUtcOffset(createdAt));
    }

    public async Task<IReadOnlyList<ProjectMemberResponse>?> ListMembersAsync(
        Guid actorUserId,
        int projectId,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        if (!await HasProjectAccessAsync(connection, null, actorUserId, projectId, ct))
            return null;

        await using var command = new SqlCommand(
            """
            SELECT m.user_id, u.UserName, u.DisplayName, m.role_code, m.is_active, m.created_at_utc
            FROM dbo.project_members m
            JOIN dbo.AppUsers u ON u.Id = m.user_id
            WHERE m.project_id = @ProjectId
            ORDER BY m.is_active DESC, u.DisplayName, u.UserName;
            """,
            connection);
        command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;

        var members = new List<ProjectMemberResponse>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            members.Add(new ProjectMemberResponse(
                reader.GetGuid(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.GetString(3),
                reader.GetBoolean(4),
                AsUtcOffset(reader.GetDateTime(5))));
        }

        return members;
    }

    public async Task<IReadOnlyList<EligibleProjectUserResponse>?> ListEligibleUsersAsync(
        Guid actorUserId,
        int projectId,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        if (!await IsProjectOwnerAsync(connection, null, actorUserId, projectId, ct))
            return null;

        await using var command = new SqlCommand(
            """
            SELECT u.Id, u.UserName, u.DisplayName
            FROM dbo.AppUsers u
            WHERE u.IsEnabled = 1
              AND NOT EXISTS (
                  SELECT 1 FROM dbo.project_members m
                  WHERE m.project_id = @ProjectId AND m.user_id = u.Id AND m.is_active = 1
              )
            ORDER BY u.DisplayName, u.UserName;
            """,
            connection);
        command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;

        var users = new List<EligibleProjectUserResponse>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            users.Add(new EligibleProjectUserResponse(
                reader.GetGuid(0),
                reader.GetString(1),
                reader.GetString(2)));
        }

        return users;
    }

    public async Task<ProjectMemberResponse?> AddMemberAsync(
        Guid actorUserId,
        int projectId,
        AddProjectMemberRequest request,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, ct);

        if (!await IsProjectOwnerAsync(connection, transaction, actorUserId, projectId, ct))
            return null;

        var target = await FindEnabledUserAsync(connection, transaction, request.UserId, ct);
        if (target is null)
            throw new ArgumentException("The selected account does not exist or is disabled.");

        await AddOrReactivateMemberAsync(
            connection,
            transaction,
            projectId,
            request.UserId,
            actorUserId,
            request.RoleCode,
            request.Note?.Trim() ?? string.Empty,
            ct);
        await transaction.CommitAsync(ct);

        return new ProjectMemberResponse(
            request.UserId,
            target.Value.UserName,
            target.Value.DisplayName,
            request.RoleCode,
            true,
            (await ListMembersAsync(actorUserId, projectId, ct))!
                .First(member => member.UserId == request.UserId).AddedAt);
    }

    public async Task<bool?> DeactivateMemberAsync(
        Guid actorUserId,
        int projectId,
        Guid userId,
        string? reason,
        CancellationToken ct)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(ct);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, ct);

        if (!await IsProjectOwnerAsync(connection, transaction, actorUserId, projectId, ct))
            return null;

        var ownerUserId = await GetProjectOwnerAsync(connection, transaction, projectId, ct);
        if (ownerUserId is null)
            return null;
        if (ownerUserId == userId)
            throw new InvalidOperationException("The project owner cannot be deactivated.");

        string? roleCode;
        await using (var memberCommand = new SqlCommand(
            """
            SELECT role_code
            FROM dbo.project_members WITH (UPDLOCK, HOLDLOCK)
            WHERE project_id = @ProjectId AND user_id = @UserId AND is_active = 1;
            """,
            connection,
            transaction))
        {
            memberCommand.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
            memberCommand.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = userId;
            roleCode = await memberCommand.ExecuteScalarAsync(ct) as string;
        }
        if (roleCode is null)
            return null;

        await using (var unassign = new SqlCommand(
            """
            DECLARE @Changed TABLE
            (
                action_id int NOT NULL,
                old_status nvarchar(32) NOT NULL,
                old_priority nvarchar(16) NOT NULL,
                old_title nvarchar(256) NOT NULL
            );

            UPDATE dbo.actions
            SET assigned_to_user_id = NULL, owner_name = N'', updated_at = SYSUTCDATETIME()
            OUTPUT DELETED.id, DELETED.status, DELETED.priority, DELETED.title
              INTO @Changed(action_id, old_status, old_priority, old_title)
            WHERE project_id = @ProjectId
              AND assigned_to_user_id = @UserId
              AND review_status IN (N'NotRequired', N'Approved')
              AND status NOT IN (N'Completed', N'Cancelled');

            INSERT dbo.action_history
                (action_id, actor_user_id, event_type, previous_status, new_status,
                 previous_priority, new_priority, previous_assignee_user_id, new_assignee_user_id,
                 previous_title, new_title, note)
            SELECT c.action_id, @ActorUserId, N'MembershipRevoked', c.old_status, c.old_status,
                   c.old_priority, c.old_priority, @UserId, NULL, c.old_title, c.old_title, @Reason
            FROM @Changed c;
            """,
            connection,
            transaction))
        {
            unassign.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
            unassign.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = userId;
            unassign.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
            unassign.Parameters.Add("@Reason", SqlDbType.NVarChar, 2000).Value =
                string.IsNullOrWhiteSpace(reason) ? "Project membership deactivated." : reason.Trim();
            await unassign.ExecuteNonQueryAsync(ct);
        }

        await using (var deactivate = new SqlCommand(
            """
            UPDATE dbo.project_members
            SET is_active = 0, deactivated_at_utc = SYSUTCDATETIME(),
                deactivated_by_user_id = @ActorUserId, deactivation_reason = @Reason
            WHERE project_id = @ProjectId AND user_id = @UserId AND is_active = 1;

            INSERT dbo.project_member_history
                (project_id, user_id, actor_user_id, event_type, role_code, note)
            VALUES
                (@ProjectId, @UserId, @ActorUserId, N'Deactivated', @RoleCode, @Reason);
            """,
            connection,
            transaction))
        {
            deactivate.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
            deactivate.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = userId;
            deactivate.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
            deactivate.Parameters.Add("@RoleCode", SqlDbType.NVarChar, 64).Value = roleCode;
            deactivate.Parameters.Add("@Reason", SqlDbType.NVarChar, 1000).Value =
                reason?.Trim() ?? string.Empty;
            await deactivate.ExecuteNonQueryAsync(ct);
        }

        await transaction.CommitAsync(ct);
        return true;
    }

    private static async Task AddOrReactivateMemberAsync(
        SqlConnection connection,
        SqlTransaction transaction,
        int projectId,
        Guid userId,
        Guid actorUserId,
        string roleCode,
        string note,
        CancellationToken ct)
    {
        bool exists;
        bool isActive = false;
        await using (var lookup = new SqlCommand(
            """
            SELECT is_active
            FROM dbo.project_members WITH (UPDLOCK, HOLDLOCK)
            WHERE project_id = @ProjectId AND user_id = @UserId;
            """,
            connection,
            transaction))
        {
            lookup.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
            lookup.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = userId;
            var value = await lookup.ExecuteScalarAsync(ct);
            exists = value is not null;
            if (value is not null)
                isActive = (bool)value;
        }

        if (exists && isActive)
            throw new InvalidOperationException("The selected account is already an active project member.");

        var eventType = exists ? "Reactivated" : "Added";
        var statement = exists
            ? """
              UPDATE dbo.project_members
              SET role_code = @RoleCode, is_active = 1, added_by_user_id = @ActorUserId,
                  created_at_utc = SYSUTCDATETIME(), deactivated_at_utc = NULL,
                  deactivated_by_user_id = NULL, deactivation_reason = NULL
              WHERE project_id = @ProjectId AND user_id = @UserId;
              """
            : """
              INSERT dbo.project_members
                  (project_id, user_id, role_code, is_active, added_by_user_id)
              VALUES
                  (@ProjectId, @UserId, @RoleCode, 1, @ActorUserId);
              """;

        await using (var change = new SqlCommand(
            statement + """

            INSERT dbo.project_member_history
                (project_id, user_id, actor_user_id, event_type, role_code, note)
            VALUES
                (@ProjectId, @UserId, @ActorUserId, @EventType, @RoleCode, @Note);
            """,
            connection,
            transaction))
        {
            change.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
            change.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = userId;
            change.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
            change.Parameters.Add("@RoleCode", SqlDbType.NVarChar, 64).Value = roleCode;
            change.Parameters.Add("@EventType", SqlDbType.NVarChar, 32).Value = eventType;
            change.Parameters.Add("@Note", SqlDbType.NVarChar, 1000).Value = note;
            await change.ExecuteNonQueryAsync(ct);
        }
    }

    private static async Task<(string UserName, string DisplayName)?> FindEnabledUserAsync(
        SqlConnection connection,
        SqlTransaction? transaction,
        Guid userId,
        CancellationToken ct)
    {
        await using var command = new SqlCommand(
            """
            SELECT UserName, DisplayName
            FROM dbo.AppUsers
            WHERE Id = @UserId AND IsEnabled = 1;
            """,
            connection,
            transaction);
        command.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = userId;
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct)
            ? (reader.GetString(0), reader.GetString(1))
            : null;
    }

    private static async Task<bool> HasProjectAccessAsync(
        SqlConnection connection,
        SqlTransaction? transaction,
        Guid actorUserId,
        int projectId,
        CancellationToken ct)
    {
        await using var command = new SqlCommand(
            """
            SELECT CAST(CASE WHEN EXISTS (
                SELECT 1
                FROM dbo.projects p
                JOIN dbo.project_members m ON m.project_id = p.id
                WHERE p.id = @ProjectId
                  AND p.status = N'Active'
                  AND p.approval_status = N'Approved'
                  AND m.user_id = @ActorUserId
                  AND m.is_active = 1
            ) THEN 1 ELSE 0 END AS bit);
            """,
            connection,
            transaction);
        command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
        command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
        return (bool)(await command.ExecuteScalarAsync(ct) ?? false);
    }

    private static async Task<bool> IsProjectOwnerAsync(
        SqlConnection connection,
        SqlTransaction? transaction,
        Guid actorUserId,
        int projectId,
        CancellationToken ct)
    {
        await using var command = new SqlCommand(
            """
            SELECT CAST(CASE WHEN EXISTS (
                SELECT 1
                FROM dbo.projects p
                JOIN dbo.project_members m ON m.project_id = p.id
                WHERE p.id = @ProjectId
                  AND p.status = N'Active'
                  AND p.approval_status = N'Approved'
                  AND COALESCE(p.owner_user_id, TRY_CONVERT(uniqueidentifier, p.owner_uid)) = @ActorUserId
                  AND m.user_id = @ActorUserId
                  AND m.is_active = 1
            ) THEN 1 ELSE 0 END AS bit);
            """,
            connection,
            transaction);
        command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
        command.Parameters.Add("@ActorUserId", SqlDbType.UniqueIdentifier).Value = actorUserId;
        return (bool)(await command.ExecuteScalarAsync(ct) ?? false);
    }

    private static async Task<Guid?> GetProjectOwnerAsync(
        SqlConnection connection,
        SqlTransaction transaction,
        int projectId,
        CancellationToken ct)
    {
        await using var command = new SqlCommand(
            """
            SELECT COALESCE(owner_user_id, TRY_CONVERT(uniqueidentifier, owner_uid))
            FROM dbo.projects WITH (UPDLOCK, HOLDLOCK)
            WHERE id = @ProjectId;
            """,
            connection,
            transaction);
        command.Parameters.Add("@ProjectId", SqlDbType.Int).Value = projectId;
        var value = await command.ExecuteScalarAsync(ct);
        return value is Guid ownerId ? ownerId : null;
    }

    private static DateTimeOffset AsUtcOffset(DateTime value) =>
        new(DateTime.SpecifyKind(value, DateTimeKind.Utc));
}
