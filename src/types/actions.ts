export type ActionStatus =
  | 'Open'
  | 'InProgress'
  | 'Blocked'
  | 'Delayed'
  | 'Completed'
  | 'Cancelled';

export type ActionPriority = 'Critical' | 'High' | 'Medium' | 'Low';

export interface ActionProject {
  id: number;
  code: string;
  name: string;
  projectType: 'Internal' | 'Outsourced';
  status: string;
  ownerUserId: string;
  ownerDisplayName: string;
  currentUserRole: string;
  createdAt: string;
}

export interface ActionMember {
  userId: string;
  userName: string;
  displayName: string;
  roleCode: string;
  isActive: boolean;
  addedAt: string;
}

export interface ManagedAction {
  id: number;
  projectId: number;
  projectName: string;
  title: string;
  description: string;
  status: ActionStatus;
  priority: ActionPriority;
  assigneeUserId: string | null;
  assigneeDisplayName: string;
  dueAt: string | null;
  sourceType: 'Manual' | 'Email' | 'Meeting' | 'Contract' | 'Document';
  sourceReference: string;
  evidenceText: string;
  confidence: number | null;
  isAiProposal: boolean;
  reviewStatus: 'NotRequired' | 'PendingApproval' | 'Approved' | 'Rejected';
  createdByUserId: string;
  reviewedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  isOverdue: boolean;
}

export interface ActionSummary {
  total: number;
  new: number;
  pendingApproval: number;
  inProgress: number;
  overdue: number;
  completed: number;
}

export interface ActionHistory {
  id: number;
  eventType: string;
  actorUserId: string;
  actorDisplayName: string;
  previousStatus: string | null;
  newStatus: string | null;
  previousPriority: string | null;
  newPriority: string | null;
  previousAssigneeUserId: string | null;
  newAssigneeUserId: string | null;
  previousReviewStatus: string | null;
  newReviewStatus: string | null;
  previousTitle: string | null;
  newTitle: string | null;
  note: string;
  occurredAt: string;
}

export interface CreateProjectRequest {
  code: string;
  name: string;
  projectType: 'Internal' | 'Outsourced';
}

export interface CreateManualActionRequest {
  title: string;
  description: string;
  priority: ActionPriority;
  assigneeUserId: string | null;
  dueAt: string | null;
}

export interface CreateAiProposalRequest {
  title: string;
  description: string;
  priority: ActionPriority;
  sourceType: 'Email' | 'Meeting' | 'Contract' | 'Document';
  sourceReference: string;
  evidenceText: string;
  confidence: number;
}
