import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  FileText,
  GitBranch,
  MessageSquare,
  Play,
  Plus,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useLocale } from '../i18n/LocaleContext.tsx';
import type {
  AccessScope,
  ActionStatus,
  ChatAnswerResponse,
  Project360Data,
  ReportRecord,
} from '../types/api.ts';
import { KnowledgeGraphView } from './KnowledgeGraphView.tsx';

type WorkspaceTab =
  | 'overview'
  | 'copilot'
  | 'documents'
  | 'actions'
  | 'meetings'
  | 'contracts'
  | 'governance'
  | 'reports';

const ACTION_STATUSES: ActionStatus[] = [
  'Open',
  'InProgress',
  'Blocked',
  'Delayed',
  'Completed',
  'Cancelled',
];

function statusTextTone(status: string): string {
  switch (status) {
    case 'Completed':
    case 'Active':
    case 'Confirmed':
    case 'Resolved':
    case 'Grounded':
    case 'Approved':
      return 'text-emerald-700';
    case 'Delayed':
    case 'Blocked':
    case 'Critical':
    case 'AtRisk':
    case 'Expired':
    case 'Rejected':
      return 'text-red-700';
    case 'InProgress':
    case 'NearExpiry':
    case 'High':
    case 'Candidate':
    case 'InsufficientEvidence':
    case 'PendingApproval':
      return 'text-amber-700';
    default:
      return 'text-slate-600';
  }
}

interface Props {
  data: Project360Data;
  onRefresh: () => Promise<void>;
}

export function ProjectWorkspace({ data, onRefresh }: Props) {
  const { locale, t, label } = useLocale();
  const { project } = data;
  const [tab, setTab] = useState<WorkspaceTab>('overview');
  const [banner, setBanner] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  // Copilot RAG chat state
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [chatHistory, setChatHistory] = useState<
    Array<{ question: string; response: ChatAnswerResponse }>
  >([]);

  // Background AI analysis state
  const [runningBgAi, setRunningBgAi] = useState(false);

  // Document ingest form
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState('PDF');
  const [docScope, setDocScope] = useState<AccessScope>('Project');
  const [docFileName, setDocFileName] = useState('');
  const [docContent, setDocContent] = useState('');
  const [ingestingDoc, setIngestingDoc] = useState(false);

  // Action create form
  const [actionTitle, setActionTitle] = useState('');
  const [actionOwner, setActionOwner] = useState('');
  const [actionDue, setActionDue] = useState('');
  const [actionSource, setActionSource] = useState('');
  const [creatingAction, setCreatingAction] = useState(false);

  // Meeting create form
  const [meetingTitle, setMeetingTitle] = useState('');
  const [meetingDate, setMeetingDate] = useState('');
  const [meetingAttendees, setMeetingAttendees] = useState('');
  const [meetingAudio, setMeetingAudio] = useState('');
  const [meetingTranscript, setMeetingTranscript] = useState('');
  const [creatingMeeting, setCreatingMeeting] = useState(false);

  // Contract create form
  const [contractNumber, setContractNumber] = useState('');
  const [contractorName, setContractorName] = useState(project.contractorName || '');
  const [contractTitle, setContractTitle] = useState('');
  const [contractValue, setContractValue] = useState('');
  const [contractExpiry, setContractExpiry] = useState('');
  const [guaranteeExpiry, setGuaranteeExpiry] = useState('');
  const [creatingContract, setCreatingContract] = useState(false);

  // Worklist resolution drafts
  const [resolutionNotes, setResolutionNotes] = useState<Record<number, string>>({});

  // Reports generator
  const [reportType, setReportType] = useState('Executive');
  const [outputFormat, setOutputFormat] = useState('ExecutiveSummary');
  const [generatingReport, setGeneratingReport] = useState(false);
  const [selectedReport, setSelectedReport] = useState<ReportRecord | null>(
    data.reports[0] ?? null
  );

  function showInfo(text: string) {
    setBanner({ kind: 'info', text });
  }
  function showError(text: string) {
    setBanner({ kind: 'error', text });
  }

  async function handleBackgroundAnalysis() {
    setRunningBgAi(true);
    setBanner(null);
    try {
      const res = await apiRequest<{ risksAdded: number; worklistAdded: number }>(
        `/api/v1/projects/${project.id}/background-analysis`,
        { method: 'POST' }
      );
      await onRefresh();
      showInfo(
        locale === 'fa'
          ? `پایش هوشمند انجام شد: ${res.risksAdded} ریسک پیشنهادی و ${res.worklistAdded} مورد کارتابل هوشمند برای بازبینی انسانی ثبت شد.`
          : `Background intelligence scan completed: ${res.risksAdded} candidate risk(s) and ${res.worklistAdded} Smart Worklist item(s) surfaced.`
      );
    } catch (err: any) {
      showError(err.message || 'Background analysis failed.');
    } finally {
      setRunningBgAi(false);
    }
  }

  async function handleAskCopilot(e: FormEvent, presetQuestion?: string) {
    e.preventDefault();
    const q = (presetQuestion ?? question).trim();
    if (!q) return;
    setAsking(true);
    setBanner(null);
    try {
      const response = await apiRequest<ChatAnswerResponse>(
        `/api/v1/projects/${project.id}/chat/queries`,
        {
          method: 'POST',
          body: JSON.stringify({ question: q }),
        }
      );
      setChatHistory((prev) => [{ question: q, response }, ...prev]);
      if (!presetQuestion) setQuestion('');
    } catch (err: any) {
      showError(err.message || 'Unable to query project Digital Brain.');
    } finally {
      setAsking(false);
    }
  }

  async function handleIngestDocument(e: FormEvent) {
    e.preventDefault();
    setIngestingDoc(true);
    setBanner(null);
    try {
      const res = await apiRequest<{
        duplicate: boolean;
        sha256Hash?: string;
        chunkCount?: number;
        embeddedCount?: number;
        message?: string;
      }>(`/api/v1/projects/${project.id}/documents`, {
        method: 'POST',
        body: JSON.stringify({
          title: docTitle,
          docType,
          accessScope: docScope,
          fileName: docFileName,
          contentText: docContent,
        }),
      });
      if (res.duplicate) {
        showInfo(
          locale === 'fa'
            ? `سند تکراری با هش SHA-256 یکسان (${res.sha256Hash?.slice(0, 12)}...) در این پروژه شناسایی شد و از نمایه‌سازی مجدد صرف‌نظر گردید.`
            : res.message || `Duplicate SHA-256 detected (${res.sha256Hash?.slice(0, 12)}...).`
        );
      } else {
        setDocTitle('');
        setDocFileName('');
        setDocContent('');
        await onRefresh();
        showInfo(
          locale === 'fa'
            ? `سند ثبت و نمایه‌سازی شد: ${res.chunkCount ?? 0} قطعه استخراج و ${res.embeddedCount ?? 0} بردار ذخیره گردید.`
            : `Document indexed: ${res.chunkCount ?? 0} chunk(s) extracted and ${res.embeddedCount ?? 0} embedding(s) stored.`
        );
      }
    } catch (err: any) {
      showError(err.message || 'Document ingestion failed.');
    } finally {
      setIngestingDoc(false);
    }
  }

  async function handleCreateAction(e: FormEvent) {
    e.preventDefault();
    setCreatingAction(true);
    setBanner(null);
    try {
      await apiRequest(`/api/v1/projects/${project.id}/actions`, {
        method: 'POST',
        body: JSON.stringify({
          title: actionTitle,
          ownerName: actionOwner,
          dueDate: actionDue,
          sourceReference: actionSource || 'Manual Entry',
        }),
      });
      setActionTitle('');
      setActionOwner('');
      setActionDue('');
      setActionSource('');
      await onRefresh();
      showInfo(
        actionOwner.trim()
          ? locale === 'fa'
            ? 'اقدام ثبت و به پروژه متصل شد.'
            : 'Action recorded and linked to project.'
          : locale === 'fa'
            ? 'اقدام بدون مسئول ثبت شد و مورد «اقدام بدون مسئول» در کارتابل هوشمند ایجاد گردید.'
            : 'Action recorded without owner; queued in Smart Worklist.'
      );
    } catch (err: any) {
      showError(err.message || 'Unable to create action.');
    } finally {
      setCreatingAction(false);
    }
  }

  async function handleStatusChange(actionId: number, status: ActionStatus) {
    setBanner(null);
    try {
      await apiRequest(`/api/v1/actions/${actionId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await onRefresh();
    } catch (err: any) {
      showError(err.message || 'Unable to update status.');
    }
  }

  async function handleApproveAction(actionId: number) {
    setBanner(null);
    try {
      await apiRequest(`/api/v1/actions/${actionId}/approve`, { method: 'POST' });
      await onRefresh();
      showInfo(
        locale === 'fa'
          ? 'اقدام پیشنهادی هوش مصنوعی به‌عنوان رکورد مصوب پروژه تأیید شد.'
          : 'AI-extracted action candidate approved as an authoritative project record.'
      );
    } catch (err: any) {
      showError(err.message || 'Unable to approve action.');
    }
  }

  async function handleCreateMeeting(e: FormEvent) {
    e.preventDefault();
    setCreatingMeeting(true);
    setBanner(null);
    try {
      const res = await apiRequest<{
        extracted: {
          decisionsCount: number;
          candidateActionsCount: number;
          candidateRisksCount: number;
          worklistItemsCreated: number;
        };
      }>(`/api/v1/projects/${project.id}/meetings`, {
        method: 'POST',
        body: JSON.stringify({
          title: meetingTitle,
          meetingDate,
          attendees: meetingAttendees,
          audioFileName: meetingAudio,
          transcript: meetingTranscript,
        }),
      });
      setMeetingTitle('');
      setMeetingDate('');
      setMeetingAttendees('');
      setMeetingAudio('');
      setMeetingTranscript('');
      await onRefresh();
      showInfo(
        locale === 'fa'
          ? `جلسه تحلیل شد: ${res.extracted.decisionsCount} تصمیم، ${res.extracted.candidateActionsCount} اقدام پیشنهادی و ${res.extracted.worklistItemsCreated} مورد کارتابل هوشمند استخراج گردید.`
          : `Meeting analyzed: ${res.extracted.decisionsCount} decision(s), ${res.extracted.candidateActionsCount} candidate action(s), and ${res.extracted.worklistItemsCreated} worklist item(s).`
      );
    } catch (err: any) {
      showError(err.message || 'Meeting analysis failed.');
    } finally {
      setCreatingMeeting(false);
    }
  }

  async function handleCreateContract(e: FormEvent) {
    e.preventDefault();
    setCreatingContract(true);
    setBanner(null);
    try {
      await apiRequest(`/api/v1/projects/${project.id}/contracts`, {
        method: 'POST',
        body: JSON.stringify({
          contractNumber,
          contractorName,
          title: contractTitle,
          valueAmount: Number(contractValue) || 0,
          expiryDate: contractExpiry,
          guaranteeExpiry,
        }),
      });
      setContractNumber('');
      setContractTitle('');
      setContractValue('');
      setContractExpiry('');
      setGuaranteeExpiry('');
      await onRefresh();
      showInfo(locale === 'fa' ? 'قرارداد با موفقیت ثبت شد.' : 'Contract registered under project.');
    } catch (err: any) {
      showError(err.message || 'Unable to register contract.');
    } finally {
      setCreatingContract(false);
    }
  }

  async function handleReviewRisk(riskId: number, reviewStatus: 'Confirmed' | 'Dismissed') {
    setBanner(null);
    try {
      await apiRequest(`/api/v1/risks/${riskId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ reviewStatus }),
      });
      await onRefresh();
    } catch (err: any) {
      showError(err.message || 'Unable to update risk review.');
    }
  }

  async function handleResolveWorklist(itemId: number) {
    const note = (resolutionNotes[itemId] || '').trim();
    if (!note) {
      showError(
        locale === 'fa'
          ? 'پیش از بستن مورد کارتابل هوشمند، توضیح رفع ابهام را وارد کنید.'
          : 'Enter a resolution note before closing this Smart Worklist item.'
      );
      return;
    }
    setBanner(null);
    try {
      await apiRequest(`/api/v1/worklist/${itemId}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ resolutionNote: note }),
      });
      setResolutionNotes((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
      await onRefresh();
      showInfo(
        locale === 'fa'
          ? 'مورد کارتابل هوشمند رفع و در لاگ ممیزی ثبت شد.'
          : 'Smart Worklist item resolved and recorded in the audit trail.'
      );
    } catch (err: any) {
      showError(err.message || 'Unable to resolve worklist item.');
    }
  }

  async function handleGenerateReport(e: FormEvent) {
    e.preventDefault();
    setGeneratingReport(true);
    setBanner(null);
    try {
      const created = await apiRequest<ReportRecord>(`/api/v1/projects/${project.id}/reports`, {
        method: 'POST',
        body: JSON.stringify({ reportType, outputFormat }),
      });
      setSelectedReport(created);
      await onRefresh();
      showInfo(
        locale === 'fa'
          ? `گزارش «${created.title}» بر اساس شواهد مجاز تولید شد.`
          : `Report "${created.title}" generated from authorized project evidence.`
      );
    } catch (err: any) {
      showError(err.message || 'Report generation failed.');
    } finally {
      setGeneratingReport(false);
    }
  }

  function downloadMarkdown(report: ReportRecord) {
    const blob = new Blob([report.contentMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.code.toLowerCase()}-${report.reportType.toLowerCase()}-${report.outputFormat.toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const openWorklistCount = data.worklist.filter((w) => w.status === 'Open').length;
  const activeRisksCount = data.risks.filter((r) => r.reviewStatus !== 'Dismissed').length;

  const tabs: Array<{ id: WorkspaceTab; labelText: string; count?: number }> = [
    { id: 'overview', labelText: t('tabOverview') },
    { id: 'copilot', labelText: t('tabCopilot') },
    { id: 'documents', labelText: t('tabDocuments'), count: data.documents.length },
    { id: 'actions', labelText: t('tabActions'), count: data.actions.length },
    { id: 'meetings', labelText: t('tabMeetings'), count: data.meetings.length },
    { id: 'contracts', labelText: t('tabContracts'), count: data.contracts.length },
    {
      id: 'governance',
      labelText: t('tabGovernance'),
      count: openWorklistCount + activeRisksCount,
    },
    { id: 'reports', labelText: t('tabReports'), count: data.reports.length },
  ];

  const samplePrompts =
    locale === 'fa'
      ? [
          `وضعیت فعلی و مهم‌ترین ریسک‌های پروژه ${project.name} چیست؟`,
          'کدام اسناد با یکدیگر تعارض دارند؟',
          'کدام اقدامات دارای تأخیر یا بدون مسئول هستند؟',
          'خلاصه وضعیت قرارداد و ضمانت‌نامه‌ها را با ذکر منبع ارائه بده.',
        ]
      : [
          `What is the current status and top risks of ${project.name}?`,
          'Which documents contradict one another?',
          'Which actions are delayed or missing owners?',
          'Summarize contract and guarantee status with citations.',
        ];

  return (
    <div className="space-y-6">
      <div
        role="status"
        className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
      >
        {t('legacyFeaturesUnavailable')}
      </div>

      {/* Project Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
              <span className="bidi-ltr">{project.code}</span>
              <span aria-hidden="true">·</span>
              <span>{label('projectType', project.projectType)}</span>
              <span aria-hidden="true">·</span>
              <span>{project.department}</span>
              <span aria-hidden="true">·</span>
              <span>{label('scope', project.accessScope)}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-semibold ${statusTextTone(project.approvalStatus)}`}>
                {label('approval', project.approvalStatus || 'Approved')}
              </span>
              <span aria-hidden="true">·</span>
              <span>{label('sourceChannel', project.sourceChannel || 'Web')}</span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{project.name}</h1>
            {project.description && (
              <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
                {project.description}
              </p>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleBackgroundAnalysis}
              disabled
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {runningBgAi ? t('runningScanBtn') : t('runScanBtn')}
            </button>
            <button
              type="button"
              onClick={() => setTab('copilot')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              {t('askBrainBtn')}
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        <div className="mt-6 pt-4 border-t border-slate-200 flex items-center gap-1 overflow-x-auto">
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {item.labelText}
                {typeof item.count === 'number' && (
                  <span
                    className={`ms-1.5 font-mono tabular-nums ${
                      active ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <fieldset
        disabled
        aria-label={t('legacyFeaturesUnavailable')}
        className="min-w-0 border-0 p-0"
      >
        <legend className="sr-only">{t('legacyFeaturesUnavailable')}</legend>
      {banner && (
        <div
          className={`rounded-md border px-4 py-3 text-sm flex items-center justify-between gap-4 ${
            banner.kind === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-medium underline shrink-0"
          >
            {t('dismiss')}
          </button>
        </div>
      )}

      {/* TAB 1: PROJECT 360 OVERVIEW & KNOWLEDGE GRAPH */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">{t('colStatus')}</div>
              <div className={`mt-1 text-lg font-semibold ${statusTextTone(project.status)}`}>
                {label('status', project.status)}
              </div>
              <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                {t('colProgress')}: {project.progressPct}%
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">{t('authorizedDocsTitle')}</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {data.documents.length}
              </div>
              <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                {data.documents.reduce((acc, d) => acc + d.chunkCount, 0)} RAG chunks
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">{t('tabActions')}</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {data.actions.length}
              </div>
              <div className="mt-1 text-xs text-red-700 font-mono tabular-nums">
                {data.actions.filter((a) => a.status === 'Delayed' || a.status === 'Blocked').length}{' '}
                {t('colDelayed')}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">{t('kpiRisks')}</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {activeRisksCount}
              </div>
              <div className="mt-1 text-xs text-amber-700 font-mono tabular-nums">
                {data.risks.filter((r) => r.reviewStatus === 'Candidate').length}{' '}
                {label('status', 'Candidate')}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-4">
              <div className="text-xs text-slate-500">{t('kpiWorklist')}</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                {openWorklistCount}
              </div>
              <div className="mt-1 text-xs text-slate-500">{label('status', 'Open')}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-6">
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <GitBranch className="w-4 h-4 text-slate-500" />
                    {t('projectGraphTitle')}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">{t('projectGraphDesc')}</p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500 bidi-ltr">
                  {data.knowledgeGraph.nodes.length}N · {data.knowledgeGraph.edges.length}E
                </span>
              </div>
              <div className="mt-4">
                <KnowledgeGraphView
                  graph={data.knowledgeGraph}
                  onSelectEntityType={(et) => {
                    if (et === 'Document') setTab('documents');
                    if (et === 'Contract') setTab('contracts');
                    if (et === 'Meeting') setTab('meetings');
                    if (et === 'Action') setTab('actions');
                    if (et === 'Risk') setTab('governance');
                  }}
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
                {t('projectProfileTitle')}
              </h2>
              <dl className="space-y-3 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">{t('classification')}</dt>
                  <dd className="font-medium text-slate-900 text-end">
                    {label('projectType', project.projectType)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">{t('colApprovalSource')}</dt>
                  <dd className="font-medium text-end">
                    <span className={statusTextTone(project.approvalStatus)}>
                      {label('approval', project.approvalStatus || 'Approved')}
                    </span>
                    <span className="text-slate-400"> · </span>
                    <span className="text-slate-700">
                      {label('sourceChannel', project.sourceChannel || 'Web')}
                    </span>
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">{t('sponsor')}</dt>
                  <dd className="font-medium text-slate-900 text-end">
                    {project.sponsor || t('notAssigned')}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">{t('department')}</dt>
                  <dd className="font-medium text-slate-900 text-end">{project.department}</dd>
                </div>
                {project.localFolderPath && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500">{t('localFolderMapped')}</dt>
                    <dd className="font-mono text-xs text-slate-900 text-end bidi-ltr break-all">
                      {project.localFolderPath}
                    </dd>
                  </div>
                )}
                {project.projectType === 'Internal' ? (
                  <>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">{t('jiraKeys')}</dt>
                      <dd className="font-mono text-xs text-slate-900 text-end bidi-ltr">
                        {project.jiraKeys || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">{t('internalBudget')}</dt>
                      <dd className="font-mono text-xs text-slate-900 text-end">
                        {project.internalBudget || '—'}
                      </dd>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">{t('contractorName')}</dt>
                      <dd className="font-medium text-slate-900 text-end">
                        {project.contractorName || t('notAssigned')}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">{t('linkedContracts')}</dt>
                      <dd className="font-mono text-xs text-slate-900 text-end tabular-nums">
                        {data.contracts.length}
                      </dd>
                    </div>
                  </>
                )}
              </dl>

              <div className="pt-4 border-t border-slate-200">
                <div className="text-xs font-medium text-slate-700 mb-2 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-slate-500" />
                  {t('authorizedMembers')} ({data.members.length})
                </div>
                <ul className="space-y-1.5 text-xs text-slate-600">
                  {data.members.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-2">
                      <span className="truncate bidi-ltr">{m.memberEmail}</span>
                      <span className="text-slate-400 shrink-0">
                        {label('role', m.memberRole)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: EXECUTIVE COPILOT (AUTHORIZATION-FIRST RAG CHAT) */}
      {tab === 'copilot' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
          <div className="pb-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-700" />
                {t('copilotTitle')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{t('copilotDesc')}</p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {data.documents.length} {t('permittedDocs')}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {samplePrompts.map((sample) => (
              <button
                key={sample}
                type="button"
                disabled={asking}
                onClick={(e) => handleAskCopilot(e, sample)}
                className="px-3 py-1.5 text-xs text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors text-start"
              >
                {sample}
              </button>
            ))}
          </div>

          <form onSubmit={handleAskCopilot} className="flex gap-3">
            <input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={t('askPlaceholder')}
              className="flex-1 rounded-md border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-700 focus:outline-none"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              {asking ? t('analyzingBtn') : t('queryBrainBtn')}
            </button>
          </form>

          {chatHistory.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 border-t border-slate-200">
              {t('copilotEmpty')}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border-t border-slate-200">
              {chatHistory.map((turn, idx) => (
                <div key={`${turn.response.traceId}-${idx}`} className="py-5 space-y-4">
                  <div className="text-sm font-semibold text-slate-900">{turn.question}</div>
                  <div className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                    {turn.response.answer}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 font-mono">
                    <span className={statusTextTone(turn.response.answerStatus)}>
                      {label('status', turn.response.answerStatus)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{turn.response.citations.length}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums bidi-ltr">
                      {new Date(turn.response.asOf).toLocaleString()}
                    </span>
                  </div>

                  {turn.response.citations.length > 0 && (
                    <div className="space-y-2 pt-2">
                      <div className="text-xs font-medium text-slate-700">
                        {t('verifiedCitations')}
                      </div>
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                        {turn.response.citations.map((cit) => (
                          <div key={cit.chunkId} className="p-3 bg-slate-50/60 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-slate-900">
                                {cit.documentTitle}
                              </span>
                              <span className="font-mono tabular-nums text-slate-500 bidi-ltr">
                                Doc #{cit.documentId} v{cit.versionId} · {cit.accessScope} ·{' '}
                                {(cit.similarityScore * 100).toFixed(1)}%
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed">{cit.excerpt}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DOCUMENTS & SHA-256 DEDUPLICATION */}
      {tab === 'documents' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleIngestDocument}
            className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 h-fit"
          >
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2 pb-3 border-b border-slate-200">
              <FileText className="w-4 h-4 text-slate-500" />
              {t('ingestDocTitle')}
            </h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('docTitleLabel')}
              </label>
              <input
                required
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('docFormatLabel')}
                </label>
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm focus:border-blue-700 focus:outline-none"
                >
                  <option value="PDF">PDF (Hybrid OCR)</option>
                  <option value="Word">Word</option>
                  <option value="Excel">Excel</option>
                  <option value="PowerPoint">PowerPoint</option>
                  <option value="Email">Email (Outlook)</option>
                  <option value="Voice">Voice Transcript</option>
                  <option value="Image">Image OCR</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('accessScope')}
                </label>
                <select
                  value={docScope}
                  onChange={(e) => setDocScope(e.target.value as AccessScope)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm focus:border-blue-700 focus:outline-none"
                >
                  {(['Personal', 'Project', 'Department', 'Organization', 'System'] as const).map(
                    (sc) => (
                      <option key={sc} value={sc}>
                        {label('scope', sc)}
                      </option>
                    )
                  )}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('docFileNameLabel')}
              </label>
              <input
                dir="ltr"
                value={docFileName}
                onChange={(e) => setDocFileName(e.target.value)}
                placeholder="letter-1405-09.pdf"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('docContentLabel')}
              </label>
              <textarea
                required
                rows={5}
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
                placeholder={t('docContentPlaceholder')}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={ingestingDoc}
              className="w-full py-2 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md"
            >
              {ingestingDoc ? t('ingestingBtn') : t('ingestBtn')}
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                {t('authorizedDocsTitle')}
              </h2>
              <span className="text-xs text-slate-500">{t('authorizedDocsMeta')}</span>
            </div>
            {data.documents.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">{t('noDocsYet')}</div>
            ) : (
              <div className="divide-y divide-slate-200">
                {data.documents.map((doc) => (
                  <div key={doc.id} className="p-5 space-y-1.5 hover:bg-slate-50/70">
                    <div className="flex items-start justify-between gap-4">
                      <div className="font-medium text-sm text-slate-900">{doc.title}</div>
                      <span className="text-xs font-mono text-slate-600 shrink-0">
                        {label('scope', doc.accessScope)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                      <span>{doc.docType}</span>
                      <span aria-hidden="true">·</span>
                      <span>{doc.classification}</span>
                      <span aria-hidden="true">·</span>
                      <span>{doc.chunkCount} chunks</span>
                      <span aria-hidden="true">·</span>
                      <span className="bidi-ltr">
                        SHA-256:{' '}
                        {doc.latestVersion ? doc.latestVersion.sha256Hash.slice(0, 12) : 'n/a'}
                      </span>
                    </div>
                    {doc.latestVersion && (
                      <p className="text-xs text-slate-600 line-clamp-2 pt-1">
                        {doc.latestVersion.contentText}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ACTIONS (SUB-05) */}
      {tab === 'actions' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateAction}
            className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('actionTitleLabel')}
              </label>
              <input
                required
                value={actionTitle}
                onChange={(e) => setActionTitle(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('actionOwnerLabel')}
              </label>
              <input
                value={actionOwner}
                onChange={(e) => setActionOwner(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('actionDueLabel')}
              </label>
              <input
                type="date"
                dir="ltr"
                value={actionDue}
                onChange={(e) => setActionDue(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('actionSourceLabel')}
              </label>
              <input
                value={actionSource}
                onChange={(e) => setActionSource(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div className="md:col-span-1">
              <button
                type="submit"
                disabled={creatingAction}
                className="w-full inline-flex items-center justify-center gap-1 py-2 px-3 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                {t('addBtn')}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-4 text-start">{t('colAction')}</th>
                  <th className="py-3 px-4 text-start">{t('colOwner')}</th>
                  <th className="py-3 px-4 text-start">{t('colDue')}</th>
                  <th className="py-3 px-4 text-start">{t('colProvenance')}</th>
                  <th className="py-3 px-4 text-start">{t('colStatus')}</th>
                  <th className="py-3 px-4 text-end">{t('colGovernance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {data.actions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      {t('noActionsYet')}
                    </td>
                  </tr>
                ) : (
                  data.actions.map((act) => (
                    <tr key={act.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{act.title}</div>
                        {act.description && (
                          <div className="text-xs text-slate-500 mt-0.5">{act.description}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                        {act.ownerName || (
                          <span className="text-amber-700 font-medium">{t('unassigned')}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap bidi-ltr">
                        {act.dueDate || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        {act.sourceType}
                        {act.sourceReference ? ` · ${act.sourceReference}` : ''}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          aria-label={act.title}
                          value={act.status}
                          onChange={(e) =>
                            handleStatusChange(act.id, e.target.value as ActionStatus)
                          }
                          className={`rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium ${statusTextTone(act.status)}`}
                        >
                          {ACTION_STATUSES.map((st) => (
                            <option key={st} value={st} className="text-slate-900">
                              {label('status', st)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4 text-end whitespace-nowrap">
                        {act.isAiCandidate ? (
                          <button
                            type="button"
                            onClick={() => handleApproveAction(act.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50 hover:bg-blue-100 rounded"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {t('approveCandidateBtn')}
                          </button>
                        ) : (
                          <span className="text-xs text-emerald-700 font-medium">
                            {t('approvedLabel')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: MEETINGS & SPEECH INTELLIGENCE (SUB-04) */}
      {tab === 'meetings' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleCreateMeeting}
            className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 h-fit"
          >
            <h2 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
              {t('analyzeMeetingTitle')}
            </h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('meetingTitleLabel')}
              </label>
              <input
                required
                value={meetingTitle}
                onChange={(e) => setMeetingTitle(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('meetingDateLabel')}
                </label>
                <input
                  type="date"
                  dir="ltr"
                  value={meetingDate}
                  onChange={(e) => setMeetingDate(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('meetingAudioLabel')}
                </label>
                <input
                  dir="ltr"
                  value={meetingAudio}
                  onChange={(e) => setMeetingAudio(e.target.value)}
                  placeholder="sync-12.m4a"
                  className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('meetingAttendeesLabel')}
              </label>
              <input
                value={meetingAttendees}
                onChange={(e) => setMeetingAttendees(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('meetingTranscriptLabel')}
              </label>
              <textarea
                required
                rows={5}
                value={meetingTranscript}
                onChange={(e) => setMeetingTranscript(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs focus:border-blue-700 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={creatingMeeting}
              className="w-full py-2 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md"
            >
              {creatingMeeting ? t('analyzingMeetingBtn') : t('analyzeMeetingBtn')}
            </button>
          </form>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            <div className="px-6 py-4">
              <h2 className="text-base font-semibold text-slate-900">
                {t('recordedMeetingsTitle')}
              </h2>
            </div>
            {data.meetings.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">{t('noMeetingsYet')}</div>
            ) : (
              data.meetings.map((m) => (
                <div key={m.id} className="p-6 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-sm text-slate-900">{m.title}</h3>
                    <span className="text-xs font-mono text-slate-500 bidi-ltr">
                      {m.meetingDate || '—'}
                      {m.audioFileName ? ` · ${m.audioFileName}` : ''}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {m.attendees || t('notAssigned')}
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed">{m.summary}</p>
                  {m.decisions.length > 0 && (
                    <div className="pt-2">
                      <div className="text-xs font-medium text-slate-700 mb-1">
                        {t('decisionsLabel')}
                      </div>
                      <ul className="list-disc ps-5 space-y-1 text-xs text-slate-600">
                        {m.decisions.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 6: CONTRACTS (SUB-03) */}
      {tab === 'contracts' && (
        <div className="space-y-6">
          {project.projectType === 'Internal' && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 text-sm text-slate-600">
              {t('noContractsInternal')}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form
              onSubmit={handleCreateContract}
              className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 h-fit"
            >
              <h2 className="text-base font-semibold text-slate-900 pb-3 border-b border-slate-200">
                {t('registerContractTitle')}
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('contractNoLabel')}
                  </label>
                  <input
                    required
                    dir="ltr"
                    value={contractNumber}
                    onChange={(e) => setContractNumber(e.target.value)}
                    placeholder="CNT-1405-01"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('contractValueLabel')}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    value={contractValue}
                    onChange={(e) => setContractValue(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('contractorName')}
                </label>
                <input
                  required
                  value={contractorName}
                  onChange={(e) => setContractorName(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('contractTitleLabel')}
                </label>
                <input
                  required
                  value={contractTitle}
                  onChange={(e) => setContractTitle(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('contractExpiryLabel')}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={contractExpiry}
                    onChange={(e) => setContractExpiry(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('guaranteeExpiryLabel')}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={guaranteeExpiry}
                    onChange={(e) => setGuaranteeExpiry(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={creatingContract}
                className="w-full py-2 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md"
              >
                {creatingContract ? t('submitting') : t('registerContractBtn')}
              </button>
            </form>

            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
              <div className="px-6 py-4">
                <h2 className="text-base font-semibold text-slate-900">
                  {t('contractsListTitle')}
                </h2>
              </div>
              {data.contracts.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  {t('noContractsOutsourced')}
                </div>
              ) : (
                data.contracts.map((c) => (
                  <div key={c.id} className="p-6 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-mono text-slate-500">
                          <span className="bidi-ltr">{c.contractNumber}</span> · {c.contractorName}
                        </div>
                        <h3 className="text-base font-semibold text-slate-900 mt-0.5">{c.title}</h3>
                      </div>
                      <span className={`text-xs font-semibold ${statusTextTone(c.status)}`}>
                        {label('status', c.status)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100 text-xs">
                      <div>
                        <div className="text-slate-500">{t('contractValueLabel')}</div>
                        <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5 bidi-ltr">
                          {c.currency} {c.valueAmount.toLocaleString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">
                          {locale === 'fa' ? 'پرداخت‌شده' : 'Paid to Date'}
                        </div>
                        <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5 bidi-ltr">
                          {c.currency} {c.paidAmount.toLocaleString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">{t('contractExpiryLabel')}</div>
                        <div className="font-mono tabular-nums text-slate-900 mt-0.5 bidi-ltr">
                          {c.expiryDate || '—'} / {c.guaranteeExpiry || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">
                          {locale === 'fa' ? 'تحویل‌دادنی / الحاقیه' : 'Deliverables / Amend.'}
                        </div>
                        <div className="font-mono tabular-nums text-slate-900 mt-0.5 bidi-ltr">
                          {c.deliverablesCompleted}/{c.deliverablesTotal} · {c.amendmentsCount}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: RISKS (SUB-13) & SMART WORKLIST (EPIC-14) */}
      {tab === 'governance' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            <div className="px-6 py-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                {t('risksTitle')}
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {data.risks.length}
              </span>
            </div>
            {data.risks.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">{t('noRisksYet')}</div>
            ) : (
              data.risks.map((r) => (
                <div key={r.id} className="p-5 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="font-medium text-sm text-slate-900">{r.title}</div>
                    <span className={`text-xs font-semibold shrink-0 ${statusTextTone(r.severity)}`}>
                      {r.severity}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {r.category} · {r.sourceReference || 'System'} ·{' '}
                    <span className={`font-medium ${statusTextTone(r.reviewStatus)}`}>
                      {label('status', r.reviewStatus)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{r.description}</p>
                  {r.reviewStatus === 'Candidate' && (
                    <div className="flex items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => handleReviewRisk(r.id, 'Confirmed')}
                        className="px-3 py-1 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded"
                      >
                        {t('confirmRiskBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReviewRisk(r.id, 'Dismissed')}
                        className="px-3 py-1 text-xs font-medium text-slate-600 border border-slate-300 hover:bg-slate-50 rounded"
                      >
                        {t('dismissRiskBtn')}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            <div className="px-6 py-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-blue-700" />
                {t('worklistTitle')}
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {openWorklistCount}
              </span>
            </div>
            {data.worklist.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">{t('noWorklistYet')}</div>
            ) : (
              data.worklist.map((item) => (
                <div key={item.id} className="p-5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900">{item.reason}</span>
                    <span className={`font-medium ${statusTextTone(item.status)}`}>
                      {label('status', item.status)}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700">{item.summary}</p>
                  {item.status === 'Open' ? (
                    <div className="flex gap-2 pt-1">
                      <input
                        value={resolutionNotes[item.id] || ''}
                        onChange={(e) =>
                          setResolutionNotes((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder={t('resolveNotePlaceholder')}
                        className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleResolveWorklist(item.id)}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md whitespace-nowrap"
                      >
                        {t('resolveBtn')}
                      </button>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500">{item.resolutionNote}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 8: REPORTING & PRESENTATION GENERATOR (SUB-11 & SUB-12) */}
      {tab === 'reports' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="space-y-6">
            <form
              onSubmit={handleGenerateReport}
              className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
            >
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2 pb-3 border-b border-slate-200">
                <FileSpreadsheet className="w-4 h-4 text-slate-500" />
                {t('generateReportTitle')}
              </h2>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('reportTypeLabel')}
                </label>
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                >
                  <option value="Executive">Executive</option>
                  <option value="ProjectHealth">ProjectHealth</option>
                  <option value="Contract">Contract</option>
                  <option value="Risk">Risk</option>
                  <option value="Delay">Delay</option>
                  <option value="Meeting">Meeting</option>
                  <option value="Comparative">Comparative</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('outputFormatLabel')}
                </label>
                <select
                  value={outputFormat}
                  onChange={(e) => setOutputFormat(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                >
                  <option value="ExecutiveSummary">ExecutiveSummary</option>
                  <option value="PowerPointOutline">PowerPointOutline (7 Slides)</option>
                  <option value="Blueprint">Blueprint</option>
                  <option value="WordOutline">WordOutline</option>
                  <option value="Diagram">Diagram</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={generatingReport}
                className="w-full py-2 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md"
              >
                {generatingReport ? t('generatingReportBtn') : t('generateReportBtn')}
              </button>
            </form>

            <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
              <div className="px-5 py-3 text-xs font-semibold text-slate-700">
                {t('savedReportsTitle')} ({data.reports.length})
              </div>
              {data.reports.length === 0 ? (
                <div className="p-5 text-xs text-slate-500">{t('noReportsYet')}</div>
              ) : (
                data.reports.map((rep) => (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => setSelectedReport(rep)}
                    className={`w-full text-start px-5 py-3 hover:bg-slate-50 transition-colors ${
                      selectedReport?.id === rep.id ? 'bg-blue-50/60' : ''
                    }`}
                  >
                    <div className="text-xs font-medium text-slate-900 truncate">{rep.title}</div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5 bidi-ltr">
                      {rep.reportType} · {rep.outputFormat}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-6">
            {selectedReport ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs font-mono text-slate-500 bidi-ltr">
                      {selectedReport.reportType} · {selectedReport.outputFormat} ·{' '}
                      {new Date(selectedReport.createdAt).toLocaleString()}
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900 mt-0.5">
                      {selectedReport.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadMarkdown(selectedReport)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {t('downloadMdBtn')}
                  </button>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 leading-relaxed">
                  {selectedReport.contentMarkdown}
                </pre>
              </div>
            ) : (
              <div className="py-16 text-center text-sm text-slate-500">{t('noReportsYet')}</div>
            )}
          </div>
        </div>
      )}
      </fieldset>
    </div>
  );
}
