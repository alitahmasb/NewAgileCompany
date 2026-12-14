import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, ClipboardList, RefreshCw } from 'lucide-react';
import { ApiRequestError, apiRequest } from '../lib/api.ts';
import { useLocale, type TranslationKey } from '../i18n/LocaleContext.tsx';
import type {
  ActionHistory,
  ActionMember,
  ActionPriority,
  ActionProject,
  ActionStatus,
  ActionSummary,
  CreateAiProposalRequest,
  CreateManualActionRequest,
  CreateProjectRequest,
  ManagedAction,
} from '../types/actions.ts';

type ActionDraft = {
  title: string;
  description: string;
  priority: ActionPriority;
  assigneeUserId: string;
  dueAt: string;
  sourceType: 'Email' | 'Meeting' | 'Contract' | 'Document';
  sourceReference: string;
  evidenceText: string;
  confidence: string;
};

const EMPTY_DRAFT: ActionDraft = {
  title: '',
  description: '',
  priority: 'Medium',
  assigneeUserId: '',
  dueAt: '',
  sourceType: 'Document',
  sourceReference: '',
  evidenceText: '',
  confidence: '0.5',
};

const inputClass =
  'w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none';
const buttonClass =
  'inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
const primaryButtonClass =
  'inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50';

interface Props {
  createProjectRequest?: number;
}

function dateValue(value: string): string | null {
  return value ? new Date(`${value}T00:00:00`).toISOString() : null;
}

function endDateValue(value: string): string | null {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + 1);
  return date.toISOString();
}

function dateInputValue(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiRequestError ? `${fallback}: ${error.message}` : fallback;
}

export function ActionWorklist({ createProjectRequest = 0 }: Props) {
  const { locale, t, label } = useLocale();
  const [projects, setProjects] = useState<ActionProject[]>([]);
  const [members, setMembers] = useState<ActionMember[]>([]);
  const [items, setItems] = useState<ManagedAction[]>([]);
  const [summary, setSummary] = useState<ActionSummary>({
    total: 0,
    new: 0,
    pendingApproval: 0,
    inProgress: 0,
    overdue: 0,
    completed: 0,
  });
  const [filters, setFilters] = useState({
    projectId: '',
    assignee: '',
    priority: '',
    status: '',
    dueFrom: '',
    dueTo: '',
  });
  const [selected, setSelected] = useState<ManagedAction | null>(null);
  const [detailMembers, setDetailMembers] = useState<ActionMember[]>([]);
  const [history, setHistory] = useState<ActionHistory[]>([]);
  const [draft, setDraft] = useState<ActionDraft>(EMPTY_DRAFT);
  const [editDraft, setEditDraft] = useState<ActionDraft>(EMPTY_DRAFT);
  const [followUpNote, setFollowUpNote] = useState('');
  const [approveAssignee, setApproveAssignee] = useState('');
  const [approveDueAt, setApproveDueAt] = useState('');
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [projectDraft, setProjectDraft] = useState<CreateProjectRequest>({
    code: '',
    name: '',
    projectType: 'Internal',
  });
  const [mode, setMode] = useState<'Manual' | 'AI'>('Manual');
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const mutationInProgress = useRef(false);

  const activeMembers = useMemo(() => members.filter((member) => member.isActive), [members]);
  const detailActiveMembers = useMemo(
    () => detailMembers.filter((member) => member.isActive),
    [detailMembers]
  );

  useEffect(() => {
    if (createProjectRequest > 0) setCreateProjectOpen(true);
  }, [createProjectRequest]);

  useEffect(() => {
    let active = true;
    apiRequest<ActionProject[]>('/api/v1/action-projects')
      .then((result) => {
        if (active) setProjects(result);
      })
      .catch((error: unknown) => {
        if (active) setNotice({ kind: 'error', text: errorText(error, t('worklistError')) });
      });
    return () => {
      active = false;
    };
  }, [refreshVersion, t]);

  useEffect(() => {
    let active = true;
    if (!filters.projectId) {
      setMembers([]);
      return () => {
        active = false;
      };
    }

    apiRequest<ActionMember[]>(`/api/v1/action-projects/${filters.projectId}/members`)
      .then((result) => {
        if (active) setMembers(result);
      })
      .catch((error: unknown) => {
        if (active) setNotice({ kind: 'error', text: errorText(error, t('worklistError')) });
      });
    return () => {
      active = false;
    };
  }, [filters.projectId, refreshVersion, t]);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams();
    if (filters.projectId) query.set('projectId', filters.projectId);
    if (filters.assignee === 'unassigned') query.set('includeUnassigned', 'true');
    else if (filters.assignee) query.set('assigneeUserId', filters.assignee);
    if (filters.priority) query.set('priority', filters.priority);
    if (filters.status) query.set('status', filters.status);
    const dueFrom = dateValue(filters.dueFrom);
    const dueTo = endDateValue(filters.dueTo);
    if (dueFrom) query.set('dueFrom', dueFrom);
    if (dueTo) query.set('dueTo', dueTo);
    const queryString = query.toString();
    const suffix = queryString ? `?${queryString}` : '';
    const summaryQuery = new URLSearchParams(query);
    summaryQuery.delete('status');

    setLoading(true);
    Promise.all([
      apiRequest<{ items: ManagedAction[] }>(`/api/v1/actions${suffix}`),
      apiRequest<ActionSummary>(`/api/v1/actions/summary?${summaryQuery.toString()}`),
    ])
      .then(([actionResult, summaryResult]) => {
        if (!active) return;
        setItems(actionResult.items);
        setSummary(summaryResult);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setNotice({ kind: 'error', text: errorText(error, t('worklistError')) });
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, refreshVersion, t]);

  useEffect(() => {
    let active = true;
    if (!selected) {
      setHistory([]);
      setDetailMembers([]);
      return () => {
        active = false;
      };
    }

    Promise.all([
      apiRequest<ActionHistory[]>(`/api/v1/actions/${selected.id}/history`),
      apiRequest<ActionMember[]>(`/api/v1/action-projects/${selected.projectId}/members`),
    ])
      .then(([historyResult, memberResult]) => {
        if (!active) return;
        setHistory(historyResult);
        setDetailMembers(memberResult);
      })
      .catch((error: unknown) => {
        if (active) setNotice({ kind: 'error', text: errorText(error, t('worklistError')) });
      });
    setEditDraft({
      title: selected.title,
      description: selected.description,
      priority: selected.priority,
      assigneeUserId: selected.assigneeUserId ?? '',
      dueAt: dateInputValue(selected.dueAt),
      sourceType: selected.sourceType === 'Manual' ? 'Document' : selected.sourceType,
      sourceReference: selected.sourceReference,
      evidenceText: selected.evidenceText,
      confidence: String(selected.confidence ?? 0.5),
    });
    setApproveAssignee(selected.assigneeUserId ?? '');
    setApproveDueAt(dateInputValue(selected.dueAt));
    setEditing(false);
    return () => {
      active = false;
    };
  }, [selected?.id, refreshVersion, t]);

  function updateDraft(
    key: keyof ActionDraft,
    value: string
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function updateEditDraft(
    key: keyof ActionDraft,
    value: string
  ) {
    setEditDraft((current) => ({ ...current, [key]: value }));
  }

  async function runMutation<T>(operation: () => Promise<T>, successKey: TranslationKey) {
    if (mutationInProgress.current) return null;
    mutationInProgress.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const result = await operation();
      setNotice({ kind: 'success', text: t(successKey) });
      setRefreshVersion((current) => current + 1);
      return result;
    } catch (error) {
      setNotice({ kind: 'error', text: errorText(error, t('worklistError')) });
      return null;
    } finally {
      mutationInProgress.current = false;
      setBusy(false);
    }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const project = await runMutation(
      () => apiRequest<ActionProject>('/api/v1/action-projects', {
        method: 'POST',
        body: JSON.stringify({
          ...projectDraft,
          code: projectDraft.code.trim(),
          name: projectDraft.name.trim(),
        }),
      }),
      'worklistProjectCreated'
    );
    if (project) {
      setProjects((current) => [...current, project]);
      setSelected(null);
      setFilters((current) => ({ ...current, projectId: String(project.id), assignee: '' }));
      setProjectDraft({ code: '', name: '', projectType: 'Internal' });
      setCreateProjectOpen(false);
    }
  }

  async function createAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!filters.projectId) return;
    let created: ManagedAction | null;
    if (mode === 'Manual') {
      const request: CreateManualActionRequest = {
        title: draft.title.trim(),
        description: draft.description.trim(),
        priority: draft.priority,
        assigneeUserId: draft.assigneeUserId || null,
        dueAt: dateValue(draft.dueAt),
      };
      created = await runMutation(
        () => apiRequest<ManagedAction>(`/api/v1/action-projects/${filters.projectId}/actions`, {
          method: 'POST',
          body: JSON.stringify(request),
        }),
        'worklistActionSaved'
      );
    } else {
      const request: CreateAiProposalRequest = {
        title: draft.title.trim(),
        description: draft.description.trim(),
        priority: draft.priority,
        sourceType: draft.sourceType,
        sourceReference: draft.sourceReference.trim(),
        evidenceText: draft.evidenceText.trim(),
        confidence: Number(draft.confidence),
      };
      created = await runMutation(
        () => apiRequest<ManagedAction>(`/api/v1/action-projects/${filters.projectId}/action-proposals`, {
          method: 'POST',
          body: JSON.stringify(request),
        }),
        'worklistActionSaved'
      );
    }
    if (created) {
      setDraft(EMPTY_DRAFT);
      setSelected(created);
    }
  }

  async function saveAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const body = selected.isAiProposal
      ? {
          title: editDraft.title.trim(),
          description: editDraft.description.trim(),
          priority: editDraft.priority,
          sourceType: editDraft.sourceType,
          sourceReference: editDraft.sourceReference.trim(),
          evidenceText: editDraft.evidenceText.trim(),
          confidence: Number(editDraft.confidence),
        }
      : {
          title: editDraft.title.trim(),
          description: editDraft.description.trim(),
          priority: editDraft.priority,
          assigneeUserId: editDraft.assigneeUserId || null,
          dueAt: dateValue(editDraft.dueAt),
        };
    const updated = await runMutation(
      () => apiRequest<ManagedAction>(
        selected.isAiProposal
          ? `/api/v1/actions/${selected.id}/proposal`
          : `/api/v1/actions/${selected.id}`,
        { method: selected.isAiProposal ? 'PATCH' : 'PUT', body: JSON.stringify(body) }
      ),
      'worklistActionUpdated'
    );
    if (updated) {
      setSelected(updated);
      setEditing(false);
    }
  }

  async function changeStatus(status: ActionStatus) {
    if (!selected) return;
    const updated = await runMutation(
      async () => {
        await apiRequest<unknown>(`/api/v1/actions/${selected.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        });
        return apiRequest<ManagedAction>(`/api/v1/actions/${selected.id}`);
      },
      'worklistActionUpdated'
    );
    if (updated) setSelected(updated);
  }

  async function reviewProposal(approve: boolean) {
    if (!selected) return;
    const path = `/api/v1/actions/${selected.id}/${approve ? 'approve' : 'reject'}`;
    const body = approve
      ? { assigneeUserId: approveAssignee, dueAt: dateValue(approveDueAt) }
      : {};
    const updated = await runMutation(
      () => apiRequest<ManagedAction>(path, { method: 'POST', body: JSON.stringify(body) }),
      approve ? 'worklistProposalApproved' : 'worklistProposalRejected'
    );
    if (updated) setSelected(updated);
  }

  async function addFollowUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !followUpNote.trim()) return;
    const result = await runMutation(
      () => apiRequest<ActionHistory>(`/api/v1/actions/${selected.id}/follow-ups`, {
        method: 'POST',
        body: JSON.stringify({ note: followUpNote.trim() }),
      }),
      'worklistFollowupSaved'
    );
    if (result) {
      setFollowUpNote('');
      setHistory((current) => [result, ...current]);
    }
  }

  const sourceLabel = (source: ManagedAction['sourceType']) =>
    label('actionSource', source);
  const statusLabel = (status: ActionStatus) => label('status', status);
  const formatDate = (value: string | null) =>
    value
      ? new Date(value).toLocaleDateString(locale === 'fa' ? 'fa-IR' : 'en-US')
      : t('worklistNoDueDate');

  function renderActionFields(
    value: ActionDraft,
    update: (key: keyof ActionDraft, next: string) => void,
    includeAssignee: boolean,
    includeAiFields: boolean,
    assignableMembers: ActionMember[] = activeMembers
  ) {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="text-xs font-medium text-slate-700">{t('worklistTitleLabel')}</span>
          <input required maxLength={256} className={inputClass} value={value.title}
            onChange={(event) => update('title', event.target.value)} />
        </label>
        <label className="space-y-1">
          <span className="text-xs font-medium text-slate-700">{t('worklistPriority')}</span>
          <select className={inputClass} value={value.priority}
            onChange={(event) => update('priority', event.target.value)}>
            {(['Critical', 'High', 'Medium', 'Low'] as const).map((priority) => (
              <option key={priority} value={priority}>{label('priority', priority)}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 sm:col-span-2">
          <span className="text-xs font-medium text-slate-700">{t('worklistDescription')}</span>
          <textarea maxLength={8000} rows={2} className={inputClass} value={value.description}
            onChange={(event) => update('description', event.target.value)} />
        </label>
        {includeAssignee && (
          <label className="space-y-1">
            <span className="text-xs font-medium text-slate-700">{t('worklistAssignee')}</span>
            <select className={inputClass} value={value.assigneeUserId}
              onChange={(event) => update('assigneeUserId', event.target.value)}>
              <option value="">{t('worklistUnassigned')}</option>
              {assignableMembers.map((member) => (
                <option key={member.userId} value={member.userId}>{member.displayName}</option>
              ))}
            </select>
          </label>
        )}
        {includeAssignee && (
          <label className="space-y-1">
            <span className="text-xs font-medium text-slate-700">{t('worklistDueDate')}</span>
            <input type="date" className={inputClass} value={value.dueAt}
              onChange={(event) => update('dueAt', event.target.value)} />
          </label>
        )}
        {includeAiFields && (
          <>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700">{t('worklistSourceType')}</span>
              <select className={inputClass} value={value.sourceType}
                onChange={(event) => update('sourceType', event.target.value)}>
                {(['Email', 'Meeting', 'Contract', 'Document'] as const).map((source) => (
                  <option key={source} value={source}>{sourceLabel(source)}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium text-slate-700">{t('worklistConfidence')}</span>
              <input required type="number" min="0" max="1" step="0.01" className={inputClass}
                value={value.confidence} onChange={(event) => update('confidence', event.target.value)} />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">{t('worklistSourceReference')}</span>
              <input required maxLength={1024} className={inputClass} value={value.sourceReference}
                onChange={(event) => update('sourceReference', event.target.value)} />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-medium text-slate-700">{t('worklistEvidence')}</span>
              <textarea required maxLength={12000} rows={3} className={inputClass} value={value.evidenceText}
                onChange={(event) => update('evidenceText', event.target.value)} />
            </label>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('worklistPageTitle')}</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">{t('worklistSubtitle')}</p>
        </div>
        <button type="button" className={buttonClass} onClick={() => setRefreshVersion((value) => value + 1)}>
          <RefreshCw className="h-3.5 w-3.5" />
          {t('worklistRefresh')}
        </button>
      </header>

      {notice && (
        <div className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${
          notice.kind === 'error'
            ? 'border-red-200 bg-red-50 text-red-800'
            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
        }`}>
          {notice.kind === 'error' && <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {[
          [t('worklistTotal'), summary.total, 'text-slate-900'],
          [t('worklistNew'), summary.new, 'text-blue-700'],
          [t('worklistPending'), summary.pendingApproval, 'text-amber-700'],
          [t('worklistInProgress'), summary.inProgress, 'text-indigo-700'],
          [t('worklistOverdue'), summary.overdue, 'text-red-700'],
          [t('worklistCompleted'), summary.completed, 'text-emerald-700'],
        ].map(([title, count, color]) => (
          <div key={String(title)} className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-500">{title}</div>
            <div className={`mt-1 font-mono text-2xl font-bold tabular-nums ${color}`}>{count}</div>
          </div>
        ))}
      </section>

      {projects.length === 0 && (
        <section className="rounded-lg border border-slate-200 bg-white p-6 text-center">
          <ClipboardList className="mx-auto h-8 w-8 text-slate-400" />
          <p className="my-3 text-sm text-slate-600">{t('worklistNoProjects')}</p>
          <button type="button" className={primaryButtonClass}
            onClick={() => setCreateProjectOpen((open) => !open)}>
            {t('worklistCreateProject')}
          </button>
        </section>
      )}

      {projects.length > 0 && (
        <>
          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <select aria-label={t('worklistAllProjects')} className={inputClass} value={filters.projectId}
                onChange={(event) => {
                  setSelected(null);
                  setFilters((value) => ({ ...value, projectId: event.target.value, assignee: '' }));
                }}>
                <option value="">{t('worklistAllProjects')}</option>
                {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
              <select aria-label={t('worklistAllOwners')} className={inputClass} value={filters.assignee}
                onChange={(event) => setFilters((value) => ({ ...value, assignee: event.target.value }))}>
                <option value="">{t('worklistAllOwners')}</option>
                <option value="unassigned">{t('worklistUnassigned')}</option>
                {activeMembers.map((member) => <option key={member.userId} value={member.userId}>{member.displayName}</option>)}
              </select>
              <select aria-label={t('worklistAllPriorities')} className={inputClass} value={filters.priority}
                onChange={(event) => setFilters((value) => ({ ...value, priority: event.target.value }))}>
                <option value="">{t('worklistAllPriorities')}</option>
                {(['Critical', 'High', 'Medium', 'Low'] as const).map((priority) =>
                  <option key={priority} value={priority}>{label('priority', priority)}</option>)}
              </select>
              <select aria-label={t('worklistAllStatuses')} className={inputClass} value={filters.status}
                onChange={(event) => setFilters((value) => ({ ...value, status: event.target.value }))}>
                <option value="">{t('worklistAllStatuses')}</option>
                <option value="PendingApproval">{label('reviewStatus', 'PendingApproval')}</option>
                <option value="Overdue">{t('worklistOverdue')}</option>
                {(['Open', 'InProgress', 'Blocked', 'Delayed', 'Completed', 'Cancelled'] as const).map((status) =>
                  <option key={status} value={status}>{statusLabel(status)}</option>)}
              </select>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500">{t('worklistDueFrom')}</span>
                <input type="date" className={inputClass} value={filters.dueFrom}
                  onChange={(event) => setFilters((value) => ({ ...value, dueFrom: event.target.value }))} />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500">{t('worklistDueTo')}</span>
                <input type="date" className={inputClass} value={filters.dueTo}
                  onChange={(event) => setFilters((value) => ({ ...value, dueTo: event.target.value }))} />
              </label>
            </div>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">{t('worklistCreateAction')}</h2>
              <div className="flex gap-1 rounded-md bg-slate-100 p-1">
                {(['Manual', 'AI'] as const).map((tab) => (
                  <button key={tab} type="button" onClick={() => setMode(tab)}
                    className={`rounded px-3 py-1.5 text-xs font-medium ${
                      mode === tab ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}>
                    {tab === 'Manual' ? t('worklistManualAction') : t('worklistAiProposal')}
                  </button>
                ))}
              </div>
            </div>
            {!filters.projectId && <p className="mb-3 text-xs text-amber-700">{t('worklistProjectRequired')}</p>}
            <form onSubmit={createAction} className="space-y-4">
              {renderActionFields(draft, updateDraft, mode === 'Manual', mode === 'AI')}
              <button type="submit" className={primaryButtonClass} disabled={busy || !filters.projectId}>
                {busy ? t('submitting') : t('worklistCreate')}
              </button>
            </form>
          </section>
        </>
      )}

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">{t('worklistLoading')}</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">{t('worklistNoActions')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-start">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="px-4 py-3 text-start">{t('worklistTitleLabel')}</th>
                  <th className="px-4 py-3 text-start">{t('worklistAllProjects')}</th>
                  <th className="px-4 py-3 text-start">{t('actionSourceLabel')}</th>
                  <th className="px-4 py-3 text-start">{t('worklistAssignee')}</th>
                  <th className="px-4 py-3 text-start">{t('worklistDueDate')}</th>
                  <th className="px-4 py-3 text-start">{t('worklistActionStatus')}</th>
                  <th className="px-4 py-3 text-start">{t('worklistPriority')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {items.map((action) => (
                  <tr key={action.id} onClick={() => setSelected(action)}
                    className={`cursor-pointer hover:bg-slate-50 ${selected?.id === action.id ? 'bg-blue-50/60' : ''}`}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{action.title}</div>
                      {action.isAiProposal && (
                        <div className="mt-1 text-[11px] text-amber-700">
                          {label('reviewStatus', action.reviewStatus)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{action.projectName}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{sourceLabel(action.sourceType)}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {action.assigneeDisplayName || t('worklistUnassigned')}
                    </td>
                    <td className={`px-4 py-3 text-xs ${action.isOverdue ? 'font-semibold text-red-700' : 'text-slate-600'}`}>
                      {formatDate(action.dueAt)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{statusLabel(action.status)}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{label('priority', action.priority)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && (
        <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">{t('worklistDetails')}: {selected.title}</h2>
              <p className="mt-1 text-xs text-slate-500">
                {selected.projectName} · {sourceLabel(selected.sourceType)} · {label('priority', selected.priority)}
              </p>
            </div>
            {!selected.isAiProposal && selected.reviewStatus === 'NotRequired' && !editing && (
              <button type="button" className={buttonClass} onClick={() => setEditing(true)}>{t('worklistEdit')}</button>
            )}
          </div>

          {editing ? (
            <form onSubmit={saveAction} className="space-y-4">
              {renderActionFields(
                editDraft,
                updateEditDraft,
                !selected.isAiProposal,
                selected.isAiProposal,
                detailActiveMembers
              )}
              <div className="flex gap-2">
                <button type="submit" className={primaryButtonClass} disabled={busy}>{t('worklistSave')}</button>
                <button type="button" className={buttonClass} onClick={() => setEditing(false)}>{t('worklistCancel')}</button>
              </div>
            </form>
          ) : (
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <p><span className="text-slate-500">{t('worklistDescription')}: </span>{selected.description || t('worklistNoDescription')}</p>
              <p><span className="text-slate-500">{t('worklistAssignee')}: </span>{selected.assigneeDisplayName || t('worklistUnassigned')}</p>
              <p><span className="text-slate-500">{t('worklistDueDate')}: </span>{formatDate(selected.dueAt)}</p>
              <p><span className="text-slate-500">{t('worklistActionStatus')}: </span>{statusLabel(selected.status)}</p>
              {selected.isAiProposal && (
                <>
                  <p><span className="text-slate-500">{t('worklistSourceReference')}: </span><span className="bidi-ltr">{selected.sourceReference}</span></p>
                  <p><span className="text-slate-500">{t('worklistConfidence')}: </span>{selected.confidence ?? '—'}</p>
                  <p><span className="text-slate-500">{t('worklistReviewStatus')}: </span>{label('reviewStatus', selected.reviewStatus)}</p>
                  <p className="sm:col-span-2">
                    <span className="text-slate-500">{t('worklistEvidence')}: </span>
                    {selected.evidenceText || t('worklistNoEvidence')}
                  </p>
                </>
              )}
            </div>
          )}

          {selected.isAiProposal && selected.reviewStatus === 'PendingApproval' && (
            <div className="space-y-3 rounded-md border border-amber-200 bg-amber-50/60 p-3">
              <p className="text-xs font-medium text-amber-900">{t('worklistReviewStatus')}: {label('reviewStatus', selected.reviewStatus)}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-700">{t('worklistAssignee')}</span>
                  <select required className={inputClass} value={approveAssignee}
                    onChange={(event) => setApproveAssignee(event.target.value)}>
                    <option value="">{t('worklistUnassigned')}</option>
                    {detailActiveMembers.map((member) =>
                      <option key={member.userId} value={member.userId}>{member.displayName}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-medium text-slate-700">{t('worklistDueDate')}</span>
                  <input type="date" className={inputClass} value={approveDueAt}
                    onChange={(event) => setApproveDueAt(event.target.value)} />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primaryButtonClass} disabled={busy || !approveAssignee}
                  onClick={() => reviewProposal(true)}>{t('worklistApprove')}</button>
                <button type="button" className={buttonClass} disabled={busy}
                  onClick={() => reviewProposal(false)}>{t('worklistReject')}</button>
                <button type="button" className={buttonClass} disabled={busy}
                  onClick={() => setEditing(true)}>{t('worklistEdit')}</button>
              </div>
            </div>
          )}

          {selected.reviewStatus !== 'PendingApproval' && selected.reviewStatus !== 'Rejected' && (
            <label className="block max-w-sm space-y-1">
              <span className="text-xs font-medium text-slate-700">{t('worklistActionStatus')}</span>
              <select className={inputClass} value={selected.status}
                disabled={busy}
                onChange={(event) => changeStatus(event.target.value as ActionStatus)}>
                {(['Open', 'InProgress', 'Blocked', 'Delayed', 'Completed', 'Cancelled'] as const).map((status) =>
                  <option key={status} value={status}>{statusLabel(status)}</option>)}
              </select>
            </label>
          )}

          {selected.reviewStatus !== 'PendingApproval' && selected.reviewStatus !== 'Rejected' && (
            <form onSubmit={addFollowUp} className="flex flex-col gap-2 sm:flex-row">
              <label className="flex-1 space-y-1">
                <span className="text-xs font-medium text-slate-700">{t('worklistFollowup')}</span>
                <input required maxLength={2000} className={inputClass} value={followUpNote}
                  placeholder={t('worklistFollowupPlaceholder')}
                  onChange={(event) => setFollowUpNote(event.target.value)} />
              </label>
              <button type="submit" className={`${primaryButtonClass} self-end`} disabled={busy}>
                {t('worklistAddFollowup')}
              </button>
            </form>
          )}

          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-800">{t('worklistHistory')}</h3>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">—</p>
            ) : (
              <ol className="space-y-2 border-s-2 border-slate-200 ps-3">
                {history.map((entry) => (
                  <li key={entry.id} className="text-xs text-slate-600">
                    <div className="font-medium text-slate-800">
                      {entry.actorDisplayName} · {label('actionEvent', entry.eventType)}
                    </div>
                    <div className="mt-0.5">
                      {entry.newStatus
                        ? `${entry.previousStatus ? statusLabel(entry.previousStatus as ActionStatus) : '—'} → ${statusLabel(entry.newStatus as ActionStatus)}`
                        : ''}
                      {entry.note ? ` · ${entry.note}` : ''}
                    </div>
                    <time className="text-[10px] text-slate-400">
                      {new Date(entry.occurredAt).toLocaleString(locale === 'fa' ? 'fa-IR' : 'en-US')}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      )}

      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <button type="button" className="text-sm font-semibold text-slate-800"
          onClick={() => setCreateProjectOpen((open) => !open)}>
          {t('worklistCreateProject')}
        </button>
        {createProjectOpen && (
          <form onSubmit={createProject} className="mt-3 grid gap-3 sm:grid-cols-4">
            <input required maxLength={64} className={inputClass} placeholder={t('worklistProjectCode')}
              value={projectDraft.code}
              onChange={(event) => setProjectDraft((value) => ({ ...value, code: event.target.value }))} />
            <input required maxLength={256} className={inputClass} placeholder={t('worklistProjectName')}
              value={projectDraft.name}
              onChange={(event) => setProjectDraft((value) => ({ ...value, name: event.target.value }))} />
            <select className={inputClass} value={projectDraft.projectType}
              onChange={(event) => setProjectDraft((value) => ({
                ...value,
                projectType: event.target.value as CreateProjectRequest['projectType'],
              }))}>
              <option value="Internal">{label('projectType', 'Internal')}</option>
              <option value="Outsourced">{label('projectType', 'Outsourced')}</option>
            </select>
            <button type="submit" className={primaryButtonClass} disabled={busy}>{t('worklistCreateProject')}</button>
          </form>
        )}
      </section>
    </div>
  );
}
