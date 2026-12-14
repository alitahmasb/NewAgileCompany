import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import { and, cosineDistance, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  actions,
  auditLogs,
  contracts,
  documentChunks,
  documentVersions,
  documents,
  meetings,
  projectFolderMappings,
  projectMembers,
  projects,
  reports,
  risks,
  userFolderRoots,
  worklists,
} from './src/db/schema.ts';
import { updateUserPreferences } from './src/db/users.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  canAccessScope,
  canReviewProjectProposals,
  recordAudit,
} from './src/server/policy.ts';
import {
  resolveAiProvider,
  type AuthorizedEvidenceChunk,
} from './src/server/aiProvider.ts';
import {
  getOcrEngineProfile,
  runPythonTool,
  type ContradictionRiskResult,
  type HashAndChunkResult,
  type KnowledgeGraphResult,
  type MeetingAnalysisResult,
} from './src/server/pythonTools.ts';
import { seedSampleWorkspaceForUser } from './src/server/seed.ts';
import { validateLocalPath } from './src/server/validation.ts';

const ACTION_STATUSES = new Set([
  'Open',
  'InProgress',
  'Blocked',
  'Delayed',
  'Completed',
  'Cancelled',
]);

const PROJECT_TYPES = new Set(['Internal', 'Outsourced']);
const ACCESS_SCOPES = new Set(['Personal', 'Project', 'Department', 'Organization', 'System']);
const RISK_CATEGORIES = new Set([
  'Contract',
  'Schedule',
  'Dependency',
  'Resource',
  'Knowledge',
  'Vendor',
  'Governance',
]);

function parsePositiveInt(raw: string | string[] | undefined): number | null {
  const val = Array.isArray(raw) ? raw[0] : raw;
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function resolveAuthorizedProject(req: AuthRequest, projectId: number) {
  const actor = req.dbUser!;
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId));
  if (!project) return null;

  const memberships = await db
    .select()
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userUid, actor.uid)));

  const isMember = memberships.length > 0;
  const allowed = canAccessScope({
    actor,
    resourceScope: project.accessScope,
    resourceOwnerUid: project.ownerUid,
    resourceDepartment: project.department,
    isProjectMember: isMember,
  });

  if (!allowed) {
    await recordAudit({
      actorUid: actor.uid,
      operation: 'ProjectRead',
      targetType: 'Project',
      targetId: projectId,
      outcome: 'Denied',
    });
    return null;
  }

  return { project, isMember };
}

async function startServer() {
  const app = express();
  const aiProvider = resolveAiProvider();
  app.use(express.json({ limit: '2mb' }));

  // Preserve health endpoint contract
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Active AI provider profile (ADR-012: defaults to local Ollama qwen3.5:4b / qwen3-embedding:0.6b 1024d)
  app.get('/api/v1/ai/profile', requireAuth, (_req: AuthRequest, res) => {
    res.json(aiProvider.getProfile());
  });

  // Current authenticated user & RBAC/ABAC profile
  app.get('/api/v1/me', requireAuth, (req: AuthRequest, res) => {
    const actor = req.dbUser!;
    res.json({
      user: actor,
      capabilities: {
        canReviewProjects: canReviewProjectProposals(actor),
      },
    });
  });

  // SEC-002: Users may update display preferences only; self-service role escalation is forbidden
  app.patch('/api/v1/me/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { role, department, displayName } = req.body ?? {};
      if (typeof role === 'string' && role !== req.dbUser!.role) {
        await recordAudit({
          actorUid: req.dbUser!.uid,
          operation: 'SelfRoleElevationBlocked',
          targetType: 'User',
          targetId: req.dbUser!.uid,
          outcome: 'Denied',
        });
        return res
          .status(403)
          .json({ error: 'Forbidden: Self-service role elevation is prohibited by security policy.' });
      }
      if (typeof department !== 'string' || !department.trim()) {
        return res.status(400).json({ error: 'department is required.' });
      }
      const updated = await updateUserPreferences(
        req.dbUser!.uid,
        department,
        typeof displayName === 'string' ? displayName : undefined
      );
      await recordAudit({
        actorUid: req.dbUser!.uid,
        operation: 'UserPreferencesUpdated',
        targetType: 'User',
        targetId: req.dbUser!.uid,
        outcome: 'Allowed',
      });
      res.json({
        user: updated,
        capabilities: {
          canReviewProjects: canReviewProjectProposals(updated ?? req.dbUser!),
        },
      });
    } catch (error: any) {
      res.status(400).json({ error: error.message || 'Failed to update profile.' });
    }
  });

  // Explicit sample workspace fixture loader (idempotent per user)
  app.post('/api/v1/seed', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await seedSampleWorkspaceForUser(req.dbUser!);
      await recordAudit({
        actorUid: req.dbUser!.uid,
        operation: 'SampleWorkspaceSeed',
        targetType: 'Workspace',
        targetId: req.dbUser!.uid,
        outcome: 'Allowed',
      });
      res.json(result);
    } catch (error) {
      console.error('Seed failed:', error);
      res.status(500).json({ error: 'Failed to seed sample workspace.' });
    }
  });

  // GET /api/v1/projects — List caller-visible projects + portfolio KPIs
  app.get('/api/v1/projects', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const allProjects = await db.select().from(projects).orderBy(desc(projects.updatedAt));
      const userMemberships = await db
        .select()
        .from(projectMembers)
        .where(eq(projectMembers.userUid, actor.uid));
      const memberProjectIds = new Set(userMemberships.map((m) => m.projectId));

      const visibleProjects = allProjects.filter((p) =>
        canAccessScope({
          actor,
          resourceScope: p.accessScope,
          resourceOwnerUid: p.ownerUid,
          resourceDepartment: p.department,
          isProjectMember: memberProjectIds.has(p.id),
        })
      );

      const visibleIds = visibleProjects.map((p) => p.id);
      if (visibleIds.length === 0) {
        return res.json({
          items: [],
          kpis: {
            totalProjects: 0,
            overdueOrDelayedActions: 0,
            openRisks: 0,
            openWorklistItems: 0,
            nearExpiryContracts: 0,
          },
        });
      }

      const [allActions, allRisks, allWorklist, allContracts, allDocs] = await Promise.all([
        db.select().from(actions).where(inArray(actions.projectId, visibleIds)),
        db.select().from(risks).where(inArray(risks.projectId, visibleIds)),
        db.select().from(worklists).where(inArray(worklists.projectId, visibleIds)),
        db.select().from(contracts).where(inArray(contracts.projectId, visibleIds)),
        db.select().from(documents).where(inArray(documents.projectId, visibleIds)),
      ]);

      const todayIso = new Date().toISOString().slice(0, 10);
      const enriched = visibleProjects.map((p) => {
        const pActions = allActions.filter((a) => a.projectId === p.id);
        const pRisks = allRisks.filter((r) => r.projectId === p.id && r.reviewStatus !== 'Dismissed');
        const pWork = allWorklist.filter((w) => w.projectId === p.id && w.status === 'Open');
        const pDocs = allDocs.filter(
          (d) =>
            d.projectId === p.id &&
            canAccessScope({
              actor,
              resourceScope: d.accessScope,
              resourceOwnerUid: d.createdByUid,
              resourceDepartment: p.department,
              isProjectMember: memberProjectIds.has(p.id) || p.ownerUid === actor.uid,
            })
        );
        const delayedCount = pActions.filter(
          (a) =>
            a.status === 'Delayed' ||
            a.status === 'Blocked' ||
            (a.dueDate && a.dueDate < todayIso && a.status !== 'Completed' && a.status !== 'Cancelled')
        ).length;

        return {
          ...p,
          counts: {
            actions: pActions.length,
            delayedActions: delayedCount,
            risks: pRisks.length,
            openWorklist: pWork.length,
            documents: pDocs.length,
          },
        };
      });

      const overdueOrDelayedActions = allActions.filter(
        (a) =>
          a.status === 'Delayed' ||
          a.status === 'Blocked' ||
          (a.dueDate && a.dueDate < todayIso && a.status !== 'Completed' && a.status !== 'Cancelled')
      ).length;

      res.json({
        items: enriched,
        kpis: {
          totalProjects: visibleProjects.length,
          overdueOrDelayedActions,
          openRisks: allRisks.filter((r) => r.reviewStatus !== 'Dismissed').length,
          openWorklistItems: allWorklist.filter((w) => w.status === 'Open').length,
          nearExpiryContracts: allContracts.filter(
            (c) => c.status === 'NearExpiry' || (c.expiryDate && c.expiryDate <= '2027-02-28')
          ).length,
        },
      });
    } catch (error) {
      console.error('Failed to list projects:', error);
      res.status(500).json({ error: 'Unable to load authorized projects.' });
    }
  });

  // POST /api/v1/projects — Propose Internal (Type A) or Outsourced (Type B) project via Web
  // Requires Expert approval before becoming active authoritative project
  app.post('/api/v1/projects', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const {
        code,
        name,
        projectType,
        accessScope = 'Project',
        department,
        sponsor = '',
        description = '',
        jiraKeys = '',
        internalBudget = '',
        contractorName = '',
        localFolderPath = '',
      } = req.body ?? {};

      if (!name || typeof name !== 'string' || !code || typeof code !== 'string') {
        return res.status(400).json({ error: 'Project code and name are required.' });
      }
      if (!PROJECT_TYPES.has(projectType)) {
        return res.status(400).json({ error: 'projectType must be Internal or Outsourced.' });
      }
      if (!ACCESS_SCOPES.has(accessScope)) {
        return res.status(400).json({ error: 'Invalid accessScope.' });
      }

      const safeLocalPath = String(localFolderPath || '').replace(/\0/g, '').trim();

      const [created] = await db
        .insert(projects)
        .values({
          code: code.trim().toUpperCase(),
          name: name.trim(),
          projectType,
          status: 'Active',
          approvalStatus: 'PendingApproval',
          sourceChannel: 'Web',
          localFolderPath: safeLocalPath,
          accessScope,
          department: (typeof department === 'string' && department.trim()) || actor.department,
          sponsor: String(sponsor || '').trim(),
          description: String(description || '').trim(),
          jiraKeys: projectType === 'Internal' ? String(jiraKeys || '').trim() : '',
          internalBudget: projectType === 'Internal' ? String(internalBudget || '').trim() : '',
          contractorName: projectType === 'Outsourced' ? String(contractorName || '').trim() : '',
          progressPct: 0,
          ownerUid: actor.uid,
        })
        .returning();

      await db.insert(projectMembers).values({
        projectId: created.id,
        userUid: actor.uid,
        memberEmail: actor.email,
        memberRole: 'ProjectManager',
      });

      await recordAudit({
        actorUid: actor.uid,
        operation: 'ProjectProposedViaWeb',
        targetType: 'Project',
        targetId: created.id,
        outcome: 'Allowed',
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Create project failed:', error);
      res.status(500).json({ error: 'Unable to propose project.' });
    }
  });

  // GET /api/v1/projects/pending-approvals — Expert review queue for Web & LocalFolder proposals
  app.get('/api/v1/projects/pending-approvals', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const canReview = canReviewProjectProposals(actor);
      const pending = await db
        .select()
        .from(projects)
        .where(eq(projects.approvalStatus, 'PendingApproval'))
        .orderBy(desc(projects.createdAt));

      const visible = canReview
        ? pending
        : pending.filter((p) => p.ownerUid === actor.uid);

      res.json({
        canReview,
        items: visible,
      });
    } catch (error) {
      console.error('Pending approvals query failed:', error);
      res.status(500).json({ error: 'Unable to load pending project approvals.' });
    }
  });

  // POST /api/v1/projects/:projectId/review — Expert approval / rejection of proposed project
  app.post('/api/v1/projects/:projectId/review', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const projectId = parsePositiveInt(req.params.projectId);
      if (!projectId) return res.status(400).json({ error: 'Invalid project ID.' });

      if (!canReviewProjectProposals(actor)) {
        await recordAudit({
          actorUid: actor.uid,
          operation: 'ProjectReviewDenied',
          targetType: 'Project',
          targetId: projectId,
          outcome: 'Denied',
        });
        return res
          .status(403)
          .json({ error: 'Forbidden: Expert reviewer authorization is required to approve or reject projects.' });
      }

      const { decision, reviewNote = '' } = req.body ?? {};
      if (decision !== 'Approved' && decision !== 'Rejected') {
        return res.status(400).json({ error: 'decision must be Approved or Rejected.' });
      }

      const [existing] = await db.select().from(projects).where(eq(projects.id, projectId));
      if (!existing) return res.status(404).json({ error: 'Project not found.' });

      const [updated] = await db
        .update(projects)
        .set({
          approvalStatus: decision,
          approvedByUid: actor.uid,
          approvedAt: new Date(),
          reviewNote: String(reviewNote || '').trim(),
          updatedAt: new Date(),
        })
        .where(eq(projects.id, projectId))
        .returning();

      // Sync any linked local folder mapping status
      if (decision === 'Approved') {
        await db
          .update(projectFolderMappings)
          .set({ mappingStatus: 'Mapped' })
          .where(eq(projectFolderMappings.projectId, projectId));
      } else {
        await db
          .update(projectFolderMappings)
          .set({ mappingStatus: 'Unmapped', projectId: null })
          .where(eq(projectFolderMappings.projectId, projectId));
      }

      await recordAudit({
        actorUid: actor.uid,
        operation: decision === 'Approved' ? 'ProjectProposalApproved' : 'ProjectProposalRejected',
        targetType: 'Project',
        targetId: projectId,
        outcome: 'Allowed',
      });

      res.json(updated);
    } catch (error) {
      console.error('Project review failed:', error);
      res.status(500).json({ error: 'Unable to review project proposal.' });
    }
  });

  // GET /api/v1/projects/:projectId — Authorized Project 360 summary
  app.get('/api/v1/projects/:projectId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = parsePositiveInt(req.params.projectId);
      if (!projectId) return res.status(400).json({ error: 'Invalid project ID.' });

      const authz = await resolveAuthorizedProject(req, projectId);
      if (!authz) return res.status(404).json({ error: 'Project not found.' });

      const { project, isMember } = authz;
      const actor = req.dbUser!;

      const [
        projContracts,
        projActions,
        projMeetings,
        projRisks,
        projWorklist,
        projReports,
        rawDocs,
        rawVersions,
        rawChunks,
        projMembers,
      ] = await Promise.all([
        db.select().from(contracts).where(eq(contracts.projectId, projectId)).orderBy(desc(contracts.createdAt)),
        db.select().from(actions).where(eq(actions.projectId, projectId)).orderBy(desc(actions.updatedAt)),
        db.select().from(meetings).where(eq(meetings.projectId, projectId)).orderBy(desc(meetings.createdAt)),
        db.select().from(risks).where(eq(risks.projectId, projectId)).orderBy(desc(risks.createdAt)),
        db.select().from(worklists).where(eq(worklists.projectId, projectId)).orderBy(desc(worklists.createdAt)),
        db.select().from(reports).where(eq(reports.projectId, projectId)).orderBy(desc(reports.createdAt)),
        db.select().from(documents).where(eq(documents.projectId, projectId)).orderBy(desc(documents.createdAt)),
        db.select().from(documentVersions),
        db
          .select({
            id: documentChunks.id,
            documentId: documentChunks.documentId,
            hasEmbedding: sql<boolean>`${documentChunks.embedding} IS NOT NULL`,
          })
          .from(documentChunks)
          .where(eq(documentChunks.projectId, projectId)),
        db.select().from(projectMembers).where(eq(projectMembers.projectId, projectId)),
      ]);

      // Authorization-First filter on documents so restricted docs never leak titles or counts
      const allowedDocs = rawDocs
        .filter((d) =>
          canAccessScope({
            actor,
            resourceScope: d.accessScope,
            resourceOwnerUid: d.createdByUid,
            resourceDepartment: project.department,
            isProjectMember: isMember || project.ownerUid === actor.uid,
          })
        )
        .map((d) => {
          const versions = rawVersions
            .filter((v) => v.documentId === d.id)
            .sort((a, b) => b.versionNumber - a.versionNumber);
          const docChunks = rawChunks.filter((c) => c.documentId === d.id);
          return {
            ...d,
            latestVersion: versions[0] ?? null,
            chunkCount: docChunks.length,
            embeddedChunkCount: docChunks.filter((c) => c.hasEmbedding).length,
          };
        });

      const knowledgeGraph = await runPythonTool<KnowledgeGraphResult>('build_knowledge_graph', {
        project,
        contracts: projContracts,
        documents: allowedDocs.map((d) => ({
          id: d.id,
          title: d.title,
          accessScope: d.accessScope,
        })),
        meetings: projMeetings.map((m) => ({
          id: m.id,
          title: m.title,
          meetingDate: m.meetingDate,
        })),
        actions: projActions.map((a) => ({
          id: a.id,
          title: a.title,
          status: a.status,
        })),
        risks: projRisks
          .filter((r) => r.reviewStatus !== 'Dismissed')
          .map((r) => ({ id: r.id, title: r.title, category: r.category })),
      });

      res.json({
        project,
        members: projMembers,
        contracts: projContracts,
        documents: allowedDocs,
        actions: projActions,
        meetings: projMeetings.map((m) => ({
          ...m,
          decisions: (() => {
            try {
              return JSON.parse(m.decisionsJson);
            } catch {
              return [];
            }
          })(),
        })),
        risks: projRisks,
        worklist: projWorklist,
        reports: projReports,
        knowledgeGraph,
      });
    } catch (error) {
      console.error('Failed to load Project 360:', error);
      res.status(500).json({ error: 'Unable to load project workspace.' });
    }
  });

  // POST /api/v1/projects/:projectId/contracts (SUB-03)
  app.post('/api/v1/projects/:projectId/contracts', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = parsePositiveInt(req.params.projectId);
      if (!projectId) return res.status(400).json({ error: 'Invalid project ID.' });
      const authz = await resolveAuthorizedProject(req, projectId);
      if (!authz) return res.status(404).json({ error: 'Project not found.' });

      const {
        contractNumber,
        contractorName,
        title,
        valueAmount = 0,
        currency = 'USD',
        startDate = '',
        expiryDate = '',
        status = 'Active',
        guaranteeAmount = 0,
        guaranteeExpiry = '',
        paidAmount = 0,
        deliverablesCompleted = 0,
        deliverablesTotal = 0,
      } = req.body ?? {};

      if (!contractNumber || !contractorName || !title) {
        return res
          .status(400)
          .json({ error: 'contractNumber, contractorName, and title are required.' });
      }

      const [created] = await db
        .insert(contracts)
        .values({
          projectId,
          contractNumber: String(contractNumber).trim(),
          contractorName: String(contractorName).trim(),
          title: String(title).trim(),
          valueAmount: Number(valueAmount) || 0,
          currency: String(currency || 'USD').trim(),
          startDate: String(startDate || '').trim(),
          expiryDate: String(expiryDate || '').trim(),
          status: String(status || 'Active'),
          guaranteeAmount: Number(guaranteeAmount) || 0,
          guaranteeExpiry: String(guaranteeExpiry || '').trim(),
          paidAmount: Number(paidAmount) || 0,
          deliverablesCompleted: Number(deliverablesCompleted) || 0,
          deliverablesTotal: Number(deliverablesTotal) || 0,
        })
        .returning();

      if (!guaranteeExpiry) {
        await db.insert(worklists).values({
          projectId,
          reason: 'Missing Contract Data',
          sourceEntityType: 'Contract',
          sourceEntityId: created.id,
          summary: `Contract '${created.contractNumber}' is missing a bank guarantee expiry date.`,
          status: 'Open',
        });
      }

      await recordAudit({
        actorUid: req.dbUser!.uid,
        operation: 'ContractCreated',
        targetType: 'Contract',
        targetId: created.id,
        outcome: 'Allowed',
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Create contract failed:', error);
      res.status(500).json({ error: 'Unable to create contract.' });
    }
  });

  // POST /api/v1/projects/:projectId/actions (SUB-05)
  app.post('/api/v1/projects/:projectId/actions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = parsePositiveInt(req.params.projectId);
      if (!projectId) return res.status(400).json({ error: 'Invalid project ID.' });
      const authz = await resolveAuthorizedProject(req, projectId);
      if (!authz) return res.status(404).json({ error: 'Project not found.' });

      const {
        title,
        description = '',
        ownerName = '',
        dueDate = '',
        sourceType = 'Manual',
        sourceReference = '',
      } = req.body ?? {};

      if (!title || typeof title !== 'string') {
        return res.status(400).json({ error: 'Action title is required.' });
      }

      const [created] = await db
        .insert(actions)
        .values({
          projectId,
          title: title.trim(),
          description: String(description || '').trim(),
          status: 'Open',
          ownerName: String(ownerName || '').trim(),
          dueDate: String(dueDate || '').trim(),
          sourceType: String(sourceType || 'Manual'),
          sourceReference: String(sourceReference || '').trim(),
          isAiCandidate: false,
          approvedByUid: req.dbUser!.uid,
        })
        .returning();

      if (!String(ownerName || '').trim()) {
        await db.insert(worklists).values({
          projectId,
          reason: 'Missing Action Owner',
          sourceEntityType: 'Action',
          sourceEntityId: created.id,
          summary: `Action '${created.title}' was created without an assigned owner.`,
          status: 'Open',
        });
      }

      await recordAudit({
        actorUid: req.dbUser!.uid,
        operation: 'ActionCreated',
        targetType: 'Action',
        targetId: created.id,
        outcome: 'Allowed',
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Create action failed:', error);
      res.status(500).json({ error: 'Unable to create action.' });
    }
  });

  // PATCH /api/v1/actions/:actionId/status
  app.patch('/api/v1/actions/:actionId/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actionId = parsePositiveInt(req.params.actionId);
      if (!actionId) return res.status(400).json({ error: 'Invalid action ID.' });

      const { status } = req.body ?? {};
      if (typeof status !== 'string' || !ACTION_STATUSES.has(status)) {
        return res.status(400).json({
          error: 'Status must be one of Open, InProgress, Blocked, Delayed, Completed, Cancelled.',
        });
      }

      const [existing] = await db.select().from(actions).where(eq(actions.id, actionId));
      if (!existing) return res.status(404).json({ error: 'Action not found.' });

      const authz = await resolveAuthorizedProject(req, existing.projectId);
      if (!authz) return res.status(404).json({ error: 'Action not found.' });

      const [updated] = await db
        .update(actions)
        .set({ status, updatedAt: new Date() })
        .where(eq(actions.id, actionId))
        .returning();

      await recordAudit({
        actorUid: req.dbUser!.uid,
        operation: 'ActionStatusChanged',
        targetType: 'Action',
        targetId: actionId,
        outcome: 'Allowed',
      });

      res.json(updated);
    } catch (error) {
      console.error('Update action status failed:', error);
      res.status(500).json({ error: 'Unable to update action status.' });
    }
  });

  // POST /api/v1/actions/:actionId/approve — Human approval for AI-extracted candidate action
  app.post('/api/v1/actions/:actionId/approve', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actionId = parsePositiveInt(req.params.actionId);
      if (!actionId) return res.status(400).json({ error: 'Invalid action ID.' });
      const [existing] = await db.select().from(actions).where(eq(actions.id, actionId));
      if (!existing) return res.status(404).json({ error: 'Action not found.' });
      const authz = await resolveAuthorizedProject(req, existing.projectId);
      if (!authz) return res.status(404).json({ error: 'Action not found.' });

      const [updated] = await db
        .update(actions)
        .set({ isAiCandidate: false, approvedByUid: req.dbUser!.uid, updatedAt: new Date() })
        .where(eq(actions.id, actionId))
        .returning();

      await recordAudit({
        actorUid: req.dbUser!.uid,
        operation: 'ActionCandidateApproved',
        targetType: 'Action',
        targetId: actionId,
        outcome: 'Allowed',
      });

      res.json(updated);
    } catch (error) {
      console.error('Approve action failed:', error);
      res.status(500).json({ error: 'Unable to approve action.' });
    }
  });

  // POST /api/v1/projects/:projectId/documents — Python SHA-256 dedup + chunking + gemini-embedding-2 pgvector indexing
  app.post('/api/v1/projects/:projectId/documents', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = parsePositiveInt(req.params.projectId);
      if (!projectId) return res.status(400).json({ error: 'Invalid project ID.' });
      const authz = await resolveAuthorizedProject(req, projectId);
      if (!authz) return res.status(404).json({ error: 'Project not found.' });

      const {
        title,
        docType = 'PDF',
        fileName,
        contentText,
        accessScope = 'Project',
        sourceFolder = '/uploads',
      } = req.body ?? {};

      if (!title || !contentText || typeof contentText !== 'string') {
        return res.status(400).json({ error: 'Document title and contentText are required.' });
      }
      if (!ACCESS_SCOPES.has(accessScope)) {
        return res.status(400).json({ error: 'Invalid accessScope.' });
      }

      // 1. Delegate SHA-256 hashing, tagging & semantic chunking to Python LLM Tool
      const analysis = await runPythonTool<HashAndChunkResult>('hash_and_chunk', {
        content: contentText,
      });

      // 2. Project-scoped SHA-256 deduplication (ADR-010) — never crosses project boundary
      const projectDocs = await db
        .select({ id: documents.id })
        .from(documents)
        .where(eq(documents.projectId, projectId));
      const projDocIds = projectDocs.map((d) => d.id);

      if (projDocIds.length > 0) {
        const dupVersions = await db
          .select()
          .from(documentVersions)
          .where(
            and(
              inArray(documentVersions.documentId, projDocIds),
              eq(documentVersions.sha256Hash, analysis.sha256Hash)
            )
          );

        if (dupVersions.length > 0) {
          await recordAudit({
            actorUid: req.dbUser!.uid,
            operation: 'DocumentDuplicateDetected',
            targetType: 'Document',
            targetId: dupVersions[0].documentId,
            outcome: 'Allowed',
          });
          return res.status(200).json({
            duplicate: true,
            sha256Hash: analysis.sha256Hash,
            existingDocumentId: dupVersions[0].documentId,
            message: 'Identical file content (SHA-256) already exists in this project; skipped duplicate indexing.',
          });
        }
      }

      // 3. Persist logical document & version
      const [doc] = await db
        .insert(documents)
        .values({
          projectId,
          title: String(title).trim(),
          docType: String(docType || 'PDF'),
          accessScope,
          classification: analysis.classification,
          tags: analysis.tags,
          processingStatus: 'Processed',
          createdByUid: req.dbUser!.uid,
        })
        .returning();

      const [version] = await db
        .insert(documentVersions)
        .values({
          documentId: doc.id,
          versionNumber: 1,
          fileName: String(fileName || `${String(title).trim().toLowerCase().replace(/\s+/g, '-')}.txt`),
          sha256Hash: analysis.sha256Hash,
          contentText: contentText.trim(),
          byteSize: analysis.byteSize,
          sourceFolder: String(sourceFolder || '/uploads'),
        })
        .returning();

      // 4. Generate embeddings via provider-agnostic AI runtime (ADR-012)
      // Note: Isolated AI Studio preview DB column stores 768d vectors; target ADR-011 stores 1024d in SQLite+sqlite-vec
      let embeddedCount = 0;
      for (const ch of analysis.chunks) {
        let vec: number[] | null = null;
        try {
          const generatedVec = await aiProvider.embedText(`${doc.title}\n\n${ch.content}`);
          if (generatedVec.length === 768) {
            vec = generatedVec;
            embeddedCount += 1;
          }
        } catch (err) {
          console.error('Embedding generation skipped for chunk:', err);
        }
        await db.insert(documentChunks).values({
          projectId,
          documentId: doc.id,
          versionId: version.id,
          accessScope,
          chunkIndex: ch.chunkIndex,
          content: ch.content,
          embedding: vec,
        });
      }

      await recordAudit({
        actorUid: req.dbUser!.uid,
        operation: 'DocumentIngested',
        targetType: 'Document',
        targetId: doc.id,
        outcome: 'Allowed',
      });

      res.status(201).json({
        duplicate: false,
        document: doc,
        version,
        chunkCount: analysis.chunks.length,
        embeddedCount,
      });
    } catch (error) {
      console.error('Document ingestion failed:', error);
      res.status(500).json({ error: 'Unable to ingest and index document.' });
    }
  });

  // POST /api/v1/projects/:projectId/meetings — Python Meeting & Speech Intelligence (SUB-04)
  app.post('/api/v1/projects/:projectId/meetings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = parsePositiveInt(req.params.projectId);
      if (!projectId) return res.status(400).json({ error: 'Invalid project ID.' });
      const authz = await resolveAuthorizedProject(req, projectId);
      if (!authz) return res.status(404).json({ error: 'Project not found.' });

      const {
        title,
        meetingDate = '',
        attendees = '',
        audioFileName = '',
        transcript = '',
      } = req.body ?? {};

      if (!title || typeof title !== 'string') {
        return res.status(400).json({ error: 'Meeting title is required.' });
      }

      const analysis = await runPythonTool<MeetingAnalysisResult>('analyze_meeting', {
        title,
        meetingDate,
        attendees,
        transcript,
      });

      const [meeting] = await db
        .insert(meetings)
        .values({
          projectId,
          title: title.trim(),
          meetingDate: String(meetingDate || '').trim(),
          attendees: String(attendees || '').trim(),
          audioFileName: String(audioFileName || '').trim(),
          transcript: String(transcript || '').trim(),
          summary: analysis.summary,
          decisionsJson: JSON.stringify(analysis.decisions),
          createdByUid: req.dbUser!.uid,
        })
        .returning();

      // Persist AI-extracted candidate actions (explicitly marked isAiCandidate = true!)
      for (const ca of analysis.candidateActions) {
        await db.insert(actions).values({
          projectId,
          title: ca.title,
          description: `Extracted from meeting "${meeting.title}". Pending human approval.`,
          status: 'Open',
          ownerName: ca.ownerName,
          dueDate: ca.dueDate,
          sourceType: 'Meeting',
          sourceReference: meeting.title,
          isAiCandidate: true,
          approvedByUid: null,
        });
      }

      // Persist candidate risks
      for (const cr of analysis.candidateRisks) {
        await db.insert(risks).values({
          projectId,
          title: cr.title,
          category: RISK_CATEGORIES.has(cr.category) ? cr.category : 'Governance',
          severity: cr.severity || 'Medium',
          description: cr.description,
          sourceReference: `Meeting: ${meeting.title}`,
          reviewStatus: 'Candidate',
        });
      }

      // Persist Smart Worklist review items (Unknown Attendees, Unknown Meeting Time, Missing Action Owner)
      for (const wi of analysis.worklistItems) {
        await db.insert(worklists).values({
          projectId,
          reason: wi.reason,
          sourceEntityType: 'Meeting',
          sourceEntityId: meeting.id,
          summary: wi.summary,
          status: 'Open',
        });
      }

      await recordAudit({
        actorUid: req.dbUser!.uid,
        operation: 'MeetingAnalysisCompleted',
        targetType: 'Meeting',
        targetId: meeting.id,
        outcome: 'Allowed',
      });

      res.status(201).json({
        meeting,
        extracted: {
          decisionsCount: analysis.decisions.length,
          candidateActionsCount: analysis.candidateActions.length,
          candidateRisksCount: analysis.candidateRisks.length,
          worklistItemsCreated: analysis.worklistItems.length,
        },
      });
    } catch (error) {
      console.error('Meeting analysis failed:', error);
      res.status(500).json({ error: 'Unable to analyze and record meeting.' });
    }
  });

  // POST /api/v1/projects/:projectId/background-analysis — Python Background AI Risk & Contradiction Detection (SUB-13)
  app.post(
    '/api/v1/projects/:projectId/background-analysis',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const projectId = parsePositiveInt(req.params.projectId);
        if (!projectId) return res.status(400).json({ error: 'Invalid project ID.' });
        const authz = await resolveAuthorizedProject(req, projectId);
        if (!authz) return res.status(404).json({ error: 'Project not found.' });

        const { project, isMember } = authz;
        const actor = req.dbUser!;

        const [projContracts, projActions, rawDocs, rawVersions, existingRisks, existingWork] =
          await Promise.all([
            db.select().from(contracts).where(eq(contracts.projectId, projectId)),
            db.select().from(actions).where(eq(actions.projectId, projectId)),
            db.select().from(documents).where(eq(documents.projectId, projectId)),
            db.select().from(documentVersions),
            db.select().from(risks).where(eq(risks.projectId, projectId)),
            db.select().from(worklists).where(eq(worklists.projectId, projectId)),
          ]);

        // Authorization-First filter before sending docs to Python Background AI
        const authorizedDocs = rawDocs
          .filter((d) =>
            canAccessScope({
              actor,
              resourceScope: d.accessScope,
              resourceOwnerUid: d.createdByUid,
              resourceDepartment: project.department,
              isProjectMember: isMember || project.ownerUid === actor.uid,
            })
          )
          .map((d) => {
            const ver = rawVersions.find((v) => v.documentId === d.id);
            return { id: d.id, title: d.title, contentText: ver?.contentText || '' };
          });

        const result = await runPythonTool<ContradictionRiskResult>(
          'detect_contradictions_and_risks',
          {
            project,
            contracts: projContracts,
            actions: projActions,
            documents: authorizedDocs,
          }
        );

        const existingRiskTitles = new Set(existingRisks.map((r) => r.title.toLowerCase()));
        const existingWorkSummaries = new Set(existingWork.map((w) => w.summary.toLowerCase()));

        let risksAdded = 0;
        for (const r of result.candidateRisks) {
          if (!existingRiskTitles.has(r.title.toLowerCase())) {
            await db.insert(risks).values({
              projectId,
              title: r.title,
              category: RISK_CATEGORIES.has(r.category) ? r.category : 'Governance',
              severity: r.severity || 'Medium',
              description: r.description,
              sourceReference: r.sourceReference,
              reviewStatus: 'Candidate',
            });
            risksAdded += 1;
          }
        }

        let worklistAdded = 0;
        for (const w of result.worklistItems) {
          if (!existingWorkSummaries.has(w.summary.toLowerCase())) {
            await db.insert(worklists).values({
              projectId,
              reason: w.reason,
              sourceEntityType: w.sourceEntityType || 'Project',
              sourceEntityId: w.sourceEntityId ?? null,
              summary: w.summary,
              status: 'Open',
            });
            worklistAdded += 1;
          }
        }

        await recordAudit({
          actorUid: actor.uid,
          operation: 'BackgroundAiAnalysisCompleted',
          targetType: 'Project',
          targetId: projectId,
          outcome: 'Allowed',
        });

        res.json({
          risksAdded,
          worklistAdded,
          analyzedAt: result.analyzedAt,
        });
      } catch (error) {
        console.error('Background AI analysis failed:', error);
        res.status(500).json({ error: 'Unable to run background analysis.' });
      }
    }
  );

  // PATCH /api/v1/risks/:riskId/review — Confirm or Dismiss candidate risk
  app.patch('/api/v1/risks/:riskId/review', requireAuth, async (req: AuthRequest, res) => {
    try {
      const riskId = parsePositiveInt(req.params.riskId);
      if (!riskId) return res.status(400).json({ error: 'Invalid risk ID.' });
      const { reviewStatus } = req.body ?? {};
      if (reviewStatus !== 'Confirmed' && reviewStatus !== 'Dismissed') {
        return res.status(400).json({ error: 'reviewStatus must be Confirmed or Dismissed.' });
      }

      const [existing] = await db.select().from(risks).where(eq(risks.id, riskId));
      if (!existing) return res.status(404).json({ error: 'Risk not found.' });
      const authz = await resolveAuthorizedProject(req, existing.projectId);
      if (!authz) return res.status(404).json({ error: 'Risk not found.' });

      const [updated] = await db
        .update(risks)
        .set({ reviewStatus })
        .where(eq(risks.id, riskId))
        .returning();

      await recordAudit({
        actorUid: req.dbUser!.uid,
        operation: `Risk${reviewStatus}`,
        targetType: 'Risk',
        targetId: riskId,
        outcome: 'Allowed',
      });

      res.json(updated);
    } catch (error) {
      console.error('Risk review update failed:', error);
      res.status(500).json({ error: 'Unable to update risk review status.' });
    }
  });

  // POST /api/v1/worklist/:itemId/resolve — Audited Smart Worklist resolution (EPIC-14)
  app.post('/api/v1/worklist/:itemId/resolve', requireAuth, async (req: AuthRequest, res) => {
    try {
      const itemId = parsePositiveInt(req.params.itemId);
      if (!itemId) return res.status(400).json({ error: 'Invalid worklist item ID.' });
      const { resolutionNote } = req.body ?? {};
      if (!resolutionNote || typeof resolutionNote !== 'string' || !resolutionNote.trim()) {
        return res.status(400).json({ error: 'resolutionNote is required.' });
      }

      const [existing] = await db.select().from(worklists).where(eq(worklists.id, itemId));
      if (!existing) return res.status(404).json({ error: 'Worklist item not found.' });
      const authz = await resolveAuthorizedProject(req, existing.projectId);
      if (!authz) return res.status(404).json({ error: 'Worklist item not found.' });

      const [updated] = await db
        .update(worklists)
        .set({
          status: 'Resolved',
          resolutionNote: resolutionNote.trim(),
          resolvedByUid: req.dbUser!.uid,
          resolvedAt: new Date(),
        })
        .where(eq(worklists.id, itemId))
        .returning();

      await recordAudit({
        actorUid: req.dbUser!.uid,
        operation: 'WorklistItemResolved',
        targetType: 'Worklist',
        targetId: itemId,
        outcome: 'Allowed',
      });

      res.json(updated);
    } catch (error) {
      console.error('Resolve worklist failed:', error);
      res.status(500).json({ error: 'Unable to resolve worklist item.' });
    }
  });

  // POST /api/v1/projects/:projectId/chat/queries
  // Authorization First -> pgvector Retrieval Second -> Gemini 4 Hydrogen Third -> Citation Revalidation
  app.post(
    '/api/v1/projects/:projectId/chat/queries',
    requireAuth,
    async (req: AuthRequest, res) => {
      const traceId = crypto.randomBytes(6).toString('hex');
      try {
        const projectId = parsePositiveInt(req.params.projectId);
        if (!projectId) return res.status(400).json({ error: 'Invalid project ID.' });
        const { question } = req.body ?? {};
        if (!question || typeof question !== 'string' || !question.trim()) {
          return res.status(400).json({ error: 'Question is required.' });
        }

        const authz = await resolveAuthorizedProject(req, projectId);
        if (!authz) return res.status(404).json({ error: 'Project not found.' });

        const { project, isMember } = authz;
        const actor = req.dbUser!;

        // STEP 1: AUTHORIZATION FIRST — determine strictly allowed document IDs BEFORE retrieval
        const projectDocs = await db
          .select()
          .from(documents)
          .where(and(eq(documents.projectId, projectId), eq(documents.processingStatus, 'Processed')));

        const allowedDocsMap = new Map<number, typeof projectDocs[number]>();
        for (const doc of projectDocs) {
          const docAllowed = canAccessScope({
            actor,
            resourceScope: doc.accessScope,
            resourceOwnerUid: doc.createdByUid,
            resourceDepartment: project.department,
            isProjectMember: isMember || project.ownerUid === actor.uid,
          });
          if (docAllowed) {
            allowedDocsMap.set(doc.id, doc);
          }
        }
        const allowedDocIds = Array.from(allowedDocsMap.keys());

        // STEP 2: RETRIEVAL SECOND — Vector similarity restricted strictly to allowedDocIds
        let evidenceChunks: AuthorizedEvidenceChunk[] = [];
        if (allowedDocIds.length > 0) {
          let queryVector: number[] | null = null;
          try {
            queryVector = await aiProvider.embedText(question.trim());
          } catch (embedErr: any) {
            return res.status(503).json({
              error:
                embedErr?.message ||
                'Embedding provider unavailable. Check local Ollama runtime or configured AI_PROVIDER.',
            });
          }

          let vectorHits: Array<{
            id: number;
            documentId: number;
            versionId: number;
            accessScope: string;
            content: string;
            distance: unknown;
          }> = [];

          if (queryVector.length === 768) {
            const distanceExpr = cosineDistance(documentChunks.embedding, queryVector);
            vectorHits = await db
              .select({
                id: documentChunks.id,
                documentId: documentChunks.documentId,
                versionId: documentChunks.versionId,
                accessScope: documentChunks.accessScope,
                content: documentChunks.content,
                distance: distanceExpr,
              })
              .from(documentChunks)
              .where(
                and(
                  eq(documentChunks.projectId, projectId),
                  inArray(documentChunks.documentId, allowedDocIds),
                  isNotNull(documentChunks.embedding)
                )
              )
              .orderBy(distanceExpr)
              .limit(6);
          }

          if (vectorHits.length > 0) {
            evidenceChunks = vectorHits.map((h) => ({
              chunkId: h.id,
              documentId: h.documentId,
              versionId: h.versionId,
              documentTitle: allowedDocsMap.get(h.documentId)?.title || 'Authorized Document',
              accessScope: h.accessScope,
              content: h.content,
              similarityScore: Math.max(0, Math.min(1, Number((1 - Number(h.distance)).toFixed(4)))),
            }));
          } else {
            // Fallback strictly inside allowedDocIds if legacy chunks lack embeddings
            const fallbackChunks = await db
              .select()
              .from(documentChunks)
              .where(
                and(
                  eq(documentChunks.projectId, projectId),
                  inArray(documentChunks.documentId, allowedDocIds)
                )
              )
              .limit(6);

            evidenceChunks = fallbackChunks.map((c) => ({
              chunkId: c.id,
              documentId: c.documentId,
              versionId: c.versionId,
              documentTitle: allowedDocsMap.get(c.documentId)?.title || 'Authorized Document',
              accessScope: c.accessScope,
              content: c.content,
              similarityScore: 0.5,
            }));
          }
        }

        // Pull compact authorized project context (actions, contracts, risks)
        const [projContracts, projActions, projRisks] = await Promise.all([
          db.select().from(contracts).where(eq(contracts.projectId, projectId)),
          db.select().from(actions).where(eq(actions.projectId, projectId)),
          db.select().from(risks).where(eq(risks.projectId, projectId)),
        ]);

        const projectSummary = JSON.stringify({
          name: project.name,
          code: project.code,
          projectType: project.projectType,
          status: project.status,
          progressPct: project.progressPct,
          contractorName: project.contractorName || undefined,
          jiraKeys: project.jiraKeys || undefined,
          contracts: projContracts.map((c) => ({
            number: c.contractNumber,
            contractor: c.contractorName,
            expiryDate: c.expiryDate,
            status: c.status,
            deliverables: `${c.deliverablesCompleted}/${c.deliverablesTotal}`,
          })),
          actions: projActions.map((a) => ({
            title: a.title,
            status: a.status,
            owner: a.ownerName || 'Unassigned',
            dueDate: a.dueDate,
            isAiCandidate: a.isAiCandidate,
          })),
          risks: projRisks
            .filter((r) => r.reviewStatus !== 'Dismissed')
            .map((r) => ({
              title: r.title,
              category: r.category,
              severity: r.severity,
              reviewStatus: r.reviewStatus,
            })),
        });

        // STEP 3: LLM THIRD — Grounded answer via configured AI provider (ADR-012)
        const ragResult = await aiProvider.generateGroundedAnswer({
          question: question.trim(),
          projectSummary,
          chunks: evidenceChunks,
        });

        // STEP 4: CITATION REVALIDATION — Re-verify every cited chunk belongs to allowedDocIds
        const citedSet = new Set(ragResult.citedChunkIds);
        const revalidatedCitations = evidenceChunks
          .filter((c) => allowedDocsMap.has(c.documentId) && (citedSet.size === 0 || citedSet.has(c.chunkId)))
          .map((c) => ({
            chunkId: c.chunkId,
            documentId: c.documentId,
            versionId: c.versionId,
            documentTitle: c.documentTitle,
            accessScope: c.accessScope,
            excerpt: c.content.length > 260 ? `${c.content.slice(0, 260)}...` : c.content,
            similarityScore: c.similarityScore,
          }));

        await recordAudit({
          actorUid: actor.uid,
          operation: 'RagChatQuery',
          targetType: 'Project',
          targetId: projectId,
          outcome: 'Allowed',
          correlationId: traceId,
        });

        res.json({
          answer: ragResult.answer,
          answerStatus: ragResult.answerStatus,
          citations: revalidatedCitations,
          authorizedDocumentCount: allowedDocIds.length,
          asOf: new Date().toISOString(),
          traceId,
        });
      } catch (error: any) {
        console.error('RAG query failed:', error);
        res.status(500).json({
          error: error?.message || 'Unable to process project intelligence query.',
          traceId,
        });
      }
    }
  );

  // POST /api/v1/projects/:projectId/reports — Reporting & Presentation Generator (SUB-11 & SUB-12)
  app.post('/api/v1/projects/:projectId/reports', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = parsePositiveInt(req.params.projectId);
      if (!projectId) return res.status(400).json({ error: 'Invalid project ID.' });
      const authz = await resolveAuthorizedProject(req, projectId);
      if (!authz) return res.status(404).json({ error: 'Project not found.' });

      const { reportType = 'Executive', outputFormat = 'ExecutiveSummary' } = req.body ?? {};
      const { project, isMember } = authz;
      const actor = req.dbUser!;

      const [projContracts, projActions, projRisks, projMeetings, projWorklist, rawDocs] =
        await Promise.all([
          db.select().from(contracts).where(eq(contracts.projectId, projectId)),
          db.select().from(actions).where(eq(actions.projectId, projectId)),
          db.select().from(risks).where(eq(risks.projectId, projectId)),
          db.select().from(meetings).where(eq(meetings.projectId, projectId)),
          db.select().from(worklists).where(eq(worklists.projectId, projectId)),
          db.select().from(documents).where(eq(documents.projectId, projectId)),
        ]);

      const allowedDocs = rawDocs.filter((d) =>
        canAccessScope({
          actor,
          resourceScope: d.accessScope,
          resourceOwnerUid: d.createdByUid,
          resourceDepartment: project.department,
          isProjectMember: isMember || project.ownerUid === actor.uid,
        })
      );

      const asOfIso = new Date().toISOString();
      const authorizedPayload = {
        project,
        contracts: projContracts,
        actions: projActions,
        risks: projRisks.filter((r) => r.reviewStatus !== 'Dismissed'),
        meetings: projMeetings.map((m) => ({
          title: m.title,
          date: m.meetingDate,
          summary: m.summary,
          decisions: m.decisionsJson,
        })),
        openWorklist: projWorklist.filter((w) => w.status === 'Open'),
        authorizedDocuments: allowedDocs.map((d) => ({
          id: d.id,
          title: d.title,
          type: d.docType,
          scope: d.accessScope,
        })),
      };

      const generated = await aiProvider.generateStructuredReport({
        reportType: String(reportType),
        outputFormat: String(outputFormat),
        projectName: project.name,
        authorizedDataJson: JSON.stringify(authorizedPayload),
        asOfIso,
      });

      const [saved] = await db
        .insert(reports)
        .values({
          projectId,
          reportType: String(reportType),
          outputFormat: String(outputFormat),
          title: generated.title,
          contentMarkdown: generated.contentMarkdown,
          citationsJson: JSON.stringify(
            allowedDocs.map((d) => ({ documentId: d.id, title: d.title, scope: d.accessScope }))
          ),
          generatedByUid: actor.uid,
        })
        .returning();

      await recordAudit({
        actorUid: actor.uid,
        operation: 'ReportGenerated',
        targetType: 'Report',
        targetId: saved.id,
        outcome: 'Allowed',
      });

      res.status(201).json(saved);
    } catch (error: any) {
      console.error('Report generation failed:', error);
      res.status(500).json({ error: error?.message || 'Unable to generate report.' });
    }
  });

  // =========================================================================
  // ADMIN: Per-User Browser-Assisted Folder Roots & Project-to-Folder Mapping
  // =========================================================================

  app.get('/api/v1/admin/folder-roots', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const roots = await db
        .select()
        .from(userFolderRoots)
        .where(eq(userFolderRoots.userUid, actor.uid))
        .orderBy(desc(userFolderRoots.createdAt));

      const mappings = await db
        .select()
        .from(projectFolderMappings)
        .where(eq(projectFolderMappings.userUid, actor.uid))
        .orderBy(desc(projectFolderMappings.lastScannedAt));

      res.json({ roots, mappings });
    } catch (error) {
      console.error('Failed to load folder roots:', error);
      res.status(500).json({ error: 'Unable to load user local folder configuration.' });
    }
  });

  app.post('/api/v1/admin/folder-roots', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const { label, rootPath, osPlatform = 'Windows', ocrMode = 'auto' } = req.body ?? {};
      const validPath = validateLocalPath(rootPath);
      if (!label || typeof label !== 'string' || !label.trim() || !validPath) {
        return res
          .status(400)
          .json({ error: 'Valid folder label and local system rootPath (without .. traversal) are required.' });
      }
      const safePlatform = ['Windows', 'Linux', 'MacOS'].includes(String(osPlatform))
        ? String(osPlatform)
        : 'Windows';
      const safeOcrMode = ['auto', 'full', 'off'].includes(String(ocrMode))
        ? String(ocrMode)
        : 'auto';

      const [created] = await db
        .insert(userFolderRoots)
        .values({
          userUid: actor.uid,
          label: label.trim(),
          rootPath: validPath,
          osPlatform: safePlatform,
          ocrMode: safeOcrMode,
          ocrProfile: 'pdf_ocr_hybrid_v5.4.0',
          isActive: true,
        })
        .returning();

      await recordAudit({
        actorUid: actor.uid,
        operation: 'UserFolderRootRegistered',
        targetType: 'UserFolderRoot',
        targetId: created.id,
        outcome: 'Allowed',
      });

      res.status(201).json(created);
    } catch (error) {
      console.error('Register folder root failed:', error);
      res.status(500).json({ error: 'Unable to register local system folder.' });
    }
  });

  app.delete('/api/v1/admin/folder-roots/:rootId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const rootId = parsePositiveInt(req.params.rootId);
      if (!rootId) return res.status(400).json({ error: 'Invalid folder root ID.' });

      const [existing] = await db
        .select()
        .from(userFolderRoots)
        .where(and(eq(userFolderRoots.id, rootId), eq(userFolderRoots.userUid, actor.uid)));
      if (!existing) return res.status(404).json({ error: 'Folder root not found.' });

      await db.delete(userFolderRoots).where(eq(userFolderRoots.id, rootId));
      await recordAudit({
        actorUid: actor.uid,
        operation: 'UserFolderRootDeleted',
        targetType: 'UserFolderRoot',
        targetId: rootId,
        outcome: 'Allowed',
      });
      res.json({ deleted: true, id: rootId });
    } catch (error) {
      console.error('Delete folder root failed:', error);
      res.status(500).json({ error: 'Unable to delete local folder root.' });
    }
  });

  // POST /api/v1/admin/folder-mappings/scan — Register discovered local subfolders under a user root
  app.post('/api/v1/admin/folder-mappings/scan', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const { folderRootId, folders } = req.body ?? {};
      const rootId = parsePositiveInt(String(folderRootId ?? ''));
      if (!rootId || !Array.isArray(folders) || folders.length === 0) {
        return res.status(400).json({ error: 'folderRootId and non-empty folders list are required.' });
      }

      const [root] = await db
        .select()
        .from(userFolderRoots)
        .where(and(eq(userFolderRoots.id, rootId), eq(userFolderRoots.userUid, actor.uid)));
      if (!root) return res.status(404).json({ error: 'Folder root not found.' });

      const existingMappings = await db
        .select()
        .from(projectFolderMappings)
        .where(
          and(
            eq(projectFolderMappings.folderRootId, rootId),
            eq(projectFolderMappings.userUid, actor.uid)
          )
        );
      const existingByName = new Map(existingMappings.map((m) => [m.folderName.toLowerCase(), m]));

      const sep = root.osPlatform === 'Windows' ? '\\' : '/';
      const cleanRoot = root.rootPath.replace(/[\\/]+$/, '');
      const synced = [];

      for (const item of folders.slice(0, 100)) {
        const rawName = typeof item === 'string' ? item : item?.folderName;
        const safeName = validateLocalPath(rawName)?.replace(/[\\/]+/g, '');
        if (!safeName) continue;

        const fileCount =
          typeof item === 'object' && item && Number.isFinite(Number(item.fileCount))
            ? Math.max(0, Math.floor(Number(item.fileCount)))
            : 0;
        const pdfCount =
          typeof item === 'object' && item && Number.isFinite(Number(item.pdfCount))
            ? Math.max(0, Math.floor(Number(item.pdfCount)))
            : 0;

        const existing = existingByName.get(safeName.toLowerCase());
        const fullPath = `${cleanRoot}${sep}${safeName}`;

        if (existing) {
          const [updated] = await db
            .update(projectFolderMappings)
            .set({
              discoveredFileCount: fileCount || existing.discoveredFileCount,
              discoveredPdfCount: pdfCount || existing.discoveredPdfCount,
              lastScannedAt: new Date(),
            })
            .where(eq(projectFolderMappings.id, existing.id))
            .returning();
          synced.push(updated);
        } else {
          const [inserted] = await db
            .insert(projectFolderMappings)
            .values({
              userUid: actor.uid,
              folderRootId: rootId,
              projectId: null,
              folderName: safeName,
              relativePath: safeName,
              fullPath,
              mappingStatus: 'Unmapped',
              discoveredFileCount: fileCount,
              discoveredPdfCount: pdfCount,
              lastScannedAt: new Date(),
            })
            .returning();
          synced.push(inserted);
        }
      }

      await db
        .update(userFolderRoots)
        .set({ lastScannedAt: new Date() })
        .where(eq(userFolderRoots.id, rootId));

      await recordAudit({
        actorUid: actor.uid,
        operation: 'LocalFoldersScanned',
        targetType: 'UserFolderRoot',
        targetId: rootId,
        outcome: 'Allowed',
      });

      res.status(201).json({ syncedCount: synced.length, items: synced });
    } catch (error) {
      console.error('Folder scan sync failed:', error);
      res.status(500).json({ error: 'Unable to synchronize discovered folders.' });
    }
  });

  // POST /api/v1/admin/folder-mappings/:mappingId/map — Map a local folder to an authorized existing project
  app.post(
    '/api/v1/admin/folder-mappings/:mappingId/map',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const actor = req.dbUser!;
        const mappingId = parsePositiveInt(req.params.mappingId);
        const projectId = parsePositiveInt(String(req.body?.projectId ?? ''));
        if (!mappingId || !projectId) {
          return res.status(400).json({ error: 'Valid mappingId and projectId are required.' });
        }

        const [mapping] = await db
          .select()
          .from(projectFolderMappings)
          .where(
            and(
              eq(projectFolderMappings.id, mappingId),
              eq(projectFolderMappings.userUid, actor.uid)
            )
          );
        if (!mapping) return res.status(404).json({ error: 'Folder mapping not found.' });

        const authz = await resolveAuthorizedProject(req, projectId);
        if (!authz) return res.status(404).json({ error: 'Authorized project not found.' });

        const [updated] = await db
          .update(projectFolderMappings)
          .set({
            projectId,
            mappingStatus:
              authz.project.approvalStatus === 'PendingApproval'
                ? 'PendingProjectApproval'
                : 'Mapped',
          })
          .where(eq(projectFolderMappings.id, mappingId))
          .returning();

        await db
          .update(projects)
          .set({ localFolderPath: mapping.fullPath, updatedAt: new Date() })
          .where(eq(projects.id, projectId));

        await recordAudit({
          actorUid: actor.uid,
          operation: 'LocalFolderMappedToProject',
          targetType: 'ProjectFolderMapping',
          targetId: mappingId,
          outcome: 'Allowed',
        });

        res.json(updated);
      } catch (error) {
        console.error('Map folder failed:', error);
        res.status(500).json({ error: 'Unable to map local folder to project.' });
      }
    }
  );

  // POST /api/v1/admin/folder-mappings/:mappingId/unmap
  app.post(
    '/api/v1/admin/folder-mappings/:mappingId/unmap',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const actor = req.dbUser!;
        const mappingId = parsePositiveInt(req.params.mappingId);
        if (!mappingId) return res.status(400).json({ error: 'Invalid mapping ID.' });

        const [mapping] = await db
          .select()
          .from(projectFolderMappings)
          .where(
            and(
              eq(projectFolderMappings.id, mappingId),
              eq(projectFolderMappings.userUid, actor.uid)
            )
          );
        if (!mapping) return res.status(404).json({ error: 'Folder mapping not found.' });

        const [updated] = await db
          .update(projectFolderMappings)
          .set({ projectId: null, mappingStatus: 'Unmapped' })
          .where(eq(projectFolderMappings.id, mappingId))
          .returning();

        await recordAudit({
          actorUid: actor.uid,
          operation: 'LocalFolderUnmapped',
          targetType: 'ProjectFolderMapping',
          targetId: mappingId,
          outcome: 'Allowed',
        });

        res.json(updated);
      } catch (error) {
        console.error('Unmap folder failed:', error);
        res.status(500).json({ error: 'Unable to unmap local folder.' });
      }
    }
  );

  // POST /api/v1/admin/folder-mappings/:mappingId/propose-project
  // Proposes a NEW project directly from an unmapped local folder -> requires Expert approval!
  app.post(
    '/api/v1/admin/folder-mappings/:mappingId/propose-project',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const actor = req.dbUser!;
        const mappingId = parsePositiveInt(req.params.mappingId);
        if (!mappingId) return res.status(400).json({ error: 'Invalid mapping ID.' });

        const [mapping] = await db
          .select()
          .from(projectFolderMappings)
          .where(
            and(
              eq(projectFolderMappings.id, mappingId),
              eq(projectFolderMappings.userUid, actor.uid)
            )
          );
        if (!mapping) return res.status(404).json({ error: 'Folder mapping not found.' });

        const {
          code,
          name,
          projectType = 'Outsourced',
          department,
          contractorName = '',
          jiraKeys = '',
          description = '',
        } = req.body ?? {};

        const finalName = (typeof name === 'string' && name.trim()) || mapping.folderName;
        const autoCode = `FLD-${mapping.id}-${Date.now().toString().slice(-4)}`;
        const finalCode = (typeof code === 'string' && code.trim().toUpperCase()) || autoCode;
        const safeType = PROJECT_TYPES.has(projectType) ? projectType : 'Outsourced';

        const [createdProject] = await db
          .insert(projects)
          .values({
            code: finalCode,
            name: finalName,
            projectType: safeType,
            status: 'Active',
            approvalStatus: 'PendingApproval',
            sourceChannel: 'LocalFolder',
            localFolderPath: mapping.fullPath,
            accessScope: 'Project',
            department: (typeof department === 'string' && department.trim()) || actor.department,
            sponsor: actor.displayName || actor.email,
            description:
              String(description || '').trim() ||
              `Proposed from local folder: ${mapping.fullPath}`,
            jiraKeys: safeType === 'Internal' ? String(jiraKeys || '').trim() : '',
            contractorName: safeType === 'Outsourced' ? String(contractorName || '').trim() : '',
            progressPct: 0,
            ownerUid: actor.uid,
          })
          .returning();

        await db.insert(projectMembers).values({
          projectId: createdProject.id,
          userUid: actor.uid,
          memberEmail: actor.email,
          memberRole: 'ProjectManager',
        });

        const [updatedMapping] = await db
          .update(projectFolderMappings)
          .set({
            projectId: createdProject.id,
            mappingStatus: 'PendingProjectApproval',
          })
          .where(eq(projectFolderMappings.id, mappingId))
          .returning();

        await recordAudit({
          actorUid: actor.uid,
          operation: 'ProjectProposedViaLocalFolder',
          targetType: 'Project',
          targetId: createdProject.id,
          outcome: 'Allowed',
        });

        res.status(201).json({ project: createdProject, mapping: updatedMapping });
      } catch (error) {
        console.error('Propose project from folder failed:', error);
        res.status(500).json({ error: 'Unable to propose project from local folder.' });
      }
    }
  );

  // GET /api/v1/ocr/profile — Unified Python service / tool boundary for Hybrid OCR v5.4.0 (ARC-012-03)
  app.get('/api/v1/ocr/profile', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const profile = await getOcrEngineProfile();
      res.json(profile);
    } catch (error) {
      console.error('OCR profile check failed:', error);
      res.status(500).json({ error: 'Unable to read Hybrid OCR profile.' });
    }
  });

  // GET /api/v1/audit-logs — Authenticated user's own security audit entries (or SystemAdmin/Executive)
  app.get('/api/v1/audit-logs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const actor = req.dbUser!;
      const rows = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.actorUid, actor.uid))
        .orderBy(desc(auditLogs.createdAt))
        .limit(40);
      res.json({ items: rows });
    } catch (error) {
      console.error('Audit logs query failed:', error);
      res.status(500).json({ error: 'Unable to load audit trail.' });
    }
  });

  // Serve Vite dev middleware in development or built static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? '3000');
  app.listen(port, '0.0.0.0', () => {
    console.info(`Enterprise IT Project Intelligence Copilot running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
