export type ProjectType = 'Internal' | 'Outsourced';
export type AccessScope = 'Personal' | 'Project' | 'Department' | 'Organization' | 'System';
export type ApprovalStatus = 'PendingApproval' | 'Approved' | 'Rejected';
export type SourceChannel = 'Web' | 'LocalFolder';
export type ActionStatus =
  | 'Open'
  | 'InProgress'
  | 'Blocked'
  | 'Delayed'
  | 'Completed'
  | 'Cancelled';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: 'ProjectMember' | 'ProjectManager' | 'DepartmentManager' | 'Executive' | 'SystemAdmin';
  department: string;
  organization: string;
}

export interface AuthenticatedUser {
  id: string;
  uid: string;
  username: string;
  email: string;
  displayName: string;
  role: UserProfile['role'];
  department: string;
  organization: string;
}

export interface AuthenticatedSession {
  user: AuthenticatedUser;
  capabilities: UserCapabilities;
}

export interface UserCapabilities {
  canReviewProjects: boolean;
}

export interface ProjectCounts {
  actions: number;
  delayedActions: number;
  risks: number;
  openWorklist: number;
  documents: number;
}

export interface ProjectSummary {
  id: number;
  code: string;
  name: string;
  projectType: ProjectType;
  status: string;
  approvalStatus: ApprovalStatus;
  sourceChannel: SourceChannel;
  localFolderPath: string;
  approvedByUid?: string | null;
  approvedAt?: string | null;
  reviewNote?: string;
  accessScope: AccessScope;
  department: string;
  sponsor: string;
  description: string;
  jiraKeys: string;
  internalBudget: string;
  contractorName: string;
  progressPct: number;
  ownerUid: string;
  createdAt: string;
  updatedAt: string;
  counts?: ProjectCounts;
}

export interface UserFolderRoot {
  id: number;
  userUid: string;
  label: string;
  rootPath: string;
  osPlatform: 'Windows' | 'Linux' | 'MacOS';
  ocrMode: 'auto' | 'full' | 'off';
  ocrProfile: string;
  isActive: boolean;
  lastScannedAt: string | null;
  createdAt: string;
}

export interface ProjectFolderMapping {
  id: number;
  userUid: string;
  folderRootId: number;
  projectId: number | null;
  folderName: string;
  relativePath: string;
  fullPath: string;
  mappingStatus: 'Unmapped' | 'Mapped' | 'PendingProjectApproval';
  discoveredFileCount: number;
  discoveredPdfCount: number;
  lastScannedAt: string;
  createdAt: string;
}

export interface OcrEngineProfile {
  engine: string;
  version: string;
  default_lang: string;
  effective_lang: string;
  pymupdf_available: boolean;
  pymupdf_version: string | null;
  tesseract_ready: boolean;
  tesseract_diagnostic: string;
  table_line_removal_available: boolean;
  modes: string[];
  features: string[];
}

export interface PortfolioKpis {
  totalProjects: number;
  overdueOrDelayedActions: number;
  openRisks: number;
  openWorklistItems: number;
  nearExpiryContracts: number;
}

export interface ContractRecord {
  id: number;
  projectId: number;
  contractNumber: string;
  contractorName: string;
  title: string;
  valueAmount: number;
  currency: string;
  startDate: string;
  expiryDate: string;
  status: string;
  amendmentsCount: number;
  guaranteeAmount: number;
  guaranteeExpiry: string;
  paidAmount: number;
  deliverablesCompleted: number;
  deliverablesTotal: number;
}

export interface DocumentVersionRecord {
  id: number;
  documentId: number;
  versionNumber: number;
  fileName: string;
  sha256Hash: string;
  contentText: string;
  byteSize: number;
  sourceFolder: string;
  createdAt: string;
}

export interface DocumentRecord {
  id: number;
  projectId: number;
  title: string;
  docType: string;
  accessScope: AccessScope;
  classification: string;
  tags: string;
  processingStatus: string;
  createdByUid: string;
  createdAt: string;
  latestVersion: DocumentVersionRecord | null;
  chunkCount: number;
  embeddedChunkCount: number;
}

export interface ActionRecord {
  id: number;
  projectId: number;
  title: string;
  description: string;
  status: ActionStatus;
  ownerName: string;
  dueDate: string;
  sourceType: string;
  sourceReference: string;
  isAiCandidate: boolean;
  approvedByUid: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MeetingRecord {
  id: number;
  projectId: number;
  title: string;
  meetingDate: string;
  attendees: string;
  audioFileName: string;
  transcript: string;
  summary: string;
  decisions: string[];
  createdAt: string;
}

export interface RiskRecord {
  id: number;
  projectId: number;
  title: string;
  category: string;
  severity: string;
  description: string;
  sourceReference: string;
  reviewStatus: 'Candidate' | 'Confirmed' | 'Dismissed';
  createdAt: string;
}

export interface WorklistRecord {
  id: number;
  projectId: number;
  reason: string;
  sourceEntityType: string;
  sourceEntityId: number | null;
  summary: string;
  status: 'Open' | 'Resolved';
  resolutionNote: string;
  resolvedByUid: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ReportRecord {
  id: number;
  projectId: number | null;
  reportType: string;
  outputFormat: string;
  title: string;
  contentMarkdown: string;
  citationsJson: string;
  generatedByUid: string;
  createdAt: string;
}

export interface KnowledgeGraphData {
  nodes: Array<{ id: string; type: string; label: string; meta: string }>;
  edges: Array<{ from: string; to: string; relation: string }>;
}

export interface Project360Data {
  project: ProjectSummary;
  members: Array<{ id: number; memberEmail: string; memberRole: string }>;
  contracts: ContractRecord[];
  documents: DocumentRecord[];
  actions: ActionRecord[];
  meetings: MeetingRecord[];
  risks: RiskRecord[];
  worklist: WorklistRecord[];
  reports: ReportRecord[];
  knowledgeGraph: KnowledgeGraphData;
}

export interface CitationDto {
  chunkId: number;
  documentId: number;
  versionId: number;
  documentTitle: string;
  accessScope: string;
  excerpt: string;
  similarityScore: number;
}

export interface ChatAnswerResponse {
  answer: string;
  answerStatus: 'Grounded' | 'InsufficientEvidence';
  citations: CitationDto[];
  authorizedDocumentCount: number;
  asOf: string;
  traceId: string;
}
