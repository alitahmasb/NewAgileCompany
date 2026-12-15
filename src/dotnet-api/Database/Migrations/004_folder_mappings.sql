SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT ON;
SET NOCOUNT ON;

-- Migration 004: Multi-user, multi-project Folder Mapping & Audit History (ADR-015, Priority 1).
-- Depends only on dbo.AppSchemaVersions & dbo.AppUsers (Migration 001) and dbo.projects (Migration 002).
-- Intentionally does NOT require or modify Migration 003 (documents tables) or VersionNumber = 3.
-- Path/workstation normalization is performed exclusively in the .NET backend; BIN2 collation enforces
-- exact normalized codepoint uniqueness (Windows/macOS case-normalized in backend; Linux case-preserving).

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.AppSchemaVersions', N'U') IS NULL
        THROW 51004, N'Prerequisite table dbo.AppSchemaVersions (Migration 001) is missing.', 1;

    IF OBJECT_ID(N'dbo.AppUsers', N'U') IS NULL
        THROW 51004, N'Prerequisite table dbo.AppUsers (Migration 001) is missing.', 1;

    IF OBJECT_ID(N'dbo.projects', N'U') IS NULL
        THROW 51004, N'Prerequisite table dbo.projects (Migration 002) is missing.', 1;

    IF OBJECT_ID(N'dbo.project_folder_mappings', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.project_folder_mappings
        (
            id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_project_folder_mappings PRIMARY KEY,
            project_id int NOT NULL,
            user_id uniqueidentifier NOT NULL,
            label nvarchar(128) NOT NULL,
            local_folder_path nvarchar(500) NOT NULL,
            normalized_folder_path nvarchar(500) COLLATE Latin1_General_BIN2 NOT NULL,
            workstation_name nvarchar(128) NOT NULL,
            normalized_workstation_name nvarchar(128) COLLATE Latin1_General_BIN2 NOT NULL,
            os_platform nvarchar(16) NOT NULL,
            is_active bit NOT NULL CONSTRAINT DF_project_folder_mappings_is_active DEFAULT 1,
            is_deleted bit NOT NULL CONSTRAINT DF_project_folder_mappings_is_deleted DEFAULT 0,
            deactivated_at_utc datetime2(7) NULL,
            deactivated_by_user_id uniqueidentifier NULL,
            deactivation_reason nvarchar(1000) NULL,
            deleted_at_utc datetime2(7) NULL,
            deleted_by_user_id uniqueidentifier NULL,
            deletion_reason nvarchar(1000) NULL,
            created_by_user_id uniqueidentifier NOT NULL,
            updated_by_user_id uniqueidentifier NOT NULL,
            created_at_utc datetime2(7) NOT NULL CONSTRAINT DF_project_folder_mappings_created_at_utc DEFAULT SYSUTCDATETIME(),
            updated_at_utc datetime2(7) NOT NULL CONSTRAINT DF_project_folder_mappings_updated_at_utc DEFAULT SYSUTCDATETIME(),
            CONSTRAINT FK_project_folder_mappings_project FOREIGN KEY (project_id)
                REFERENCES dbo.projects(id),
            CONSTRAINT FK_project_folder_mappings_user FOREIGN KEY (user_id)
                REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_project_folder_mappings_deactivated_by FOREIGN KEY (deactivated_by_user_id)
                REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_project_folder_mappings_deleted_by FOREIGN KEY (deleted_by_user_id)
                REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_project_folder_mappings_created_by FOREIGN KEY (created_by_user_id)
                REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_project_folder_mappings_updated_by FOREIGN KEY (updated_by_user_id)
                REFERENCES dbo.AppUsers(Id),
            CONSTRAINT CK_project_folder_mappings_os_platform CHECK (
                os_platform IN (N'Windows', N'Linux', N'MacOS')
            ),
            CONSTRAINT CK_project_folder_mappings_non_empty CHECK (
                LEN(LTRIM(RTRIM(label))) > 0
                AND LEN(LTRIM(RTRIM(local_folder_path))) > 0
                AND LEN(LTRIM(RTRIM(normalized_folder_path))) > 0
                AND LEN(LTRIM(RTRIM(workstation_name))) > 0
                AND LEN(LTRIM(RTRIM(normalized_workstation_name))) > 0
            ),
            CONSTRAINT CK_project_folder_mappings_deactivation CHECK (
                (is_active = 1 AND deactivated_at_utc IS NULL AND deactivated_by_user_id IS NULL AND deactivation_reason IS NULL)
                OR
                (is_active = 0 AND deactivated_at_utc IS NOT NULL AND deactivated_by_user_id IS NOT NULL)
            ),
            CONSTRAINT CK_project_folder_mappings_soft_delete CHECK (
                (is_deleted = 0 AND deleted_at_utc IS NULL AND deleted_by_user_id IS NULL AND deletion_reason IS NULL)
                OR
                (is_deleted = 1 AND is_active = 0 AND deleted_at_utc IS NOT NULL AND deleted_by_user_id IS NOT NULL)
            )
        );
    END;

    IF OBJECT_ID(N'dbo.project_folder_mapping_history', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.project_folder_mapping_history
        (
            id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_project_folder_mapping_history PRIMARY KEY,
            mapping_id int NOT NULL,
            actor_user_id uniqueidentifier NOT NULL,
            event_type nvarchar(32) NOT NULL,
            previous_project_id int NULL,
            new_project_id int NULL,
            previous_label nvarchar(128) NULL,
            new_label nvarchar(128) NULL,
            previous_local_folder_path nvarchar(500) NULL,
            new_local_folder_path nvarchar(500) NULL,
            previous_normalized_folder_path nvarchar(500) COLLATE Latin1_General_BIN2 NULL,
            new_normalized_folder_path nvarchar(500) COLLATE Latin1_General_BIN2 NULL,
            previous_workstation_name nvarchar(128) NULL,
            new_workstation_name nvarchar(128) NULL,
            previous_normalized_workstation_name nvarchar(128) COLLATE Latin1_General_BIN2 NULL,
            new_normalized_workstation_name nvarchar(128) COLLATE Latin1_General_BIN2 NULL,
            previous_os_platform nvarchar(16) NULL,
            new_os_platform nvarchar(16) NULL,
            previous_is_active bit NULL,
            new_is_active bit NULL,
            previous_is_deleted bit NULL,
            new_is_deleted bit NULL,
            note nvarchar(1000) NOT NULL CONSTRAINT DF_project_folder_mapping_history_note DEFAULT N'',
            occurred_at_utc datetime2(7) NOT NULL CONSTRAINT DF_project_folder_mapping_history_occurred_at_utc DEFAULT SYSUTCDATETIME(),
            CONSTRAINT FK_project_folder_mapping_history_mapping FOREIGN KEY (mapping_id)
                REFERENCES dbo.project_folder_mappings(id),
            CONSTRAINT FK_project_folder_mapping_history_actor FOREIGN KEY (actor_user_id)
                REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_project_folder_mapping_history_previous_project FOREIGN KEY (previous_project_id)
                REFERENCES dbo.projects(id),
            CONSTRAINT FK_project_folder_mapping_history_new_project FOREIGN KEY (new_project_id)
                REFERENCES dbo.projects(id),
            CONSTRAINT CK_project_folder_mapping_history_event CHECK (
                event_type IN (N'Created', N'Updated', N'Deactivated', N'Reactivated', N'SoftDeleted')
            ),
            CONSTRAINT CK_project_folder_mapping_history_previous_os CHECK (
                previous_os_platform IS NULL OR previous_os_platform IN (N'Windows', N'Linux', N'MacOS')
            ),
            CONSTRAINT CK_project_folder_mapping_history_new_os CHECK (
                new_os_platform IS NULL OR new_os_platform IN (N'Windows', N'Linux', N'MacOS')
            )
        );
    END;

    -- Filtered Unique Index: max key size = 16 + 256 + 1000 = 1272 bytes (<= 1700 byte SQL Server limit).
    -- Inactive rows remain reserved (is_deleted = 0); only soft-deleted rows (is_deleted = 1) release the path.
    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.project_folder_mappings')
          AND name = N'UX_project_folder_mappings_user_workstation_path'
    )
    BEGIN
        CREATE UNIQUE NONCLUSTERED INDEX UX_project_folder_mappings_user_workstation_path
            ON dbo.project_folder_mappings (user_id, normalized_workstation_name, normalized_folder_path)
            WHERE is_deleted = 0;
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.project_folder_mappings')
          AND name = N'IX_project_folder_mappings_user_deleted_updated'
    )
    BEGIN
        CREATE NONCLUSTERED INDEX IX_project_folder_mappings_user_deleted_updated
            ON dbo.project_folder_mappings (user_id, is_deleted, updated_at_utc DESC, id DESC);
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.project_folder_mappings')
          AND name = N'IX_project_folder_mappings_project_user_deleted'
    )
    BEGIN
        CREATE NONCLUSTERED INDEX IX_project_folder_mappings_project_user_deleted
            ON dbo.project_folder_mappings (project_id, user_id, is_deleted);
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM sys.indexes
        WHERE object_id = OBJECT_ID(N'dbo.project_folder_mapping_history')
          AND name = N'IX_project_folder_mapping_history_mapping_time'
    )
    BEGIN
        CREATE NONCLUSTERED INDEX IX_project_folder_mapping_history_mapping_time
            ON dbo.project_folder_mapping_history (mapping_id, occurred_at_utc DESC, id DESC);
    END;

    IF NOT EXISTS (SELECT 1 FROM dbo.AppSchemaVersions WHERE VersionNumber = 4)
        INSERT dbo.AppSchemaVersions (VersionNumber) VALUES (4);

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
