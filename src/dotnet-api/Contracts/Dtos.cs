using System.Text.Json.Serialization;

namespace ProjectIntelligence.Api.Contracts;

public enum ProjectType { Internal, Outsourced }

public enum AccessScope { Personal, Project, Department, Organization, System }

public enum ActionStatus { Open, InProgress, Blocked, Delayed, Completed, Cancelled }

public enum RiskCategory { Contract, Schedule, Dependency, Resource, Knowledge, Vendor, Governance }

public record CreateProjectRequest(
    string Code,
    string Name,
    ProjectType ProjectType,
    AccessScope AccessScope = AccessScope.Project,
    string Department = "Enterprise IT",
    string? Description = null,
    string? JiraKeys = null,
    string? InternalBudget = null,
    string? ContractorName = null
);

public record ProjectResponse(
    int Id,
    string Code,
    string Name,
    string ProjectType,
    string Status,
    string AccessScope,
    string Department,
    int ProgressPct,
    DateTime CreatedAt,
    DateTime UpdatedAt
);

public record CreateActionRequest(
    string Title,
    string? Description,
    string? OwnerName,
    string? DueDate,
    string? SourceReference
);

public record UpdateActionStatusRequest(
    [property: JsonConverter(typeof(JsonStringEnumConverter))] ActionStatus Status,
    string? Reason = null);

public record ActionResponse(
    int Id,
    int ProjectId,
    string Title,
    string Status,
    string OwnerName,
    string DueDate,
    bool IsAiCandidate,
    string SourceReference
);

public record DocumentIngestRequest(
    string Title,
    string DocType,
    string FileName,
    string ContentText,
    AccessScope AccessScope = AccessScope.Project
);

public record DocumentResponse(
    int Id,
    int ProjectId,
    string Title,
    string DocType,
    string AccessScope,
    string ProcessingStatus,
    string Sha256Hash,
    int ChunkCount
);

public record ChatQueryRequest(string Question);

public record CitationDto(
    int DocumentId,
    int VersionId,
    string DocumentTitle,
    string AccessScope,
    string Excerpt,
    double SimilarityScore
);

public record ChatAnswerResponse(
    string Answer,
    string AnswerStatus,
    IReadOnlyList<CitationDto> Citations,
    DateTime AsOf,
    string TraceId
);

public record ResolveWorklistItemRequest(string ResolutionNote);

public record CreateReportRequest(string ReportType, string OutputFormat = "ExecutiveSummary");
