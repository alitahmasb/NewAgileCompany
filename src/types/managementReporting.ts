export interface ReportingStatusCount {
  status: string;
  count: number;
}

export interface ManagementProject {
  id: number;
  code: string;
  name: string;
  projectType: string;
  status: string;
  approvalStatus: string;
  department: string;
  progressPct: number;
  updatedAt: string;
}

export interface ManagementAction {
  id: number;
  projectId: number;
  projectCode: string;
  projectName: string;
  title: string;
  status: string;
  priority: string;
  ownerName: string;
  department: string;
  dueAt: string | null;
  sourceType: string;
  sourceReference: string;
}

export interface ManagementActivity {
  id: number;
  projectId: number;
  projectName: string;
  actionId: number;
  actionTitle: string;
  eventType: string;
  actorDisplayName: string;
  occurredAt: string;
}

export interface ManagementDashboardData {
  asOf: string;
  projectCount: number;
  actionCount: number;
  pendingAiProposalCount: number;
  criticalOrHighCount: number;
  overdueCount: number;
  upcomingCount: number;
  projectStatuses: ReportingStatusCount[];
  actionStatuses: ReportingStatusCount[];
  projects: ManagementProject[];
  criticalAndHighActions: ManagementAction[];
  overdueActions: ManagementAction[];
  upcomingActions: ManagementAction[];
  recentActivities: ManagementActivity[];
}

export type InstantReportProject = ManagementProject;

export interface InstantReportAction {
  id: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  ownerName: string;
  department: string;
  dueAt: string | null;
  completedAt: string | null;
  createdAt: string;
  sourceType: string;
  sourceReference: string;
  isOverdue: boolean;
}

export interface InstantReportHistory {
  id: number;
  actionId: number;
  actionTitle: string;
  eventType: string;
  actorDisplayName: string;
  note: string;
  occurredAt: string;
}

export interface InstantReportCoverage {
  section: string;
  available: boolean;
  recordCount: number | null;
}

export interface InstantProjectReportData {
  generatedAt: string;
  project: InstantReportProject;
  actionCount: number;
  completedActionCount: number;
  openActionCount: number;
  overdueActionCount: number;
  criticalOrHighActionCount: number;
  pendingAiProposalCount: number;
  actionStatuses: ReportingStatusCount[];
  actions: InstantReportAction[];
  history: InstantReportHistory[];
  coverage: InstantReportCoverage[];
}
