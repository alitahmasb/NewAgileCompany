using System.Data;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.Data.SqlClient;

namespace ProjectIntelligence.Api.Services;

public sealed record AuthenticatedAccount(
    Guid Id,
    string UserName,
    string DisplayName,
    string Email,
    string Role,
    string Department,
    string Organization
);

public sealed record StoredAuthenticationUser(
    Guid Id,
    string UserName,
    string NormalizedUserName,
    string DisplayName,
    string Email,
    string? PasswordHash,
    bool IsEnabled,
    int FailedLoginCount,
    DateTime? LockoutEndUtc,
    string Department,
    string Organization
);

public enum BootstrapResult
{
    Created,
    AlreadyExists
}

public sealed class AuthenticationStore
{
    private const int MaxFailedLogins = 5;
    private const int LockoutMinutes = 15;
    private static readonly HashSet<string> SupportedRoles = new(StringComparer.Ordinal)
    {
        "ProjectMember", "ProjectManager", "DepartmentManager", "Executive", "SystemAdmin"
    };
    private readonly SqlServerConnectionFactory _dbFactory;
    private readonly PasswordHasher<StoredAuthenticationUser> _passwordHasher = new();
    private readonly StoredAuthenticationUser _dummyUser = new(
        Guid.Empty, string.Empty, string.Empty, string.Empty, string.Empty, null,
        false, 0, null, string.Empty, string.Empty);
    private readonly string _dummyPasswordHash;

    public AuthenticationStore(SqlServerConnectionFactory dbFactory)
    {
        _dbFactory = dbFactory;
        var dummyPassword = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        _dummyPasswordHash = _passwordHasher.HashPassword(_dummyUser, dummyPassword);
    }

    public async Task<AuthenticatedAccount?> AuthenticateLocalAsync(
        string userName,
        string password,
        CancellationToken cancellationToken)
    {
        var normalizedUserName = Normalize(userName);
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.ReadCommitted, cancellationToken);

        var user = await FindUserForLoginAsync(connection, transaction, normalizedUserName, cancellationToken);
        var hashToVerify = user?.PasswordHash ?? _dummyPasswordHash;
        var verification = _passwordHasher.VerifyHashedPassword(
            user ?? _dummyUser, hashToVerify, password);
        var isLocked = user?.LockoutEndUtc is { } lockoutEnd && lockoutEnd > DateTime.UtcNow;
        var roles = user is null
            ? Array.Empty<string>()
            : await GetRolesAsync(connection, transaction, user.Id, cancellationToken);

        if (user is not null && user.IsEnabled && !isLocked &&
            verification != PasswordVerificationResult.Failed && IsSingleSupportedRole(roles))
        {
            await using (var update = new SqlCommand(
                """
                UPDATE dbo.AppUsers
                SET FailedLoginCount = 0, LockoutEndUtc = NULL,
                    LastLoginAtUtc = SYSUTCDATETIME(), UpdatedAtUtc = SYSUTCDATETIME()
                WHERE Id = @UserId;
                """, connection, transaction))
            {
                update.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = user.Id;
                await update.ExecuteNonQueryAsync(cancellationToken);
            }

            await InsertAuditAsync(connection, transaction, user.Id, user.UserName,
                "Local", "Login", "Allowed", cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return ToAccount(user, roles[0]);
        }

        if (user is not null && user.IsEnabled && !isLocked &&
            verification == PasswordVerificationResult.Failed)
        {
            await using var update = new SqlCommand(
                """
                UPDATE dbo.AppUsers
                SET FailedLoginCount = CASE WHEN FailedLoginCount + 1 >= @MaxFailures
                                            THEN @MaxFailures ELSE FailedLoginCount + 1 END,
                    LockoutEndUtc = CASE WHEN FailedLoginCount + 1 >= @MaxFailures
                                         THEN DATEADD(minute, @LockoutMinutes, SYSUTCDATETIME())
                                         ELSE LockoutEndUtc END,
                    UpdatedAtUtc = SYSUTCDATETIME()
                WHERE Id = @UserId;
                """, connection, transaction);
            update.Parameters.Add("@MaxFailures", SqlDbType.Int).Value = MaxFailedLogins;
            update.Parameters.Add("@LockoutMinutes", SqlDbType.Int).Value = LockoutMinutes;
            update.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = user.Id;
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        var eventType = user is not null && !IsSingleSupportedRole(roles)
            ? "LoginRoleAssignmentInvalid"
            : "Login";
        await InsertAuditAsync(connection, transaction, user?.Id,
            user?.UserName ?? userName.Trim(), "Local", eventType, "Denied", cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return null;
    }

    public async Task<AuthenticatedAccount?> ValidateSessionAsync(
        Guid userId,
        string claimedRole,
        CancellationToken cancellationToken)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);

        StoredAuthenticationUser? user;
        await using (var command = new SqlCommand(
            """
            SELECT Id, UserName, NormalizedUserName, DisplayName, COALESCE(Email, N''),
                   PasswordHash, IsEnabled, FailedLoginCount, LockoutEndUtc,
                   COALESCE(Department, N''), COALESCE(Organization, N'')
            FROM dbo.AppUsers
            WHERE Id = @UserId;
            """, connection))
        {
            command.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = userId;
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            user = await reader.ReadAsync(cancellationToken)
                ? ReadUser(reader)
                : null;
        }

        if (user is null || !user.IsEnabled)
            return null;

        var roles = await GetRolesAsync(connection, null, user.Id, cancellationToken);
        if (!IsSingleSupportedRole(roles) ||
            !string.Equals(roles[0], claimedRole, StringComparison.Ordinal))
            return null;

        return ToAccount(user, roles[0]);
    }

    public async Task<AuthenticatedAccount?> AuthenticateWindowsAsync(
        string externalIdentity,
        CancellationToken cancellationToken)
    {
        var normalizedExternalId = Normalize(externalIdentity);
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.ReadCommitted, cancellationToken);

        StoredAuthenticationUser? user;
        await using (var command = new SqlCommand(
            """
            SELECT u.Id, u.UserName, u.NormalizedUserName, u.DisplayName, COALESCE(u.Email, N''),
                   u.PasswordHash, u.IsEnabled, u.FailedLoginCount, u.LockoutEndUtc,
                   COALESCE(u.Department, N''), COALESCE(u.Organization, N'')
            FROM dbo.AppExternalIdentities i
            JOIN dbo.AppUsers u ON u.Id = i.UserId
            WHERE i.Provider = N'Windows' AND i.NormalizedExternalId = @ExternalId;
            """, connection, transaction))
        {
            command.Parameters.Add("@ExternalId", SqlDbType.NVarChar, 320).Value = normalizedExternalId;
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            user = await reader.ReadAsync(cancellationToken)
                ? ReadUser(reader)
                : null;
        }

        var roles = user is null
            ? Array.Empty<string>()
            : await GetRolesAsync(connection, transaction, user.Id, cancellationToken);
        if (user is null || !user.IsEnabled || !IsSingleSupportedRole(roles))
        {
            await InsertAuditAsync(connection, transaction, user?.Id, externalIdentity,
                "Windows", "Login", "Denied", cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return null;
        }

        await using (var update = new SqlCommand(
            """
            UPDATE dbo.AppUsers
            SET LastLoginAtUtc = SYSUTCDATETIME(), UpdatedAtUtc = SYSUTCDATETIME()
            WHERE Id = @UserId;
            """, connection, transaction))
        {
            update.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = user.Id;
            await update.ExecuteNonQueryAsync(cancellationToken);
        }

        await InsertAuditAsync(connection, transaction, user.Id, user.UserName,
            "Windows", "Login", "Allowed", cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return ToAccount(user, roles[0]);
    }

    public async Task RecordLogoutAsync(
        Guid userId,
        string userName,
        CancellationToken cancellationToken)
    {
        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.ReadCommitted, cancellationToken);
        await InsertAuditAsync(connection, transaction, userId, userName,
            "Cookie", "Logout", "Allowed", cancellationToken);
        await transaction.CommitAsync(cancellationToken);
    }

    public async Task<BootstrapResult> CreateInitialAdminAsync(
        string userName,
        string password,
        CancellationToken cancellationToken)
    {
        var normalizedUserName = Normalize(userName);
        var bootstrapUser = new StoredAuthenticationUser(
            Guid.NewGuid(), userName.Trim(), normalizedUserName, userName.Trim(),
            string.Empty, null, true, 0, null, string.Empty, string.Empty);
        var passwordHash = _passwordHasher.HashPassword(bootstrapUser, password);

        await using var connection = _dbFactory.CreateConnection();
        await connection.OpenAsync(cancellationToken);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(
            IsolationLevel.Serializable, cancellationToken);

        await using (var existing = new SqlCommand(
            """
            SELECT Id FROM dbo.AppUsers WITH (UPDLOCK, HOLDLOCK)
            WHERE NormalizedUserName = @NormalizedUserName;
            """, connection, transaction))
        {
            existing.Parameters.Add("@NormalizedUserName", SqlDbType.NVarChar, 256).Value = normalizedUserName;
            var existingId = await existing.ExecuteScalarAsync(cancellationToken);
            if (existingId is not null)
            {
                await InsertAuditAsync(connection, transaction, (Guid)existingId, userName.Trim(),
                    "Local", "AdministratorBootstrap", "Denied", cancellationToken);
                await transaction.CommitAsync(cancellationToken);
                return BootstrapResult.AlreadyExists;
            }
        }

        await using (var insertUser = new SqlCommand(
            """
            INSERT dbo.AppUsers (Id, UserName, NormalizedUserName, DisplayName, PasswordHash)
            VALUES (@Id, @UserName, @NormalizedUserName, @DisplayName, @PasswordHash);
            """, connection, transaction))
        {
            insertUser.Parameters.Add("@Id", SqlDbType.UniqueIdentifier).Value = bootstrapUser.Id;
            insertUser.Parameters.Add("@UserName", SqlDbType.NVarChar, 256).Value = bootstrapUser.UserName;
            insertUser.Parameters.Add("@NormalizedUserName", SqlDbType.NVarChar, 256).Value = normalizedUserName;
            insertUser.Parameters.Add("@DisplayName", SqlDbType.NVarChar, 256).Value = bootstrapUser.DisplayName;
            insertUser.Parameters.Add("@PasswordHash", SqlDbType.NVarChar, 512).Value = passwordHash;
            await insertUser.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var assignRole = new SqlCommand(
            """
            INSERT dbo.AppUserRoles (UserId, RoleId)
            SELECT @UserId, Id FROM dbo.AppRoles WHERE NormalizedRoleName = N'SYSTEMADMIN';
            IF @@ROWCOUNT <> 1 THROW 51000, 'SystemAdmin role is not provisioned.', 1;
            """, connection, transaction))
        {
            assignRole.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = bootstrapUser.Id;
            await assignRole.ExecuteNonQueryAsync(cancellationToken);
        }

        await InsertAuditAsync(connection, transaction, bootstrapUser.Id, bootstrapUser.UserName,
            "Local", "AdministratorBootstrap", "Allowed", cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return BootstrapResult.Created;
    }

    private static async Task<StoredAuthenticationUser?> FindUserForLoginAsync(
        SqlConnection connection,
        SqlTransaction transaction,
        string normalizedUserName,
        CancellationToken cancellationToken)
    {
        await using var command = new SqlCommand(
            """
            SELECT Id, UserName, NormalizedUserName, DisplayName, COALESCE(Email, N''),
                   PasswordHash, IsEnabled, FailedLoginCount, LockoutEndUtc,
                   COALESCE(Department, N''), COALESCE(Organization, N'')
            FROM dbo.AppUsers WITH (UPDLOCK, ROWLOCK)
            WHERE NormalizedUserName = @NormalizedUserName;
            """, connection, transaction);
        command.Parameters.Add("@NormalizedUserName", SqlDbType.NVarChar, 256).Value = normalizedUserName;
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        return await reader.ReadAsync(cancellationToken) ? ReadUser(reader) : null;
    }

    private static async Task<string[]> GetRolesAsync(
        SqlConnection connection,
        SqlTransaction? transaction,
        Guid userId,
        CancellationToken cancellationToken)
    {
        var roles = new List<string>();
        await using var command = new SqlCommand(
            """
            SELECT r.RoleName
            FROM dbo.AppUserRoles ur
            JOIN dbo.AppRoles r ON r.Id = ur.RoleId
            WHERE ur.UserId = @UserId
            ORDER BY r.RoleName;
            """, connection, transaction);
        command.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = userId;
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
            roles.Add(reader.GetString(0));
        return roles.ToArray();
    }

    private static async Task InsertAuditAsync(
        SqlConnection connection,
        SqlTransaction transaction,
        Guid? userId,
        string subjectName,
        string provider,
        string eventType,
        string outcome,
        CancellationToken cancellationToken)
    {
        await using var command = new SqlCommand(
            """
            INSERT dbo.AppAuthenticationAudit
                (UserId, SubjectName, Provider, EventType, Outcome, CorrelationId)
            VALUES
                (@UserId, @SubjectName, @Provider, @EventType, @Outcome, @CorrelationId);
            """, connection, transaction);
        command.Parameters.Add("@UserId", SqlDbType.UniqueIdentifier).Value = (object?)userId ?? DBNull.Value;
        command.Parameters.Add("@SubjectName", SqlDbType.NVarChar, 256).Value =
            subjectName.Length <= 256 ? subjectName : subjectName[..256];
        command.Parameters.Add("@Provider", SqlDbType.NVarChar, 32).Value = provider;
        command.Parameters.Add("@EventType", SqlDbType.NVarChar, 64).Value = eventType;
        command.Parameters.Add("@Outcome", SqlDbType.NVarChar, 16).Value = outcome;
        command.Parameters.Add("@CorrelationId", SqlDbType.NVarChar, 64).Value =
            Activity.Current?.Id ?? Guid.NewGuid().ToString("N");
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static StoredAuthenticationUser ReadUser(SqlDataReader reader) => new(
        reader.GetGuid(0),
        reader.GetString(1),
        reader.GetString(2),
        reader.GetString(3),
        reader.GetString(4),
        reader.IsDBNull(5) ? null : reader.GetString(5),
        reader.GetBoolean(6),
        reader.GetInt32(7),
        reader.IsDBNull(8) ? null : reader.GetDateTime(8),
        reader.GetString(9),
        reader.GetString(10));

    private static AuthenticatedAccount ToAccount(StoredAuthenticationUser user, string role) => new(
        user.Id, user.UserName, user.DisplayName, user.Email, role, user.Department, user.Organization);

    private static string Normalize(string value) => value.Trim().ToUpperInvariant();

    private static bool IsSingleSupportedRole(IReadOnlyCollection<string> roles) =>
        roles.Count == 1 && SupportedRoles.Contains(roles.First());
}

public sealed class InitialAdministratorBootstrapper
{
    private readonly AuthenticationStore _store;

    public InitialAdministratorBootstrapper(AuthenticationStore store)
    {
        _store = store;
    }

    public async Task RunAsync(CancellationToken cancellationToken = default)
    {
        Console.Write("Initial administrator username: ");
        var userName = Console.ReadLine()?.Trim();
        if (string.IsNullOrWhiteSpace(userName) || userName.Length > 256)
            throw new InvalidOperationException("A username of 1-256 characters is required.");

        Console.Write("Initial administrator password: ");
        var password = ReadSecret();
        Console.Write("Confirm password: ");
        var confirmation = ReadSecret();
        if (!string.Equals(password, confirmation, StringComparison.Ordinal))
            throw new InvalidOperationException("The password confirmation does not match.");
        if (password.Length < 12 || password.Length > 256)
            throw new InvalidOperationException("The initial password must contain 12-256 characters.");

        var result = await _store.CreateInitialAdminAsync(userName, password, cancellationToken);
        Console.WriteLine(result == BootstrapResult.Created
            ? "Initial administrator created with the SystemAdmin role."
            : "That username already exists. No account or role assignment was changed.");
    }

    private static string ReadSecret()
    {
        if (Console.IsInputRedirected)
            return Console.ReadLine() ?? string.Empty;

        var value = new StringBuilder();
        while (true)
        {
            var key = Console.ReadKey(intercept: true);
            if (key.Key == ConsoleKey.Enter)
            {
                Console.WriteLine();
                return value.ToString();
            }

            if (key.Key == ConsoleKey.Backspace)
            {
                if (value.Length > 0)
                    value.Length--;
                continue;
            }

            if (!char.IsControl(key.KeyChar))
                value.Append(key.KeyChar);
        }
    }
}
