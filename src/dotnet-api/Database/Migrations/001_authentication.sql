SET XACT_ABORT ON;
SET NOCOUNT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.AppSchemaVersions', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.AppSchemaVersions
        (
            VersionNumber int NOT NULL CONSTRAINT PK_AppSchemaVersions PRIMARY KEY,
            AppliedAtUtc datetime2(7) NOT NULL CONSTRAINT DF_AppSchemaVersions_AppliedAtUtc DEFAULT SYSUTCDATETIME()
        );
    END;

    IF OBJECT_ID(N'dbo.AppUsers', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.AppUsers
        (
            Id uniqueidentifier NOT NULL CONSTRAINT PK_AppUsers PRIMARY KEY,
            UserName nvarchar(256) NOT NULL,
            NormalizedUserName nvarchar(256) NOT NULL,
            DisplayName nvarchar(256) NOT NULL,
            Email nvarchar(320) NULL,
            PasswordHash nvarchar(512) NULL,
            IsEnabled bit NOT NULL CONSTRAINT DF_AppUsers_IsEnabled DEFAULT 1,
            FailedLoginCount int NOT NULL CONSTRAINT DF_AppUsers_FailedLoginCount DEFAULT 0,
            LockoutEndUtc datetime2(7) NULL,
            Department nvarchar(128) NULL,
            Organization nvarchar(128) NULL,
            CreatedAtUtc datetime2(7) NOT NULL CONSTRAINT DF_AppUsers_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
            UpdatedAtUtc datetime2(7) NOT NULL CONSTRAINT DF_AppUsers_UpdatedAtUtc DEFAULT SYSUTCDATETIME(),
            LastLoginAtUtc datetime2(7) NULL,
            CONSTRAINT UQ_AppUsers_NormalizedUserName UNIQUE (NormalizedUserName),
            CONSTRAINT CK_AppUsers_FailedLoginCount CHECK (FailedLoginCount >= 0)
        );
    END;

    IF OBJECT_ID(N'dbo.AppRoles', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.AppRoles
        (
            Id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_AppRoles PRIMARY KEY,
            RoleName nvarchar(64) NOT NULL,
            NormalizedRoleName nvarchar(64) NOT NULL,
            CONSTRAINT UQ_AppRoles_NormalizedRoleName UNIQUE (NormalizedRoleName)
        );
    END;

    IF OBJECT_ID(N'dbo.AppUserRoles', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.AppUserRoles
        (
            UserId uniqueidentifier NOT NULL,
            RoleId int NOT NULL,
            AssignedAtUtc datetime2(7) NOT NULL CONSTRAINT DF_AppUserRoles_AssignedAtUtc DEFAULT SYSUTCDATETIME(),
            CONSTRAINT PK_AppUserRoles PRIMARY KEY (UserId, RoleId),
            CONSTRAINT FK_AppUserRoles_AppUsers FOREIGN KEY (UserId)
                REFERENCES dbo.AppUsers(Id) ON DELETE CASCADE,
            CONSTRAINT FK_AppUserRoles_AppRoles FOREIGN KEY (RoleId)
                REFERENCES dbo.AppRoles(Id) ON DELETE CASCADE
        );
    END;

    IF OBJECT_ID(N'dbo.AppExternalIdentities', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.AppExternalIdentities
        (
            Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_AppExternalIdentities PRIMARY KEY,
            UserId uniqueidentifier NOT NULL,
            Provider nvarchar(32) NOT NULL,
            NormalizedExternalId nvarchar(320) NOT NULL,
            CreatedAtUtc datetime2(7) NOT NULL CONSTRAINT DF_AppExternalIdentities_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
            CONSTRAINT FK_AppExternalIdentities_AppUsers FOREIGN KEY (UserId)
                REFERENCES dbo.AppUsers(Id) ON DELETE CASCADE,
            CONSTRAINT UQ_AppExternalIdentities_Provider_ExternalId
                UNIQUE (Provider, NormalizedExternalId)
        );
    END;

    IF OBJECT_ID(N'dbo.AppAuthenticationAudit', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.AppAuthenticationAudit
        (
            Id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_AppAuthenticationAudit PRIMARY KEY,
            UserId uniqueidentifier NULL,
            SubjectName nvarchar(256) NOT NULL,
            Provider nvarchar(32) NOT NULL,
            EventType nvarchar(64) NOT NULL,
            Outcome nvarchar(16) NOT NULL,
            CorrelationId nvarchar(64) NOT NULL,
            OccurredAtUtc datetime2(7) NOT NULL CONSTRAINT DF_AppAuthenticationAudit_OccurredAtUtc DEFAULT SYSUTCDATETIME(),
            CONSTRAINT FK_AppAuthenticationAudit_AppUsers FOREIGN KEY (UserId)
                REFERENCES dbo.AppUsers(Id) ON DELETE SET NULL,
            CONSTRAINT CK_AppAuthenticationAudit_Outcome CHECK (Outcome IN (N'Allowed', N'Denied'))
        );
    END;

    IF NOT EXISTS (SELECT 1 FROM dbo.AppRoles WHERE NormalizedRoleName = N'PROJECTMEMBER')
        INSERT dbo.AppRoles (RoleName, NormalizedRoleName) VALUES (N'ProjectMember', N'PROJECTMEMBER');
    IF NOT EXISTS (SELECT 1 FROM dbo.AppRoles WHERE NormalizedRoleName = N'PROJECTMANAGER')
        INSERT dbo.AppRoles (RoleName, NormalizedRoleName) VALUES (N'ProjectManager', N'PROJECTMANAGER');
    IF NOT EXISTS (SELECT 1 FROM dbo.AppRoles WHERE NormalizedRoleName = N'DEPARTMENTMANAGER')
        INSERT dbo.AppRoles (RoleName, NormalizedRoleName) VALUES (N'DepartmentManager', N'DEPARTMENTMANAGER');
    IF NOT EXISTS (SELECT 1 FROM dbo.AppRoles WHERE NormalizedRoleName = N'EXECUTIVE')
        INSERT dbo.AppRoles (RoleName, NormalizedRoleName) VALUES (N'Executive', N'EXECUTIVE');
    IF NOT EXISTS (SELECT 1 FROM dbo.AppRoles WHERE NormalizedRoleName = N'SYSTEMADMIN')
        INSERT dbo.AppRoles (RoleName, NormalizedRoleName) VALUES (N'SystemAdmin', N'SYSTEMADMIN');

    IF NOT EXISTS (SELECT 1 FROM dbo.AppSchemaVersions WHERE VersionNumber = 1)
        INSERT dbo.AppSchemaVersions (VersionNumber) VALUES (1);

    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.AppUserRoles')
          AND name = N'IX_AppUserRoles_RoleId')
        CREATE INDEX IX_AppUserRoles_RoleId ON dbo.AppUserRoles (RoleId, UserId);
    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.AppExternalIdentities')
          AND name = N'IX_AppExternalIdentities_UserId')
        CREATE INDEX IX_AppExternalIdentities_UserId ON dbo.AppExternalIdentities (UserId);
    IF NOT EXISTS (
        SELECT 1 FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.AppAuthenticationAudit')
          AND name = N'IX_AppAuthenticationAudit_UserId_OccurredAtUtc')
        CREATE INDEX IX_AppAuthenticationAudit_UserId_OccurredAtUtc
            ON dbo.AppAuthenticationAudit (UserId, OccurredAtUtc DESC);

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
