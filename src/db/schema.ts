import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  vector,
} from 'drizzle-orm/pg-core';

// Users & RBAC/ABAC Context (ADR-009, SEC-001 least-privilege default: ProjectMember)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  role: text('role').notNull().default('ProjectMember'), // ProjectMember | ProjectManager | DepartmentManager | Executive | SystemAdmin
  department: text('department').notNull().default('Enterprise IT'),
  organization: text('organization').notNull().default('Headquarters'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Projects (SUB-01: Type A Internal vs Type B Outsourced + Dual Web/LocalFolder Creation with Expert Approval)
export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  projectType: text('project_type').notNull(), // Internal | Outsourced
  status: text('status').notNull().default('Active'), // Active | AtRisk | OnHold | Completed
  approvalStatus: text('approval_status').notNull().default('Approved'), // PendingApproval | Approved | Rejected
  sourceChannel: text('source_channel').notNull().default('Web'), // Web | LocalFolder
  localFolderPath: text('local_folder_path').notNull().default(''),
  approvedByUid: text('approved_by_uid'),
  approvedAt: timestamp('approved_at'),
  reviewNote: text('review_note').notNull().default(''),
  accessScope: text('access_scope').notNull().default('Project'), // Personal | Project | Department | Organization | System
  department: text('department').notNull().default('Enterprise IT'),
  sponsor: text('sponsor').notNull().default(''),
  description: text('description').notNull().default(''),
  // Type A (Internal) fields
  jiraKeys: text('jira_keys').notNull().default(''),
  internalBudget: text('internal_budget').notNull().default(''),
  // Type B (Outsourced) summary field
  contractorName: text('contractor_name').notNull().default(''),
  progressPct: integer('progress_pct').notNull().default(0),
  ownerUid: text('owner_uid')
    .notNull()
    .references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// User Admin Local Folder Roots (Folder Intelligence — SUB-02 / Admin Console)
export const userFolderRoots = pgTable('user_folder_roots', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  rootPath: text('root_path').notNull(),
  osPlatform: text('os_platform').notNull().default('Windows'), // Windows | Linux | MacOS
  ocrMode: text('ocr_mode').notNull().default('auto'), // auto | full | off
  ocrProfile: text('ocr_profile').notNull().default('pdf_ocr_hybrid_v5.4.0'),
  isActive: boolean('is_active').notNull().default(true),
  lastScannedAt: timestamp('last_scanned_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Mapping between User Local Subfolders and System Projects
export const projectFolderMappings = pgTable('project_folder_mappings', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  folderRootId: integer('folder_root_id')
    .notNull()
    .references(() => userFolderRoots.id, { onDelete: 'cascade' }),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  folderName: text('folder_name').notNull(),
  relativePath: text('relative_path').notNull(),
  fullPath: text('full_path').notNull(),
  mappingStatus: text('mapping_status').notNull().default('Unmapped'), // Unmapped | Mapped | PendingProjectApproval
  discoveredFileCount: integer('discovered_file_count').notNull().default(0),
  discoveredPdfCount: integer('discovered_pdf_count').notNull().default(0),
  lastScannedAt: timestamp('last_scanned_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Project Memberships (RBAC/ABAC)
export const projectMembers = pgTable('project_members', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  userUid: text('user_uid')
    .notNull()
    .references(() => users.uid),
  memberEmail: text('member_email').notNull(),
  memberRole: text('member_role').notNull().default('ProjectMember'),
  addedAt: timestamp('added_at').defaultNow().notNull(),
});

// Contracts & Sub-entities summary (SUB-03 — Outsourced Type B)
export const contracts = pgTable('contracts', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  contractNumber: text('contract_number').notNull(),
  contractorName: text('contractor_name').notNull(),
  title: text('title').notNull(),
  valueAmount: integer('value_amount').notNull().default(0),
  currency: text('currency').notNull().default('USD'),
  startDate: text('start_date').notNull().default(''),
  expiryDate: text('expiry_date').notNull().default(''),
  status: text('status').notNull().default('Active'), // Active | NearExpiry | Expired | AmendmentPending
  amendmentsCount: integer('amendments_count').notNull().default(0),
  guaranteeAmount: integer('guarantee_amount').notNull().default(0),
  guaranteeExpiry: text('guarantee_expiry').notNull().default(''),
  paidAmount: integer('paid_amount').notNull().default(0),
  deliverablesCompleted: integer('deliverables_completed').notNull().default(0),
  deliverablesTotal: integer('deliverables_total').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Documents & Versions (SUB-02 + ADR-010 SHA-256 Deduplication)
export const documents = pgTable('documents', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  docType: text('doc_type').notNull().default('PDF'), // PDF | Word | Excel | PowerPoint | Email | Voice | Image
  accessScope: text('access_scope').notNull().default('Project'), // Personal | Project | Department | Organization | System
  classification: text('classification').notNull().default('Technical'),
  tags: text('tags').notNull().default(''),
  processingStatus: text('processing_status').notNull().default('Processed'), // Queued | Processed | Duplicate | Failed
  createdByUid: text('created_by_uid')
    .notNull()
    .references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const documentVersions = pgTable('document_versions', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  versionNumber: integer('version_number').notNull().default(1),
  fileName: text('file_name').notNull(),
  sha256Hash: text('sha256_hash').notNull(),
  contentText: text('content_text').notNull(),
  byteSize: integer('byte_size').notNull().default(0),
  sourceFolder: text('source_folder').notNull().default('/uploads'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// RAG Chunks + preview vector column (Target ADR-011 uses physically separate SQLite + sqlite-vec)
export const documentChunks = pgTable('document_chunks', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  documentId: integer('document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  versionId: integer('version_id')
    .notNull()
    .references(() => documentVersions.id, { onDelete: 'cascade' }),
  accessScope: text('access_scope').notNull().default('Project'),
  chunkIndex: integer('chunk_index').notNull(),
  content: text('content').notNull(),
  embedding: vector('embedding', { dimensions: 768 }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Actions (SUB-05 — exact 6 SPS statuses)
export const actions = pgTable('actions', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  status: text('status').notNull().default('Open'), // Open | InProgress | Blocked | Delayed | Completed | Cancelled
  ownerName: text('owner_name').notNull().default(''),
  dueDate: text('due_date').notNull().default(''),
  sourceType: text('source_type').notNull().default('Manual'), // Manual | Meeting | Email | Document
  sourceReference: text('source_reference').notNull().default(''),
  isAiCandidate: boolean('is_ai_candidate').notNull().default(false),
  approvedByUid: text('approved_by_uid'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Meetings & Speech Intelligence (SUB-04)
export const meetings = pgTable('meetings', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  meetingDate: text('meeting_date').notNull().default(''),
  attendees: text('attendees').notNull().default(''),
  audioFileName: text('audio_file_name').notNull().default(''),
  transcript: text('transcript').notNull().default(''),
  summary: text('summary').notNull().default(''),
  decisionsJson: text('decisions_json').notNull().default('[]'),
  createdByUid: text('created_by_uid')
    .notNull()
    .references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Risks (SUB-13 — exact 7 SPS categories)
export const risks = pgTable('risks', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  category: text('category').notNull(), // Contract | Schedule | Dependency | Resource | Knowledge | Vendor | Governance
  severity: text('severity').notNull().default('Medium'), // Low | Medium | High | Critical
  description: text('description').notNull().default(''),
  sourceReference: text('source_reference').notNull().default(''),
  reviewStatus: text('review_status').notNull().default('Candidate'), // Candidate | Confirmed | Dismissed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Smart Worklist (EPIC-14 — exact 6 SPS reasons)
export const worklists = pgTable('worklists', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  reason: text('reason').notNull(), // Unknown Attendees | Unknown Meeting Time | Missing Contract Data | Missing Action Owner | Data Conflict | Missing Metadata
  sourceEntityType: text('source_entity_type').notNull(),
  sourceEntityId: integer('source_entity_id'),
  summary: text('summary').notNull(),
  status: text('status').notNull().default('Open'), // Open | Resolved
  resolutionNote: text('resolution_note').notNull().default(''),
  resolvedByUid: text('resolved_by_uid'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at'),
});

// Reports & Presentations (SUB-11 & SUB-12)
export const reports = pgTable('reports', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id').references(() => projects.id, {
    onDelete: 'cascade',
  }),
  reportType: text('report_type').notNull(), // Executive | ProjectHealth | Contract | Risk | Delay | Meeting | Comparative
  outputFormat: text('output_format').notNull().default('ExecutiveSummary'), // ExecutiveSummary | Blueprint | PowerPointOutline | WordOutline | Diagram
  title: text('title').notNull(),
  contentMarkdown: text('content_markdown').notNull(),
  citationsJson: text('citations_json').notNull().default('[]'),
  generatedByUid: text('generated_by_uid')
    .notNull()
    .references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Security Audit Logs (Never stores raw secrets, bearer tokens, or raw sensitive prompts)
export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUid: text('actor_uid').notNull(),
  operation: text('operation').notNull(),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  outcome: text('outcome').notNull(), // Allowed | Denied | Error
  correlationId: text('correlation_id').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
