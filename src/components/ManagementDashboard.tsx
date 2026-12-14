import { useEffect, useState, type ReactNode } from 'react';
import { ApiRequestError, apiRequest } from '../lib/api.ts';
import { useLocale } from '../i18n/LocaleContext.tsx';
import type {
  ManagementAction,
  ManagementDashboardData,
} from '../types/managementReporting.ts';

interface ManagementDashboardProps {
  onOpenProject: (projectId: number) => void;
  onOpenReport: () => void;
}

function formatNumber(value: number, locale: 'fa' | 'en'): string {
  return new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(value);
}

function formatDate(value: string, locale: 'fa' | 'en'): string {
  return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
    dateStyle: 'medium',
  }).format(new Date(value));
}

function MetricCard({
  label,
  value,
  tone = 'text-slate-900',
  locale,
}: {
  label: string;
  value: number;
  tone?: string;
  locale: 'fa' | 'en';
}) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold font-mono tabular-nums ${tone}`}>
        {formatNumber(value, locale)}
      </div>
    </div>
  );
}

export function ManagementDashboard({
  onOpenProject,
  onOpenReport,
}: ManagementDashboardProps) {
  const { locale, label, t } = useLocale();
  const [dashboard, setDashboard] = useState<ManagementDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiRequest<ManagementDashboardData>('/api/v1/management-dashboard')
      .then((data) => {
        if (active) setDashboard(data);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        const message =
          cause instanceof ApiRequestError && cause.status === 401
            ? t('authConnectionFailure')
            : t('dashboardLoadFailed');
        setError(message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reloadKey, t]);

  const number = (value: number) => formatNumber(value, locale);
  const date = (value: string) => formatDate(value, locale);

  function renderActionRows(actions: ManagementAction[]) {
    if (actions.length === 0) {
      return <p className="px-4 py-6 text-sm text-slate-500">{t('noData')}</p>;
    }

    return (
      <div className="overflow-x-auto">
        <table className="w-full text-start text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3 text-start">{t('actionLabel')}</th>
              <th className="px-4 py-3 text-start">{t('projectLabel')}</th>
              <th className="px-4 py-3 text-start">{t('statusLabel')}</th>
              <th className="px-4 py-3 text-start">{t('owner')}</th>
              <th className="px-4 py-3 text-start">{t('dueDate')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {actions.map((action) => (
              <tr key={`${action.projectId}-${action.id}`}>
                <td className="px-4 py-3 font-medium text-slate-900">{action.title}</td>
                <td className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => onOpenProject(action.projectId)}
                    className="text-start text-blue-700 hover:underline"
                  >
                    {action.projectName}
                    <span className="ms-2 font-mono text-xs text-slate-500 bidi-ltr">
                      {action.projectCode}
                    </span>
                  </button>
                </td>
                <td className="px-4 py-3">
                  <span>{label('status', action.status)}</span>
                  <span className="ms-2 text-xs text-slate-500">
                    {label('priority', action.priority)}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {action.ownerName || t('notAvailable')}
                  {action.department && (
                    <span className="block text-xs text-slate-500">{action.department}</span>
                  )}
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {action.dueAt ? date(action.dueAt) : t('notAvailable')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <section className="space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t('dashboardTitle')}</h1>
          <p className="mt-1 text-sm text-slate-600">{t('dashboardSubtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button
            type="button"
            onClick={() => setReloadKey((current) => current + 1)}
            disabled={loading}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {t('refresh')}
          </button>
          <button
            type="button"
            onClick={onOpenReport}
            className="rounded-md bg-blue-700 px-3 py-2 text-sm font-medium text-white hover:bg-blue-800"
          >
            {t('generateProjectReport')}
          </button>
        </div>
      </header>

      {loading && (
        <div role="status" className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          {t('loadingDashboard')}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((current) => current + 1)}
            className="mt-2 font-medium underline"
          >
            {t('retry')}
          </button>
        </div>
      )}

      {!loading && dashboard && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <MetricCard label={t('projectCount')} value={dashboard.projectCount} locale={locale} />
            <MetricCard label={t('actionCount')} value={dashboard.actionCount} locale={locale} />
            <MetricCard
              label={t('criticalHighCount')}
              value={dashboard.criticalOrHighCount}
              tone="text-rose-700"
              locale={locale}
            />
            <MetricCard
              label={t('overdueCount')}
              value={dashboard.overdueCount}
              tone="text-red-700"
              locale={locale}
            />
            <MetricCard
              label={t('upcomingCount')}
              value={dashboard.upcomingCount}
              tone="text-blue-700"
              locale={locale}
            />
            <MetricCard
              label={t('pendingProposals')}
              value={dashboard.pendingAiProposalCount}
              tone="text-amber-700"
              locale={locale}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>{t('asOf')}: {date(dashboard.asOf)}</span>
            <span>{t('dashboardCoverage')}</span>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <StatusDistribution
              title={t('projectStatusDistribution')}
              values={dashboard.projectStatuses}
              total={dashboard.projectCount}
              locale={locale}
              label={label}
              number={number}
              emptyText={t('noData')}
            />
            <StatusDistribution
              title={t('actionStatusDistribution')}
              values={dashboard.actionStatuses}
              total={dashboard.actionCount}
              locale={locale}
              label={label}
              number={number}
              emptyText={t('noData')}
            />
          </div>

          <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 p-4">
              <h2 className="font-semibold text-slate-900">{t('authorizedProjects')}</h2>
            </div>
            {dashboard.projects.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">{t('noAuthorizedProjects')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500">
                    <tr>
                      <th className="px-4 py-3 text-start">{t('projectLabel')}</th>
                      <th className="px-4 py-3 text-start">{t('projectType')}</th>
                      <th className="px-4 py-3 text-start">{t('statusLabel')}</th>
                      <th className="px-4 py-3 text-start">{t('department')}</th>
                      <th className="px-4 py-3 text-start">{t('colProgress')}</th>
                      <th className="px-4 py-3 text-start">{t('updatedAt')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dashboard.projects.map((project) => (
                      <tr key={project.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onOpenProject(project.id)}
                            className="text-start font-medium text-blue-700 hover:underline"
                          >
                            {project.name}
                            <span className="ms-2 font-mono text-xs text-slate-500 bidi-ltr">
                              {project.code}
                            </span>
                          </button>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {label('projectType', project.projectType)}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {label('status', project.status)}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {project.department || t('notAvailable')}
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-mono tabular-nums">{number(project.progressPct)}%</span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">{date(project.updatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            <ActionPanel title={t('criticalHighActions')} actions={dashboard.criticalAndHighActions} render={renderActionRows} />
            <ActionPanel title={t('overdueActions')} actions={dashboard.overdueActions} render={renderActionRows} />
            <ActionPanel title={t('upcomingActions')} actions={dashboard.upcomingActions} render={renderActionRows} />
            <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 p-4">
                <h2 className="font-semibold text-slate-900">{t('recentActivities')}</h2>
              </div>
              {dashboard.recentActivities.length === 0 ? (
                <p className="px-4 py-6 text-sm text-slate-500">{t('noData')}</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {dashboard.recentActivities.map((activity) => (
                    <li key={activity.id} className="flex items-start justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenProject(activity.projectId)}
                          className="text-start font-medium text-blue-700 hover:underline"
                        >
                          {activity.actionTitle}
                        </button>
                        <p className="mt-1 text-xs text-slate-500">
                          {activity.projectName} · {label('actionEvent', activity.eventType)} · {activity.actorDisplayName}
                        </p>
                      </div>
                      <time className="shrink-0 text-xs text-slate-500">
                        {date(activity.occurredAt)}
                      </time>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  );
}

function StatusDistribution({
  title,
  values,
  total,
  locale,
  label,
  number,
  emptyText,
}: {
  title: string;
  values: ManagementDashboardData['projectStatuses'];
  total: number;
  locale: 'fa' | 'en';
  label: (group: 'status', code: string) => string;
  number: (value: number) => string;
  emptyText: string;
}) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="mb-4 font-semibold text-slate-900">{title}</h2>
      {values.length === 0 ? (
        <p className="text-sm text-slate-500">{emptyText}</p>
      ) : (
        <ul className="space-y-3">
          {values.map((item) => {
            const percentage = total > 0 ? Math.min((item.count / total) * 100, 100) : 0;
            return (
              <li key={item.status}>
                <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                  <span className="text-slate-700">{label('status', item.status)}</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {number(item.count)} <span className="text-xs">({new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US', { maximumFractionDigits: 0 }).format(percentage)}%)</span>
                  </span>
                </div>
                <div
                  className="h-2 overflow-hidden rounded-full bg-slate-100"
                  role="progressbar"
                  aria-label={label('status', item.status)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(percentage)}
                >
                  <div
                    className="h-full rounded-full bg-blue-600"
                    style={{ width: `${percentage}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ActionPanel({
  title,
  actions,
  render,
}: {
  title: string;
  actions: ManagementAction[];
  render: (actions: ManagementAction[]) => ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-200 p-4">
        <h2 className="font-semibold text-slate-900">{title}</h2>
      </div>
      {render(actions)}
    </section>
  );
}
