import { useEffect, useMemo, useState } from 'react';
import { ApiRequestError, apiRequest } from '../lib/api.ts';
import { useLocale, type TranslationKey } from '../i18n/LocaleContext.tsx';
import type {
  InstantReportCoverage,
  InstantProjectReportData,
  ManagementDashboardData,
  ManagementProject,
} from '../types/managementReporting.ts';

const COVERAGE_SECTIONS: ReadonlyArray<{
  section: string;
  translationKey: TranslationKey;
}> = [
  { section: 'Meetings', translationKey: 'coverageMeetings' },
  { section: 'MeetingDecisions', translationKey: 'coverageDecisions' },
  { section: 'ActionHistory', translationKey: 'coverageHistory' },
  { section: 'Risks', translationKey: 'coverageRisks' },
  { section: 'Dependencies', translationKey: 'coverageDependencies' },
  { section: 'Documents', translationKey: 'coverageDocuments' },
  { section: 'ActionSourceReferences', translationKey: 'coverageActionSources' },
];

function formatNumber(value: number, locale: 'fa' | 'en'): string {
  return new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(value);
}

function formatDate(value: string, locale: 'fa' | 'en'): string {
  return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
    dateStyle: 'medium',
  }).format(new Date(value));
}

function formatDateTime(value: string, locale: 'fa' | 'en'): string {
  return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function InstantProjectReport() {
  const { locale, label, t } = useLocale();
  const [projects, setProjects] = useState<ManagementProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [report, setReport] = useState<InstantProjectReportData | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingReport, setLoadingReport] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoadingProjects(true);
    setError(null);
    apiRequest<ManagementDashboardData>('/api/v1/management-dashboard')
      .then((data) => {
        if (!active) return;
        setProjects(data.projects);
        setSelectedProjectId((current) =>
          current !== null && data.projects.some((project) => project.id === current)
            ? current
            : data.projects[0]?.id ?? null
        );
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(
          cause instanceof ApiRequestError && cause.status === 401
            ? t('authConnectionFailure')
            : t('reportProjectsLoadFailed')
        );
      })
      .finally(() => {
        if (active) setLoadingProjects(false);
      });

    return () => {
      active = false;
    };
  }, [reloadKey, t]);

  useEffect(() => {
    if (selectedProjectId === null) {
      setReport(null);
      setLoadingReport(false);
      return;
    }

    let active = true;
    setLoadingReport(true);
    setReport(null);
    setError(null);
    apiRequest<InstantProjectReportData>(
      `/api/v1/projects/${selectedProjectId}/instant-report`
    )
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(
          cause instanceof ApiRequestError && cause.status === 401
            ? t('authConnectionFailure')
            : t('reportLoadFailed')
        );
      })
      .finally(() => {
        if (active) setLoadingReport(false);
      });

    return () => {
      active = false;
    };
  }, [selectedProjectId, reloadKey, t]);

  const coverage = useMemo(
    () =>
      new Map<string, InstantReportCoverage>(
        report?.coverage.map((item) => [item.section, item] as const) ?? []
      ),
    [report]
  );
  const number = (value: number) => formatNumber(value, locale);
  const date = (value: string) => formatDate(value, locale);

  return (
    <section className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between print:hidden">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('reportTitle')}</h1>
          <p className="mt-1 text-sm text-slate-600">{t('reportSubtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setReloadKey((current) => current + 1)}
            disabled={loadingProjects || loadingReport}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {t('refresh')}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!report}
            className="rounded-md bg-blue-700 px-3 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {t('printReport')}
          </button>
        </div>
      </header>

      <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
        <label htmlFor="report-project" className="text-sm font-medium text-slate-700">
          {t('selectProject')}
        </label>
        <select
          id="report-project"
          value={selectedProjectId ?? ''}
          disabled={loadingProjects || projects.length === 0}
          onChange={(event) => {
            const value = Number(event.target.value);
            setSelectedProjectId(Number.isInteger(value) && value > 0 ? value : null);
          }}
          className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
        >
          <option value="">{loadingProjects ? t('loadingProjects') : t('selectProject')}</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name} ({project.code})
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}
      {loadingProjects && (
        <div role="status" className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {t('loadingProjects')}
        </div>
      )}
      {!loadingProjects && projects.length === 0 && !error && (
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {t('noAuthorizedProjects')}
        </div>
      )}
      {loadingReport && (
        <div role="status" className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {t('loadingReport')}
        </div>
      )}

      {!loadingReport && report && (
        <article className="space-y-5 rounded-lg border border-slate-200 bg-white p-5 print:border-0 print:p-0">
          <header className="space-y-2 border-b border-slate-200 pb-4">
            <p className="text-xs font-medium text-blue-700">{t('reportTitle')}</p>
            <h2 className="text-2xl font-bold text-slate-900">{report.project.name}</h2>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
              <span className="font-mono bidi-ltr">{report.project.code}</span>
              <span>{label('status', report.project.status)}</span>
              <span>{t('colProgress')}: {number(report.project.progressPct)}%</span>
              <span>{t('generatedAt')}: {formatDateTime(report.generatedAt, locale)}</span>
            </div>
          </header>

          <section className="space-y-2">
            <h3 className="font-semibold text-slate-900">{t('executiveSummary')}</h3>
            <p className="text-sm leading-7 text-slate-700">
              {report.project.name} — {label('status', report.project.status)} · {t('colProgress')}:{' '}
              {number(report.project.progressPct)}% · {t('actionCount')}:{' '}
              {number(report.actionCount)} · {t('completedActions')}:{' '}
              {number(report.completedActionCount)} · {t('openActions')}:{' '}
              {number(report.openActionCount)} · {t('overdueCount')}:{' '}
              {number(report.overdueActionCount)}
            </p>
          </section>

          <section className="space-y-3">
            <h3 className="font-semibold text-slate-900">{t('actionStatusDistribution')}</h3>
            {report.actionStatuses.length === 0 ? (
              <p className="text-sm text-slate-500">{t('noData')}</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {report.actionStatuses.map((item) => (
                  <div key={item.status} className="rounded-md border border-slate-200 p-3">
                    <div className="text-xs text-slate-500">{label('status', item.status)}</div>
                    <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
                      {number(item.count)}
                    </div>
                  </div>
                ))}
                <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
                  <div className="text-xs text-amber-800">{t('criticalHighCount')}</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-900">
                    {number(report.criticalOrHighActionCount)}
                  </div>
                </div>
                <div className="rounded-md border border-red-200 bg-red-50 p-3">
                  <div className="text-xs text-red-800">{t('overdueCount')}</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-red-900">
                    {number(report.overdueActionCount)}
                  </div>
                </div>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="font-semibold text-slate-900">{t('actionDetails')}</h3>
            {report.actions.length === 0 ? (
              <p className="rounded-md bg-slate-50 p-4 text-sm text-slate-500">{t('noData')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>
                      <th className="px-3 py-2 text-start">{t('actionLabel')}</th>
                      <th className="px-3 py-2 text-start">{t('statusLabel')}</th>
                      <th className="px-3 py-2 text-start">{t('owner')}</th>
                      <th className="px-3 py-2 text-start">{t('dueDate')}</th>
                      <th className="px-3 py-2 text-start">{t('completedAt')}</th>
                      <th className="px-3 py-2 text-start">{t('sourceReference')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.actions.map((action) => (
                      <tr key={action.id} className={action.isOverdue ? 'bg-red-50/50' : ''}>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-900">{action.title}</div>
                          {action.description && (
                            <p className="mt-1 max-w-md whitespace-pre-wrap text-xs text-slate-500">
                              {action.description}
                            </p>
                          )}
                          <div className="mt-1 text-xs text-slate-500">
                            {label('priority', action.priority)}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {label('status', action.status)}
                          {action.isOverdue && (
                            <span className="ms-2 text-xs font-medium text-red-700">{t('overdueCount')}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {action.ownerName || t('notAvailable')}
                          {action.department && (
                            <span className="block text-xs text-slate-500">{action.department}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {action.dueAt ? date(action.dueAt) : t('notAvailable')}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {action.completedAt ? date(action.completedAt) : t('notAvailable')}
                        </td>
                        <td className="px-3 py-2">
                          {action.sourceReference ? (
                            <span className="break-all text-xs text-slate-600">
                              {label('actionSource', action.sourceType)} · {action.sourceReference}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-500">{t('noData')}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="font-semibold text-slate-900">{t('actionHistory')}</h3>
            {report.history.length === 0 ? (
              <p className="rounded-md bg-slate-50 p-4 text-sm text-slate-500">{t('noData')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>
                      <th className="px-3 py-2 text-start">{t('actionLabel')}</th>
                      <th className="px-3 py-2 text-start">{t('activity')}</th>
                      <th className="px-3 py-2 text-start">{t('owner')}</th>
                      <th className="px-3 py-2 text-start">{t('updatedAt')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.history.map((item) => (
                      <tr key={item.id}>
                        <td className="px-3 py-2 text-slate-800">{item.actionTitle}</td>
                        <td className="px-3 py-2 text-slate-700">
                          {label('actionEvent', item.eventType)}
                          {item.note && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-500">{item.note}</p>}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{item.actorDisplayName}</td>
                        <td className="px-3 py-2 text-slate-600">{formatDateTime(item.occurredAt, locale)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h3 className="font-semibold text-slate-900">{t('dataCoverage')}</h3>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {COVERAGE_SECTIONS.map(({ section, translationKey }) => {
                const item = coverage.get(section);
                return (
                  <div key={section} className="rounded-md border border-slate-200 p-3">
                    <div className="text-sm font-medium text-slate-800">{t(translationKey)}</div>
                    <p className="mt-1 text-xs text-slate-500">
                      {item?.available &&
                      item.recordCount !== null &&
                      item.recordCount > 0
                        ? `${number(item.recordCount)} ${t('recordCount')}`
                        : t('noData')}
                    </p>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-slate-500">{t('reportCoverageNote')}</p>
          </section>
        </article>
      )}
    </section>
  );
}
