import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Briefcase,
  ClipboardList,
  FolderCog,
  FolderKanban,
  Globe,
  Layers,
  LogOut,
  Plus,
  Search,
  Shield,
} from 'lucide-react';
import { ApiRequestError, apiRequest } from './lib/api.ts';
import { useLocale, type TranslationKey } from './i18n/LocaleContext.tsx';
import type {
  PortfolioKpis,
  Project360Data,
  ProjectSummary,
  AuthenticatedSession,
  AuthenticatedUser,
  UserCapabilities,
} from './types/api.ts';
import { NewProjectModal } from './components/NewProjectModal.tsx';
import { ProjectWorkspace } from './components/ProjectWorkspace.tsx';
import { AdminFoldersView } from './components/AdminFoldersView.tsx';
import { ActionWorklist } from './components/ActionWorklist.tsx';
import { ManagementDashboard } from './components/ManagementDashboard.tsx';
import { InstantProjectReport } from './components/InstantProjectReport.tsx';

type NavView =
  | 'portfolio'
  | 'management-dashboard'
  | 'instant-report'
  | 'action-worklist'
  | 'admin-folders'
  | 'project'
  | 'architecture';

export default function App() {
  const { locale, toggleLocale, t, label } = useLocale();

  const [sessionUser, setSessionUser] = useState<AuthenticatedUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<TranslationKey | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const [profile, setProfile] = useState<AuthenticatedUser | null>(null);
  const [capabilities, setCapabilities] = useState<UserCapabilities>({ canReviewProjects: false });
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [kpis, setKpis] = useState<PortfolioKpis>({
    totalProjects: 0,
    overdueOrDelayedActions: 0,
    openRisks: 0,
    openWorklistItems: 0,
    nearExpiryContracts: 0,
  });

  const [view, setView] = useState<NavView>('action-worklist');
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [project360, setProject360] = useState<Project360Data | null>(null);

  const [typeFilter, setTypeFilter] = useState<'All' | 'Internal' | 'Outsourced'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingPortfolio, setLoadingPortfolio] = useState(false);
  const [loadingProject, setLoadingProject] = useState(false);
  const [showNewModal, setShowNewModal] = useState(false);
  const [signInBusy, setSignInBusy] = useState(false);
  const signInInProgress = useRef(false);
  const [globalNotice, setGlobalNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    let active = true;
    apiRequest<AuthenticatedSession>('/api/auth/me')
      .then((session) => {
        if (active) {
          setSessionUser(session.user);
          setProfile(session.user);
          setCapabilities(session.capabilities);
          setView('action-worklist');
        }
      })
      .catch((err) => {
        if (active && (!(err instanceof ApiRequestError) || err.status !== 401)) {
          setAuthError('authConnectionFailure');
        }
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadPortfolio = useCallback(async () => {
    setLoadingPortfolio(true);
    try {
      const [meRes, projRes] = await Promise.all([
        apiRequest<AuthenticatedSession>('/api/auth/me'),
        apiRequest<{ items: ProjectSummary[]; kpis: PortfolioKpis }>('/api/v1/projects'),
      ]);
      setProfile(meRes.user);
      setCapabilities(meRes.capabilities);
      setProjects(projRes.items);
      setKpis(projRes.kpis);
      setPendingCount(0);
    } catch {
      setGlobalNotice({ kind: 'error', text: t('workspaceUnavailable') });
    } finally {
      setLoadingPortfolio(false);
    }
  }, [t]);

  const loadProject360 = useCallback(async (projectId: number) => {
    setLoadingProject(true);
    setGlobalNotice(null);
    try {
      const data = await apiRequest<Project360Data>(`/api/v1/projects/${projectId}`);
      setProject360(data);
      setSelectedProjectId(projectId);
      setView('project');
    } catch (err: any) {
      setGlobalNotice({ kind: 'error', text: err.message || 'Unable to load project 360 view.' });
    } finally {
      setLoadingProject(false);
    }
  }, []);

  useEffect(() => {
    if (!sessionUser) {
      setProfile(null);
      setProjects([]);
      setProject360(null);
      setSelectedProjectId(null);
      setPendingCount(0);
    }
  }, [sessionUser]);

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signInInProgress.current) return;
    signInInProgress.current = true;
    setSignInBusy(true);
    setAuthError(null);
    try {
      const session = await apiRequest<AuthenticatedSession>('/api/auth/local/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setSessionUser(session.user);
      setProfile(session.user);
      setCapabilities(session.capabilities);
      setPassword('');
      setView('action-worklist');
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) {
        setAuthError('authInvalidCredentials');
      } else if (err instanceof ApiRequestError && err.status === 429) {
        setAuthError('authRateLimited');
      } else {
        setAuthError('authSignInFailed');
      }
    } finally {
      signInInProgress.current = false;
      setSignInBusy(false);
    }
  }

  async function handleSignOut() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
      setSessionUser(null);
      setProfile(null);
      setProjects([]);
      setProject360(null);
      setSelectedProjectId(null);
      setView('action-worklist');
    } catch (err: any) {
      if (err instanceof ApiRequestError && err.status === 401) {
        setSessionUser(null);
        setProfile(null);
      } else {
        setGlobalNotice({ kind: 'error', text: t('authLogoutFailed') });
      }
    }
  }

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      if (typeFilter !== 'All' && p.projectType !== typeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          p.department.toLowerCase().includes(q) ||
          p.contractorName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [projects, typeFilter, searchQuery]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        {t('initializing')}
      </div>
    );
  }

  if (!sessionUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-8 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs font-medium text-blue-700">{t('brandTagline')}</div>
            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md"
            >
              <Globe className="w-3.5 h-3.5" />
              {locale === 'fa' ? 'English' : 'فارسی'}
            </button>
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {t('signInTitle')}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">{t('signInSubtitle')}</p>
          </div>

          {authError && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {t(authError)}
            </div>
          )}

          <form onSubmit={handleSignIn} className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">{t('usernameLabel')}</span>
              <input
                autoComplete="username"
                required
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700">{t('passwordLabel')}</span>
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </label>
            <button
              type="submit"
              disabled={signInBusy}
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors"
            >
              {signInBusy ? t('submitting') : t('signInButton')}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-200 text-xs text-slate-500 leading-relaxed">
            {t('signInSecurityNote')}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 print:block">
      {/* Navigation Sidebar */}
      <aside className="w-64 shrink-0 bg-white border-e border-slate-200 flex flex-col justify-between print:hidden">
        <div className="p-5 space-y-6">
          <div className="text-base font-bold tracking-tight text-slate-900 truncate">
            {t('brandShort')}
          </div>

          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => setView('management-dashboard')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'management-dashboard'
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <FolderKanban className="w-4 h-4 shrink-0" />
              <span className="truncate">{t('navManagementDashboard')}</span>
            </button>
            <button
              type="button"
              onClick={() => setView('instant-report')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'instant-report'
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Briefcase className="w-4 h-4 shrink-0" />
              <span className="truncate">{t('navInstantReport')}</span>
            </button>
            <button
              type="button"
              onClick={() => setView('portfolio')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'portfolio'
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <FolderKanban className="w-4 h-4 shrink-0" />
              <span className="truncate">{t('navPortfolio')}</span>
            </button>
            <button
              type="button"
              onClick={() => setView('action-worklist')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'action-worklist'
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <ClipboardList className="w-4 h-4 shrink-0" />
              <span className="truncate">{t('navActionWorklist')}</span>
            </button>
            <button
              type="button"
              onClick={() => setView('admin-folders')}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'admin-folders'
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <FolderCog className="w-4 h-4 shrink-0" />
                <span className="truncate">{t('navAdminFolders')}</span>
              </span>
              {pendingCount > 0 && (
                <span className="font-mono tabular-nums text-xs font-semibold text-amber-700 shrink-0">
                  {pendingCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setView('architecture')}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                view === 'architecture'
                  ? 'bg-slate-100 text-slate-900'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span className="truncate">{t('navArchitecture')}</span>
            </button>
          </nav>

          {projects.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-2">
              <div className="px-3 text-xs font-medium text-slate-500">{t('sidebarBrains')}</div>
              <div className="space-y-0.5 max-h-72 overflow-y-auto">
                {projects.map((p) => {
                  const active = view === 'project' && selectedProjectId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => loadProject360(p.id)}
                      className={`w-full text-start px-3 py-2 rounded-md text-xs transition-colors flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-blue-50 text-blue-800 font-semibold'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate">{p.name}</span>
                      <span className="font-mono text-[10px] text-slate-400 shrink-0">
                        {p.projectType === 'Internal' ? 'A' : 'B'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Read-Only Account & RBAC Policy Context (SEC-002) */}
        <div className="p-4 border-t border-slate-200 space-y-3">
          {profile && (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <Shield className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>{t('rolePolicyTitle')}</span>
              </div>
              <div className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 space-y-1">
                <div className="text-xs font-semibold text-slate-900">
                  {label('role', profile.role)}
                </div>
                <div className="text-[11px] text-slate-500">
                  {profile.department} · {profile.organization}
                </div>
                {capabilities.canReviewProjects && (
                  <div className="text-[11px] font-medium text-blue-700">{t('expertBadge')}</div>
                )}
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">{t('rolePolicyNote')}</p>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-900 truncate">
                {profile?.displayName || sessionUser.displayName || 'User'}
              </div>
              <div className="text-[11px] text-slate-500 truncate bidi-ltr">
                {profile?.email || sessionUser.email || sessionUser.username}
              </div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              title={t('signOut')}
              aria-label={t('signOut')}
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100 shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-6 shrink-0 print:hidden">
          <div className="flex items-center gap-2 text-sm text-slate-600 min-w-0 truncate">
            <button
              type="button"
              onClick={() => setView('portfolio')}
              className="hover:text-slate-900 whitespace-nowrap"
            >
              {t('breadcrumbPortfolio')}
            </button>
            {view === 'admin-folders' && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-slate-900 truncate">
                  {t('breadcrumbAdmin')}
                </span>
              </>
            )}
            {view === 'management-dashboard' && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-slate-900 truncate">
                  {t('navManagementDashboard')}
                </span>
              </>
            )}
            {view === 'instant-report' && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-slate-900 truncate">
                  {t('navInstantReport')}
                </span>
              </>
            )}
            {view === 'action-worklist' && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-slate-900 truncate">
                  {t('breadcrumbActionWorklist')}
                </span>
              </>
            )}
            {view === 'project' && project360 && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-slate-900 truncate">
                  {project360.project.name}
                </span>
              </>
            )}
            {view === 'architecture' && (
              <>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-slate-900 whitespace-nowrap">
                  {t('breadcrumbArch')}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleLocale}
              aria-label={t('langSwitchLabel')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              {locale === 'fa' ? 'EN' : 'فارسی'}
            </button>
            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('newProjectBtn')}
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6 print:max-w-none print:p-0">
          {globalNotice && (
            <div
              className={`rounded-md border px-4 py-3 text-sm flex items-center justify-between gap-4 ${
                globalNotice.kind === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-blue-200 bg-blue-50 text-blue-900'
              }`}
            >
              <span>{globalNotice.text}</span>
              <button
                type="button"
                onClick={() => setGlobalNotice(null)}
                className="text-xs font-medium underline shrink-0"
              >
                {t('dismiss')}
              </button>
            </div>
          )}

          {/* VIEW 1: EXECUTIVE PORTFOLIO */}
          {view === 'portfolio' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">{t('kpiProjects')}</div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {kpis.totalProjects}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">{t('kpiDelayed')}</div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-red-700">
                    {kpis.overdueOrDelayedActions}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">{t('kpiRisks')}</div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700">
                    {kpis.openRisks}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">{t('kpiWorklist')}</div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {kpis.openWorklistItems}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-4">
                  <div className="text-xs text-slate-500">{t('kpiContracts')}</div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700">
                    {kpis.nearExpiryContracts}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit">
                    {(['All', 'Internal', 'Outsourced'] as const).map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => setTypeFilter(tf)}
                        className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                          typeFilter === tf
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tf === 'All'
                          ? t('filterAll')
                          : tf === 'Internal'
                            ? t('filterInternal')
                            : t('filterOutsourced')}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t('searchPlaceholder')}
                      className="w-full rounded-md border border-slate-300 ps-9 pe-3 py-1.5 text-sm focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                </div>

                {loadingPortfolio ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    {t('loadingPortfolio')}
                  </div>
                ) : filteredProjects.length === 0 ? (
                  <div className="p-12 text-center space-y-4">
                    <Briefcase className="w-8 h-8 text-slate-400 mx-auto" />
                    <div className="space-y-1">
                      <h2 className="text-base font-semibold text-slate-900">
                        {t('emptyProjectsTitle')}
                      </h2>
                      <p className="text-sm text-slate-500 max-w-md mx-auto">
                        {t('emptyProjectsDesc')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => setShowNewModal(true)}
                        className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                      >
                        {t('createBlankBtn')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                          <th className="py-3 px-4 text-start">{t('colProject')}</th>
                          <th className="py-3 px-4 text-start">{t('colTypeScope')}</th>
                          <th className="py-3 px-4 text-start">{t('colApprovalSource')}</th>
                          <th className="py-3 px-4 text-start">{t('colStatus')}</th>
                          <th className="py-3 px-4 text-end">{t('colProgress')}</th>
                          <th className="py-3 px-4 text-end">{t('colDocs')}</th>
                          <th className="py-3 px-4 text-end">{t('colDelayed')}</th>
                          <th className="py-3 px-4 text-end">{t('colRisksWorklist')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-sm">
                        {filteredProjects.map((p) => (
                          <tr
                            key={p.id}
                            onClick={() => loadProject360(p.id)}
                            className="cursor-pointer hover:bg-slate-50 transition-colors"
                          >
                            <td className="py-3.5 px-4">
                              <div className="font-semibold text-slate-900">{p.name}</div>
                              <div className="text-xs text-slate-500 font-mono">
                                <span className="bidi-ltr">{p.code}</span> · {p.department}
                                {p.contractorName ? ` · ${p.contractorName}` : ''}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                              {label('projectType', p.projectType)} · {label('scope', p.accessScope)}
                            </td>
                            <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                              <div
                                className={`font-semibold ${
                                  p.approvalStatus === 'Approved'
                                    ? 'text-emerald-700'
                                    : p.approvalStatus === 'Rejected'
                                      ? 'text-red-700'
                                      : 'text-amber-700'
                                }`}
                              >
                                {label('approval', p.approvalStatus || 'Approved')}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {label('sourceChannel', p.sourceChannel || 'Web')}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-xs font-semibold whitespace-nowrap">
                              <span
                                className={
                                  p.status === 'AtRisk'
                                    ? 'text-red-700'
                                    : p.status === 'Active'
                                      ? 'text-emerald-700'
                                      : 'text-slate-600'
                                }
                              >
                                {label('status', p.status)}
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-end font-mono tabular-nums text-xs text-slate-700">
                              {p.progressPct}%
                            </td>
                            <td className="py-3.5 px-4 text-end font-mono tabular-nums text-xs text-slate-700">
                              {p.counts?.documents ?? 0}
                            </td>
                            <td className="py-3.5 px-4 text-end font-mono tabular-nums text-xs text-red-700">
                              {p.counts?.delayedActions ?? 0}
                            </td>
                            <td className="py-3.5 px-4 text-end font-mono tabular-nums text-xs text-slate-700">
                              {p.counts?.risks ?? 0} / {p.counts?.openWorklist ?? 0}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {view === 'management-dashboard' && (
            <ManagementDashboard
              onOpenProject={loadProject360}
              onOpenReport={() => setView('instant-report')}
            />
          )}

          {view === 'instant-report' && <InstantProjectReport />}

          {/* VIEW 2: ADMIN LOCAL FOLDERS, MAPPING & EXPERT APPROVAL */}
          {view === 'admin-folders' && (
            <AdminFoldersView projects={projects} onProjectsChanged={loadPortfolio} />
          )}

          {view === 'action-worklist' && <ActionWorklist />}

          {/* VIEW 3: PROJECT 360 WORKSPACE */}
          {view === 'project' && (
            <>
              {loadingProject && !project360 ? (
                <div className="bg-white border border-slate-200 rounded-lg p-12 text-center text-sm text-slate-500">
                  {t('loadingProject')}
                </div>
              ) : project360 ? (
                <ProjectWorkspace
                  data={project360}
                  onRefresh={async () => {
                    await Promise.all([loadProject360(project360.project.id), loadPortfolio()]);
                  }}
                />
              ) : null}
            </>
          )}

          {/* VIEW 4: APPROVED TARGET ARCHITECTURE (ADR-011 & ADR-012) VS PREVIEW */}
          {view === 'architecture' && (
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
              <div className="pb-4 border-b border-slate-200">
                <h1 className="text-xl font-bold text-slate-900">{t('archTitle')}</h1>
                <p className="text-sm text-slate-600 mt-1">{t('archSubtitle')}</p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-start border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 px-4 text-start">{t('archColLayer')}</th>
                      <th className="py-2.5 px-4 text-start">{t('archColApproved')}</th>
                      <th className="py-2.5 px-4 text-start">{t('archColPreview')}</th>
                      <th className="py-2.5 px-4 text-start">{t('archColRole')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    <tr>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {locale === 'fa' ? 'رابط کاربری دوزبانه (ADR-003)' : 'Bilingual Web UI (ADR-003)'}
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-slate-700">
                        React 19 · TypeScript · fa (RTL) / en (LTR)
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-emerald-700">
                        React 19 · Vite · Vazirmatn RTL/LTR
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {locale === 'fa'
                          ? 'سبد پروژه‌ها، نمای ۳۶۰، مدیریت پوشه‌های محلی، صف تأیید کارشناس، کارتابل هوشمند و RAG'
                          : 'Portfolio, Project 360, Local Folder Mapping, Expert Approval Queue, Smart Worklist & RAG'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {locale === 'fa' ? 'بک‌اند و مرز مجوز (ADR-002 / ADR-009)' : 'Authoritative API (ADR-002 / ADR-009)'}
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-slate-700">
                        .NET Core (src/dotnet-api/)
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-amber-700">
                        Express Prototype Gateway (server.ts)
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {locale === 'fa'
                          ? 'اعمال Authorization-First، عدم ارتقای خودخدمت نقش (SEC-002)، و لاگ ممیزی Fail-Closed (SEC-005)'
                          : 'Authorization-First enforcement, blocked self role-elevation (SEC-002), fail-closed audit (SEC-005)'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {locale === 'fa' ? 'پایگاه داده رابطه‌ای (ADR-011)' : 'Relational System of Record (ADR-011)'}
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-slate-700">
                        SQL Server
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-amber-700">
                        Cloud SQL PostgreSQL (Synthetic Preview)
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {locale === 'fa'
                          ? 'ذخیره‌سازی مرجع پروژه‌ها، قراردادها، اقدامات، نگاشت پوشه‌ها و سیاست‌های دسترسی'
                          : 'Authoritative projects, contracts, actions, folder mappings, and ACL policies'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {locale === 'fa' ? 'پایگاه داده برداری مجزا (ADR-011)' : 'Separate Vector Store (ADR-011)'}
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-slate-700">
                        SQLite + sqlite-vec (1024d profile)
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-amber-700">
                        Preview pgvector column (768d)
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {locale === 'fa'
                          ? 'ذخیره فیزیکی مجزا از SQL Server؛ بازیابی فقط روی شناسه‌های مجاز پس از بررسی مجوز'
                          : 'Physically separated from SQL Server; retrieves only pre-authorized document IDs'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {locale === 'fa' ? 'مدل‌های هوش مصنوعی (ADR-012)' : 'Local-First AI Runtime (ADR-012)'}
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-slate-700">
                        Ollama · qwen3.5:4b · qwen3-embedding:0.6b (1024d)
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-amber-700">
                        Optional preview cloud adapter (replaceable)
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {locale === 'fa'
                          ? 'اجرای آفلاین-محور روی ایستگاه کاری محلی بدون وابستگی اجباری به سرویس ابری'
                          : 'Offline-first local execution behind replaceable provider interfaces'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {locale === 'fa' ? 'سرویس Python و OCR هیبریدی (ADR-004)' : 'Python AI & Hybrid OCR (ADR-004)'}
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-slate-700">
                        src/ai/ocr/pdf_ocr_hybrid.py v5.4.0 · FastAPI
                      </td>
                      <td className="py-3 px-4 font-mono bidi-ltr text-emerald-700">
                        Python 3.11 (SHA-256, OCR v5.4.0, Graph, Risk)
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {locale === 'fa'
                          ? 'استخراج Native+Tesseract فارسی/عربی/انگلیسی، حذف خطوط جدول، استخراج کد امضا (اصلاح‌شده) و پرچم‌های بازبینی'
                          : 'Persian/Arabic/English Native+Tesseract OCR, table-line removal, fixed signature code extraction, review flags'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {showNewModal && (
        <NewProjectModal
          defaultDepartment={profile?.department || 'Enterprise IT'}
          onClose={() => setShowNewModal(false)}
          onCreated={async () => {
            setShowNewModal(false);
            await loadPortfolio();
            setView('admin-folders');
            setGlobalNotice({ kind: 'info', text: t('msgProposalCreated') });
          }}
        />
      )}
    </div>
  );
}
