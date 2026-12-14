import crypto from 'node:crypto';
import { db } from '../db/index.ts';
import { auditLogs } from '../db/schema.ts';
import type { DbUser } from '../db/users.ts';

export type AccessScope =
  | 'Personal'
  | 'Project'
  | 'Department'
  | 'Organization'
  | 'System';

const BOOTSTRAP_EXPERT_EMAILS = new Set(
  (process.env.BOOTSTRAP_EXPERT_EMAILS || 'ali.tahmasb@gmail.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

/**
 * Authorization First RBAC + ABAC evaluator (ADR-009, SEC-004).
 * - Fails closed whenever principal or scope attributes are missing.
 * - SystemAdmin does NOT implicitly gain read access to confidential project or organizational content.
 * - Project scope strictly requires explicit project membership or ownership.
 */
export function canAccessScope(params: {
  actor: DbUser | undefined;
  resourceScope: string;
  resourceOwnerUid: string;
  resourceDepartment: string;
  isProjectMember: boolean;
}): boolean {
  const { actor, resourceScope, resourceOwnerUid, resourceDepartment, isProjectMember } = params;
  if (!actor || !actor.uid) return false;

  switch (resourceScope) {
    case 'Personal':
      return actor.uid === resourceOwnerUid;
    case 'Project':
      return isProjectMember || actor.uid === resourceOwnerUid;
    case 'Department':
      return (
        actor.department.toLowerCase() === resourceDepartment.toLowerCase() &&
        (actor.role === 'DepartmentManager' || actor.role === 'Executive')
      );
    case 'Organization':
      return actor.role === 'Executive';
    case 'System':
      return actor.role === 'SystemAdmin';
    default:
      return false;
  }
}

/**
 * Determines whether the caller is authorized as an Expert Reviewer to approve/reject
 * proposed projects (submitted via Website or Local Folder discovery).
 */
export function canReviewProjectProposals(actor: DbUser | undefined): boolean {
  if (!actor || !actor.uid) return false;
  if (
    actor.role === 'ProjectManager' ||
    actor.role === 'DepartmentManager' ||
    actor.role === 'Executive'
  ) {
    return true;
  }
  return BOOTSTRAP_EXPERT_EMAILS.has(actor.email.trim().toLowerCase());
}

/**
 * Mandatory security audit recorder (SEC-005).
 * Fails closed by default (`failClosed: true`) so security-critical mutations
 * and RAG queries abort if audit persistence fails.
 */
export async function recordAudit(params: {
  actorUid: string;
  operation: string;
  targetType: string;
  targetId: string | number;
  outcome: 'Allowed' | 'Denied' | 'Error';
  correlationId?: string;
  failClosed?: boolean;
  writeAudit?: (entry: {
    actorUid: string;
    operation: string;
    targetType: string;
    targetId: string;
    outcome: 'Allowed' | 'Denied' | 'Error';
    correlationId: string;
  }) => Promise<void>;
}): Promise<string> {
  const correlationId = params.correlationId || crypto.randomBytes(6).toString('hex');
  const entry = {
    actorUid: params.actorUid,
    operation: params.operation,
    targetType: params.targetType,
    targetId: String(params.targetId),
    outcome: params.outcome,
    correlationId,
  };
  try {
    if (params.writeAudit) {
      await params.writeAudit(entry);
    } else {
      await db.insert(auditLogs).values(entry);
    }
  } catch (error) {
    console.error('Audit log insert failed:', error);
    if (params.failClosed !== false) {
      throw new Error('Mandatory security audit logging failed; operation aborted (fail-closed).', {
        cause: error,
      });
    }
  }
  return correlationId;
}
