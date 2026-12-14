import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessScope, canReviewProjectProposals, recordAudit } from '../src/server/policy.ts';
import { resolveAiProvider, validateVectorDimensions } from '../src/server/aiProvider.ts';
import { canAccessUserFolderResource, validateLocalPath } from '../src/server/validation.ts';
import type { DbUser } from '../src/db/users.ts';

function makeUser(overrides: Partial<DbUser>): DbUser {
  return {
    uid: 'u-default',
    email: 'member@example.com',
    displayName: 'Test Member',
    role: 'ProjectMember',
    department: 'Core Banking',
    createdAt: new Date(),
    ...overrides,
  };
}

test('SEC-004: canAccessScope fails closed when actor is missing or scope is unknown', () => {
  assert.equal(
    canAccessScope({
      actor: undefined,
      resourceScope: 'Project',
      resourceOwnerUid: 'u-1',
      resourceDepartment: 'Core Banking',
      isProjectMember: true,
    }),
    false
  );

  assert.equal(
    canAccessScope({
      actor: makeUser({ uid: 'u-1', role: 'Executive' }),
      resourceScope: 'UnknownScope',
      resourceOwnerUid: 'u-1',
      resourceDepartment: 'Core Banking',
      isProjectMember: true,
    }),
    false
  );
});

test('SEC-004: SystemAdmin does NOT implicitly access confidential Project, Department, or Organization scopes', () => {
  const sysAdmin = makeUser({ uid: 'u-admin', role: 'SystemAdmin', department: 'IT Ops' });

  for (const scope of ['Personal', 'Project', 'Department', 'Organization']) {
    assert.equal(
      canAccessScope({
        actor: sysAdmin,
        resourceScope: scope,
        resourceOwnerUid: 'u-owner',
        resourceDepartment: 'IT Ops',
        isProjectMember: false,
      }),
      false,
      `SystemAdmin must be denied on ${scope}`
    );
  }

  assert.equal(
    canAccessScope({
      actor: sysAdmin,
      resourceScope: 'System',
      resourceOwnerUid: 'u-owner',
      resourceDepartment: 'IT Ops',
      isProjectMember: false,
    }),
    true
  );
});

test('SEC-004: RBAC/ABAC negative matrix across Personal, Project, Department, and Organization scopes', () => {
  const member = makeUser({ uid: 'u-member', role: 'ProjectMember', department: 'Core Banking' });
  const deptMgr = makeUser({ uid: 'u-dm', role: 'DepartmentManager', department: 'Core Banking' });
  const otherDeptMgr = makeUser({ uid: 'u-dm2', role: 'DepartmentManager', department: 'Payments' });
  const exec = makeUser({ uid: 'u-exec', role: 'Executive', department: 'Core Banking' });

  // Personal scope: only owner
  assert.equal(
    canAccessScope({
      actor: exec,
      resourceScope: 'Personal',
      resourceOwnerUid: 'u-member',
      resourceDepartment: 'Core Banking',
      isProjectMember: true,
    }),
    false
  );
  assert.equal(
    canAccessScope({
      actor: member,
      resourceScope: 'Personal',
      resourceOwnerUid: 'u-member',
      resourceDepartment: 'Core Banking',
      isProjectMember: false,
    }),
    true
  );

  // Project scope: explicit membership or ownership required even for Executive
  assert.equal(
    canAccessScope({
      actor: exec,
      resourceScope: 'Project',
      resourceOwnerUid: 'u-owner',
      resourceDepartment: 'Core Banking',
      isProjectMember: false,
    }),
    false
  );
  assert.equal(
    canAccessScope({
      actor: exec,
      resourceScope: 'Project',
      resourceOwnerUid: 'u-owner',
      resourceDepartment: 'Core Banking',
      isProjectMember: true,
    }),
    true
  );

  // Department scope: requires same department + DepartmentManager/Executive
  assert.equal(
    canAccessScope({
      actor: member,
      resourceScope: 'Department',
      resourceOwnerUid: 'u-owner',
      resourceDepartment: 'Core Banking',
      isProjectMember: true,
    }),
    false
  );
  assert.equal(
    canAccessScope({
      actor: otherDeptMgr,
      resourceScope: 'Department',
      resourceOwnerUid: 'u-owner',
      resourceDepartment: 'Core Banking',
      isProjectMember: false,
    }),
    false
  );
  assert.equal(
    canAccessScope({
      actor: deptMgr,
      resourceScope: 'Department',
      resourceOwnerUid: 'u-owner',
      resourceDepartment: 'Core Banking',
      isProjectMember: false,
    }),
    true
  );

  // Organization scope: Executive only
  assert.equal(
    canAccessScope({
      actor: deptMgr,
      resourceScope: 'Organization',
      resourceOwnerUid: 'u-owner',
      resourceDepartment: 'Core Banking',
      isProjectMember: true,
    }),
    false
  );
  assert.equal(
    canAccessScope({
      actor: exec,
      resourceScope: 'Organization',
      resourceOwnerUid: 'u-owner',
      resourceDepartment: 'Payments',
      isProjectMember: false,
    }),
    true
  );
});

test('Expert proposal review gate blocks least-privilege ProjectMember and SystemAdmin', () => {
  const member = makeUser({ uid: 'u-m', role: 'ProjectMember', email: 'regular@bank.local' });
  const sysAdmin = makeUser({ uid: 'u-sa', role: 'SystemAdmin', email: 'sysadmin@bank.local' });
  const pm = makeUser({ uid: 'u-pm', role: 'ProjectManager', email: 'pm@bank.local' });

  assert.equal(canReviewProjectProposals(member), false);
  assert.equal(canReviewProjectProposals(sysAdmin), false);
  assert.equal(canReviewProjectProposals(pm), true);
});

test('SEC-005: recordAudit fails closed when audit persistence fails', async () => {
  await assert.rejects(
    () =>
      recordAudit({
        actorUid: 'u-1',
        operation: 'ProjectReview',
        targetType: 'Project',
        targetId: 42,
        outcome: 'Allowed',
        writeAudit: async () => {
          throw new Error('Simulated audit store outage');
        },
      }),
    /Mandatory security audit logging failed/
  );

  let writtenOp = '';
  const cid = await recordAudit({
    actorUid: 'u-1',
    operation: 'ProjectReview',
    targetType: 'Project',
    targetId: 42,
    outcome: 'Allowed',
    writeAudit: async (entry) => {
      writtenOp = entry.operation;
    },
  });
  assert.equal(writtenOp, 'ProjectReview');
  assert.ok(cid.length >= 8);
});

test('FOLD-360-01 / QA-360-01: validateLocalPath rejects traversal & control chars; folder ownership isolates users', () => {
  assert.equal(validateLocalPath('D:\\Projects\\IT'), 'D:\\Projects\\IT');
  assert.equal(validateLocalPath('/srv/projects/core'), '/srv/projects/core');
  assert.equal(validateLocalPath('..\\Windows\\System32'), null);
  assert.equal(validateLocalPath('D:\\Projects\\..\\Secrets'), null);
  assert.equal(validateLocalPath('/var/data/../../etc/passwd'), null);
  assert.equal(validateLocalPath('D:\\Projects\0\\evil'), null);
  assert.equal(validateLocalPath('D:\\Projects\nInjected'), null);
  assert.equal(validateLocalPath('   '), null);
  assert.equal(validateLocalPath('a'.repeat(501)), null);

  assert.equal(canAccessUserFolderResource('user-a', 'user-a'), true);
  assert.equal(canAccessUserFolderResource('user-a', 'user-b'), false);
  assert.equal(canAccessUserFolderResource(undefined, 'user-a'), false);
  assert.equal(canAccessUserFolderResource('user-a', undefined), false);
});

test('ARC-012-01: resolveAiProvider defaults to local Ollama (qwen3.5:4b / qwen3-embedding:0.6b 1024d) without Gemini key', () => {
  const provider = resolveAiProvider({ AI_PROVIDER: '', GEMINI_API_KEY: '' });
  const profile = provider.getProfile();
  assert.equal(profile.provider, 'ollama');
  assert.equal(profile.generationModel, 'qwen3.5:4b');
  assert.equal(profile.embeddingModel, 'qwen3-embedding:0.6b');
  assert.equal(profile.embeddingDimensions, 1024);
  assert.equal(profile.offlineCapable, true);

  const forcedOllama = resolveAiProvider({ AI_PROVIDER: 'ollama', GEMINI_API_KEY: 'dummy-preview-key' });
  assert.equal(forcedOllama.getProfile().provider, 'ollama');
});

test('ARC-012-01: validateVectorDimensions rejects mismatched vector sizes', () => {
  assert.throws(
    () => validateVectorDimensions(new Array(768).fill(0.1), 1024, 'qwen3-embedding:0.6b'),
    /Incompatible embedding dimensions/
  );
  const ok = validateVectorDimensions(new Array(1024).fill(0.25), 1024, 'qwen3-embedding:0.6b');
  assert.equal(ok.length, 1024);
});
