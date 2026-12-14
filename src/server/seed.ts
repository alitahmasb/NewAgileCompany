import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  actions,
  contracts,
  documentChunks,
  documentVersions,
  documents,
  meetings,
  projectMembers,
  projects,
  risks,
  worklists,
} from '../db/schema.ts';
import type { DbUser } from '../db/users.ts';
import { embedText } from './gemini.ts';
import { runPythonTool, type HashAndChunkResult } from './pythonTools.ts';

async function ingestSeedDoc(params: {
  projectId: number;
  ownerUid: string;
  title: string;
  docType: string;
  accessScope: string;
  fileName: string;
  sourceFolder: string;
  contentText: string;
}) {
  const analysis = await runPythonTool<HashAndChunkResult>('hash_and_chunk', {
    content: params.contentText,
  });

  const [doc] = await db
    .insert(documents)
    .values({
      projectId: params.projectId,
      title: params.title,
      docType: params.docType,
      accessScope: params.accessScope,
      classification: analysis.classification,
      tags: analysis.tags,
      processingStatus: 'Processed',
      createdByUid: params.ownerUid,
    })
    .returning();

  const [ver] = await db
    .insert(documentVersions)
    .values({
      documentId: doc.id,
      versionNumber: 1,
      fileName: params.fileName,
      sha256Hash: analysis.sha256Hash,
      contentText: params.contentText,
      byteSize: analysis.byteSize,
      sourceFolder: params.sourceFolder,
    })
    .returning();

  for (const ch of analysis.chunks) {
    let vectorValues: number[] | null = null;
    try {
      vectorValues = await embedText(`${params.title}\n\n${ch.content}`);
    } catch {
      // Allow seed to complete even if GEMINI_API_KEY is not attached yet
      vectorValues = null;
    }
    await db.insert(documentChunks).values({
      projectId: params.projectId,
      documentId: doc.id,
      versionId: ver.id,
      accessScope: params.accessScope,
      chunkIndex: ch.chunkIndex,
      content: ch.content,
      embedding: vectorValues,
    });
  }

  return doc;
}

/**
 * Seeds explicit demonstration fixtures (Agrino Outsourced Type B + IAM Internal Type A)
 * scoped strictly to the authenticated caller so they can immediately test Project 360,
 * Authorization-First RAG, SHA-256 dedup, Python meeting/risk tools, and Smart Worklist.
 */
export async function seedSampleWorkspaceForUser(user: DbUser) {
  const existing = await db
    .select()
    .from(projects)
    .where(eq(projects.ownerUid, user.uid));

  if (existing.length > 0) {
    return { alreadySeeded: true, projectCount: existing.length };
  }

  // 1. Outsourced Project (Type B): Agrino Core Platform
  const [agrino] = await db
    .insert(projects)
    .values({
      code: 'PRJ-AGR-01',
      name: 'Agrino Core Platform',
      projectType: 'Outsourced',
      status: 'AtRisk',
      accessScope: 'Project',
      department: user.department || 'Enterprise IT',
      sponsor: 'VP of Digital Supply Chain',
      description:
        'Enterprise agri-supply ERP integration and farmer portal delivered with an external vendor under fixed-milestone contract CNT-2026-014.',
      contractorName: 'Parsian Digital Systems Co.',
      progressPct: 64,
      ownerUid: user.uid,
    })
    .returning();

  await db.insert(projectMembers).values({
    projectId: agrino.id,
    userUid: user.uid,
    memberEmail: user.email,
    memberRole: 'ProjectManager',
  });

  await db.insert(contracts).values({
    projectId: agrino.id,
    contractNumber: 'CNT-2026-014',
    contractorName: 'Parsian Digital Systems Co.',
    title: 'Agrino Core Platform Implementation & SLA',
    valueAmount: 480000,
    currency: 'USD',
    startDate: '2026-01-15',
    expiryDate: '2026-12-20',
    status: 'NearExpiry',
    amendmentsCount: 1,
    guaranteeAmount: 48000,
    guaranteeExpiry: '2027-01-31',
    paidAmount: 240000,
    deliverablesCompleted: 4,
    deliverablesTotal: 9,
  });

  await ingestSeedDoc({
    projectId: agrino.id,
    ownerUid: user.uid,
    title: 'Agrino Phase 2 Master Schedule & Architecture Baseline',
    docType: 'PDF',
    accessScope: 'Project',
    fileName: 'agrino-phase2-baseline-v1.pdf',
    sourceFolder: '/shared/agrino/architecture',
    contentText:
      'Agrino Core Platform Phase 2 covers telemetry ingestion, warehouse inventory synchronization, and mobile field orders. According to the approved Steering Committee baseline, Phase 2 production go-live is scheduled for 2026-12-10.\n\nIntegration with the legacy warehouse SOAP gateway requires VPN peering approval from Network Security before UAT can start. Contractor Parsian Digital Systems Co. is responsible for delivering 9 contractual milestones; currently 4 of 9 deliverables have passed acceptance testing.',
  });

  await ingestSeedDoc({
    projectId: agrino.id,
    ownerUid: user.uid,
    title: 'Contractor Status Memo — November Delivery Review',
    docType: 'Email',
    accessScope: 'Project',
    fileName: 'outlook-parsian-nov-review.eml',
    sourceFolder: '/outlook/agrino',
    contentText:
      'Subject: Agrino Phase 2 Delivery Update & Go-Live Date\n\nParsian Digital Systems Co. reported a 3-week slip on Deliverable #5 (Mobile Offline Sync API) due to unresolved schema changes from the logistics team. In this memo, the contractor estimates production cutover on 2027-01-15, which conflicts with the 2026-12-10 baseline in the Master Schedule.\n\nAdditionally, Contract CNT-2026-014 expires on 2026-12-20 and requires either Amendment #2 or formal SLA penalty evaluation if Deliverable #5 is not accepted before December.',
  });

  await ingestSeedDoc({
    projectId: agrino.id,
    ownerUid: user.uid,
    title: 'Executive Compensation & Vendor Penalty Legal Brief',
    docType: 'Word',
    accessScope: 'Organization',
    fileName: 'agrino-penalty-legal-brief.docx',
    sourceFolder: '/restricted/executive/legal',
    contentText:
      'Confidential Executive Brief (Organization Scope): Under Clause 14.2 of Contract CNT-2026-014, liquidated damages of 0.5% per week apply after a 14-day grace period past Deliverable #5 acceptance date. Bank guarantee of $48,000 expires on 2027-01-31 and must be extended prior to signing Amendment #2.',
  });

  await db.insert(actions).values([
    {
      projectId: agrino.id,
      title: 'Approve Network Security VPN peering for warehouse gateway UAT',
      description: 'Required to unblock Deliverable #5 integration testing.',
      status: 'Delayed',
      ownerName: 'S. Karimi (Network Security)',
      dueDate: '2026-11-15',
      sourceType: 'Meeting',
      sourceReference: 'Agrino Steering Committee #11',
      isAiCandidate: false,
      approvedByUid: user.uid,
    },
    {
      projectId: agrino.id,
      title: 'Draft Contract CNT-2026-014 Amendment #2 and bank guarantee extension',
      description: 'Align contract expiry (2026-12-20) with revised Phase 2 cutover.',
      status: 'InProgress',
      ownerName: 'M. Rahimi (Legal & Contracts)',
      dueDate: '2026-12-01',
      sourceType: 'Email',
      sourceReference: 'Contractor Status Memo — November Delivery Review',
      isAiCandidate: true,
      approvedByUid: null,
    },
    {
      projectId: agrino.id,
      title: 'Verify mobile offline sync conflict resolution test suite',
      description: 'Extracted from weekly vendor review.',
      status: 'Blocked',
      ownerName: '',
      dueDate: '2026-11-28',
      sourceType: 'Meeting',
      sourceReference: 'Vendor Technical Sync',
      isAiCandidate: true,
      approvedByUid: null,
    },
  ]);

  await db.insert(meetings).values({
    projectId: agrino.id,
    title: 'Agrino Steering Committee #11',
    meetingDate: '2026-11-18',
    attendees: 'VP Digital Supply Chain, Project Manager, Parsian Delivery Lead, Network Security Lead',
    audioFileName: 'agrino-steerc-11.m4a',
    transcript:
      'Reviewed Deliverable #5 slip and VPN peering bottleneck.\nDecision: Hold payment milestone #5 until offline sync UAT passes.\nAction: Escalate VPN peering firewall ticket to CISO office (owner: S. Karimi, due: 2026-11-25)\nRisk: Contract CNT-2026-014 expires on 2026-12-20 before projected January cutover.',
    summary:
      'Steering Committee reviewed Deliverable #5 delay, froze Milestone #5 payment pending UAT sign-off, and flagged contract expiry risk before January cutover.',
    decisionsJson: JSON.stringify([
      'Hold payment milestone #5 until offline sync UAT passes.',
      'Require bank guarantee extension before approving Amendment #2.',
    ]),
    createdByUid: user.uid,
  });

  await db.insert(risks).values([
    {
      projectId: agrino.id,
      title: 'Contract CNT-2026-014 expires before revised go-live',
      category: 'Contract',
      severity: 'Critical',
      description:
        'Contract expires 2026-12-20 while contractor memo projects go-live on 2027-01-15.',
      sourceReference: 'Contract CNT-2026-014 / November Delivery Review',
      reviewStatus: 'Confirmed',
    },
    {
      projectId: agrino.id,
      title: 'Cross-document go-live contradiction (2026-12-10 vs 2027-01-15)',
      category: 'Knowledge',
      severity: 'High',
      description:
        'Master Schedule Baseline specifies 2026-12-10 whereas Contractor Status Memo states 2027-01-15.',
      sourceReference: 'Agrino Phase 2 Baseline vs Contractor Memo',
      reviewStatus: 'Candidate',
    },
    {
      projectId: agrino.id,
      title: 'Vendor deliverable completion rate below 50% (4/9)',
      category: 'Vendor',
      severity: 'High',
      description:
        'Parsian Digital Systems Co. has completed 4 of 9 contractual deliverables with 4 weeks remaining.',
      sourceReference: 'SUB-03 Contract Tracking',
      reviewStatus: 'Confirmed',
    },
  ]);

  await db.insert(worklists).values([
    {
      projectId: agrino.id,
      reason: 'Data Conflict',
      sourceEntityType: 'Document',
      sourceEntityId: null,
      summary:
        'Conflicting Phase 2 go-live dates: 2026-12-10 (Master Schedule) vs 2027-01-15 (Contractor Memo). Confirm authoritative baseline.',
      status: 'Open',
    },
    {
      projectId: agrino.id,
      reason: 'Missing Action Owner',
      sourceEntityType: 'Action',
      sourceEntityId: null,
      summary:
        'Action "Verify mobile offline sync conflict resolution test suite" has no assigned owner.',
      status: 'Open',
    },
  ]);

  // 2. Internal Project (Type A): Enterprise IAM Modernization (NO Contract!)
  const [iam] = await db
    .insert(projects)
    .values({
      code: 'PRJ-IAM-02',
      name: 'Enterprise IAM & SSO Modernization',
      projectType: 'Internal',
      status: 'Active',
      accessScope: 'Project',
      department: user.department || 'Enterprise IT',
      sponsor: 'Chief Information Security Officer',
      description:
        'Internal engineering initiative consolidating Active Directory, OIDC SSO, and RBAC/ABAC policy services across 14 enterprise apps. No external vendor contract.',
      jiraKeys: 'IAM-CORE, SEC-AUTH, SSO-MIG',
      internalBudget: '$185,000 FY26 Internal CapEx',
      contractorName: '',
      progressPct: 78,
      ownerUid: user.uid,
    })
    .returning();

  await db.insert(projectMembers).values({
    projectId: iam.id,
    userUid: user.uid,
    memberEmail: user.email,
    memberRole: 'ProjectManager',
  });

  await ingestSeedDoc({
    projectId: iam.id,
    ownerUid: user.uid,
    title: 'IAM RBAC + ABAC Authorization Architecture Spec',
    docType: 'PDF',
    accessScope: 'Project',
    fileName: 'iam-rbac-abac-spec-v2.pdf',
    sourceFolder: '/shared/iam/specs',
    contentText:
      'Enterprise IAM Modernization enforces Authorization First across all internal APIs. Jira epics IAM-CORE and SEC-AUTH are 78% complete.\n\nRemaining scope includes migrating 3 legacy HR reporting portals off NTLM to OIDC by 2026-12-18 and completing load testing at 2,500 req/sec with p95 latency below 120ms.',
  });

  await db.insert(actions).values([
    {
      projectId: iam.id,
      title: 'Migrate legacy reporting portal #3 from NTLM to OIDC',
      description: 'Tracked under Jira key SSO-MIG-142.',
      status: 'InProgress',
      ownerName: 'R. Moradi (Platform IAM)',
      dueDate: '2026-12-12',
      sourceType: 'Manual',
      sourceReference: 'Jira SSO-MIG-142',
      isAiCandidate: false,
      approvedByUid: user.uid,
    },
    {
      projectId: iam.id,
      title: 'Run failover drill for secondary OIDC token signing node',
      description: 'Validate 99.9% availability target.',
      status: 'Open',
      ownerName: 'N. Hosseini (SRE)',
      dueDate: '2026-12-16',
      sourceType: 'Document',
      sourceReference: 'IAM RBAC + ABAC Authorization Architecture Spec',
      isAiCandidate: false,
      approvedByUid: user.uid,
    },
  ]);

  await db.insert(risks).values({
    projectId: iam.id,
    title: 'Single-engineer knowledge concentration on legacy NTLM bridge',
    category: 'Knowledge',
    severity: 'Medium',
    description:
      'Only one internal engineer maintains the legacy NTLM compatibility adapter prior to deprecation.',
    sourceReference: 'IAM Architecture Review',
    reviewStatus: 'Confirmed',
  });

  return { alreadySeeded: false, projectCount: 2 };
}
