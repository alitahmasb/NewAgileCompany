SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
SET XACT_ABORT ON;
SET NOCOUNT ON;

BEGIN TRY
    BEGIN TRANSACTION;

    IF OBJECT_ID(N'dbo.projects', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.projects
        (
            id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_projects PRIMARY KEY,
            code nvarchar(64) NOT NULL,
            name nvarchar(256) NOT NULL,
            project_type nvarchar(32) NOT NULL,
            status nvarchar(32) NOT NULL CONSTRAINT DF_projects_status DEFAULT N'Active',
            approval_status nvarchar(32) NOT NULL CONSTRAINT DF_projects_approval_status DEFAULT N'Approved',
            source_channel nvarchar(32) NOT NULL CONSTRAINT DF_projects_source_channel DEFAULT N'Web',
            access_scope nvarchar(32) NOT NULL CONSTRAINT DF_projects_access_scope DEFAULT N'Project',
            department nvarchar(128) NOT NULL CONSTRAINT DF_projects_department DEFAULT N'',
            sponsor nvarchar(256) NOT NULL CONSTRAINT DF_projects_sponsor DEFAULT N'',
            description nvarchar(max) NOT NULL CONSTRAINT DF_projects_description DEFAULT N'',
            jira_keys nvarchar(256) NOT NULL CONSTRAINT DF_projects_jira_keys DEFAULT N'',
            internal_budget nvarchar(128) NOT NULL CONSTRAINT DF_projects_internal_budget DEFAULT N'',
            contractor_name nvarchar(256) NOT NULL CONSTRAINT DF_projects_contractor_name DEFAULT N'',
            local_folder_path nvarchar(1024) NOT NULL CONSTRAINT DF_projects_local_folder_path DEFAULT N'',
            progress_pct int NOT NULL CONSTRAINT DF_projects_progress_pct DEFAULT 0,
            owner_uid nvarchar(128) NOT NULL,
            owner_user_id uniqueidentifier NULL,
            created_at datetime2(7) NOT NULL CONSTRAINT DF_projects_created_at DEFAULT SYSUTCDATETIME(),
            updated_at datetime2(7) NOT NULL CONSTRAINT DF_projects_updated_at DEFAULT SYSUTCDATETIME(),
            CONSTRAINT UQ_projects_code UNIQUE (code),
            CONSTRAINT CK_projects_type CHECK (project_type IN (N'Internal', N'Outsourced')),
            CONSTRAINT CK_projects_progress CHECK (progress_pct BETWEEN 0 AND 100),
            CONSTRAINT FK_projects_owner FOREIGN KEY (owner_user_id) REFERENCES dbo.AppUsers(Id)
        );
    END;

    IF OBJECT_ID(N'dbo.project_members', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.project_members
        (
            project_id int NOT NULL,
            user_id uniqueidentifier NOT NULL,
            user_uid AS CONVERT(nvarchar(36), user_id) PERSISTED,
            role_code nvarchar(64) NOT NULL CONSTRAINT DF_project_members_role DEFAULT N'ProjectMember',
            is_active bit NOT NULL CONSTRAINT DF_project_members_is_active DEFAULT 1,
            added_by_user_id uniqueidentifier NOT NULL,
            created_at_utc datetime2(7) NOT NULL CONSTRAINT DF_project_members_created_at DEFAULT SYSUTCDATETIME(),
            deactivated_at_utc datetime2(7) NULL,
            deactivated_by_user_id uniqueidentifier NULL,
            deactivation_reason nvarchar(1000) NULL,
            CONSTRAINT PK_project_members PRIMARY KEY (project_id, user_id),
            CONSTRAINT FK_project_members_project FOREIGN KEY (project_id) REFERENCES dbo.projects(id),
            CONSTRAINT FK_project_members_user FOREIGN KEY (user_id) REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_project_members_added_by FOREIGN KEY (added_by_user_id) REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_project_members_deactivated_by FOREIGN KEY (deactivated_by_user_id) REFERENCES dbo.AppUsers(Id),
            CONSTRAINT CK_project_members_deactivation CHECK (
                (is_active = 1 AND deactivated_at_utc IS NULL AND deactivated_by_user_id IS NULL)
                OR (is_active = 0 AND deactivated_at_utc IS NOT NULL AND deactivated_by_user_id IS NOT NULL)
            )
        );
    END;

    IF OBJECT_ID(N'dbo.project_member_history', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.project_member_history
        (
            id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_project_member_history PRIMARY KEY,
            project_id int NOT NULL,
            user_id uniqueidentifier NOT NULL,
            actor_user_id uniqueidentifier NOT NULL,
            event_type nvarchar(32) NOT NULL,
            role_code nvarchar(64) NOT NULL,
            note nvarchar(1000) NOT NULL CONSTRAINT DF_project_member_history_note DEFAULT N'',
            occurred_at_utc datetime2(7) NOT NULL CONSTRAINT DF_project_member_history_occurred DEFAULT SYSUTCDATETIME(),
            CONSTRAINT FK_project_member_history_project FOREIGN KEY (project_id) REFERENCES dbo.projects(id),
            CONSTRAINT FK_project_member_history_user FOREIGN KEY (user_id) REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_project_member_history_actor FOREIGN KEY (actor_user_id) REFERENCES dbo.AppUsers(Id),
            CONSTRAINT CK_project_member_history_event CHECK (event_type IN (N'Added', N'Reactivated', N'Deactivated'))
        );
    END;

    IF OBJECT_ID(N'dbo.actions', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.actions
        (
            id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_actions PRIMARY KEY,
            project_id int NOT NULL,
            title nvarchar(256) NOT NULL,
            description nvarchar(max) NOT NULL CONSTRAINT DF_actions_description DEFAULT N'',
            status nvarchar(32) NOT NULL CONSTRAINT DF_actions_status DEFAULT N'Open',
            priority nvarchar(16) NOT NULL CONSTRAINT DF_actions_priority DEFAULT N'Medium',
            assigned_to_user_id uniqueidentifier NULL,
            owner_name nvarchar(256) NOT NULL CONSTRAINT DF_actions_owner_name DEFAULT N'',
            due_date datetime2(7) NULL,
            source_type nvarchar(32) NOT NULL,
            source_reference nvarchar(1024) NOT NULL CONSTRAINT DF_actions_source_reference DEFAULT N'',
            evidence_text nvarchar(max) NOT NULL CONSTRAINT DF_actions_evidence_text DEFAULT N'',
            confidence decimal(5,4) NULL,
            is_ai_candidate bit NOT NULL CONSTRAINT DF_actions_is_ai_candidate DEFAULT 0,
            review_status nvarchar(32) NOT NULL CONSTRAINT DF_actions_review_status DEFAULT N'NotRequired',
            created_by_user_id uniqueidentifier NOT NULL,
            reviewed_by_user_id uniqueidentifier NULL,
            reviewed_at_utc datetime2(7) NULL,
            created_at datetime2(7) NOT NULL CONSTRAINT DF_actions_created_at DEFAULT SYSUTCDATETIME(),
            updated_at datetime2(7) NOT NULL CONSTRAINT DF_actions_updated_at DEFAULT SYSUTCDATETIME(),
            CONSTRAINT FK_actions_project FOREIGN KEY (project_id) REFERENCES dbo.projects(id),
            CONSTRAINT FK_actions_assignee FOREIGN KEY (assigned_to_user_id) REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_actions_creator FOREIGN KEY (created_by_user_id) REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_actions_reviewer FOREIGN KEY (reviewed_by_user_id) REFERENCES dbo.AppUsers(Id),
            CONSTRAINT CK_actions_status CHECK (status IN (N'Open', N'InProgress', N'Blocked', N'Delayed', N'Completed', N'Cancelled')),
            CONSTRAINT CK_actions_priority CHECK (priority IN (N'Critical', N'High', N'Medium', N'Low')),
            CONSTRAINT CK_actions_source_type CHECK (source_type IN (N'Manual', N'Email', N'Meeting', N'Contract', N'Document')),
            CONSTRAINT CK_actions_review_status CHECK (review_status IN (N'NotRequired', N'PendingApproval', N'Approved', N'Rejected')),
            CONSTRAINT CK_actions_confidence CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
            CONSTRAINT CK_actions_review_gate CHECK (
                (is_ai_candidate = 0 AND review_status = N'NotRequired' AND confidence IS NULL)
                OR
                (is_ai_candidate = 1 AND review_status IN (N'PendingApproval', N'Approved', N'Rejected')
                    AND source_type <> N'Manual' AND confidence IS NOT NULL)
            ),
            CONSTRAINT CK_actions_unapproved_unassigned CHECK (
                review_status <> N'PendingApproval' OR assigned_to_user_id IS NULL
            )
        );
    END;

    IF OBJECT_ID(N'dbo.action_history', N'U') IS NULL
    BEGIN
        CREATE TABLE dbo.action_history
        (
            id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_action_history PRIMARY KEY,
            action_id int NOT NULL,
            actor_user_id uniqueidentifier NOT NULL,
            event_type nvarchar(40) NOT NULL,
            previous_status nvarchar(32) NULL,
            new_status nvarchar(32) NULL,
            previous_priority nvarchar(16) NULL,
            new_priority nvarchar(16) NULL,
            previous_assignee_user_id uniqueidentifier NULL,
            new_assignee_user_id uniqueidentifier NULL,
            previous_review_status nvarchar(32) NULL,
            new_review_status nvarchar(32) NULL,
            previous_title nvarchar(256) NULL,
            new_title nvarchar(256) NULL,
            previous_description nvarchar(max) NULL,
            new_description nvarchar(max) NULL,
            previous_source_reference nvarchar(1024) NULL,
            new_source_reference nvarchar(1024) NULL,
            previous_evidence_text nvarchar(max) NULL,
            new_evidence_text nvarchar(max) NULL,
            previous_confidence decimal(5,4) NULL,
            new_confidence decimal(5,4) NULL,
            note nvarchar(2000) NOT NULL CONSTRAINT DF_action_history_note DEFAULT N'',
            occurred_at_utc datetime2(7) NOT NULL CONSTRAINT DF_action_history_occurred DEFAULT SYSUTCDATETIME(),
            CONSTRAINT FK_action_history_action FOREIGN KEY (action_id) REFERENCES dbo.actions(id),
            CONSTRAINT FK_action_history_actor FOREIGN KEY (actor_user_id) REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_action_history_previous_assignee FOREIGN KEY (previous_assignee_user_id) REFERENCES dbo.AppUsers(Id),
            CONSTRAINT FK_action_history_new_assignee FOREIGN KEY (new_assignee_user_id) REFERENCES dbo.AppUsers(Id)
        );
    END;

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.project_members') AND name = N'IX_project_members_user_active')
        CREATE INDEX IX_project_members_user_active ON dbo.project_members(user_id, is_active, project_id);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.project_member_history') AND name = N'IX_project_member_history_project_time')
        CREATE INDEX IX_project_member_history_project_time ON dbo.project_member_history(project_id, occurred_at_utc DESC);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.actions') AND name = N'IX_actions_project_status')
        CREATE INDEX IX_actions_project_status ON dbo.actions(project_id, review_status, status);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.actions') AND name = N'IX_actions_assignee_due')
        CREATE INDEX IX_actions_assignee_due ON dbo.actions(assigned_to_user_id, due_date);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.action_history') AND name = N'IX_action_history_action_time')
        CREATE INDEX IX_action_history_action_time ON dbo.action_history(action_id, occurred_at_utc DESC);

    IF OBJECT_ID(N'dbo.AppSchemaVersions', N'U') IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM dbo.AppSchemaVersions WHERE VersionNumber = 2)
        INSERT dbo.AppSchemaVersions (VersionNumber) VALUES (2);

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
