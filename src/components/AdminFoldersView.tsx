import { useCallback, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  Cpu,
  FolderOpen,
  FolderPlus,
  Link2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useLocale } from '../i18n/LocaleContext.tsx';
import type {
  OcrEngineProfile,
  ProjectFolderMapping,
  ProjectSummary,
  ProjectType,
  UserFolderRoot,
} from '../types/api.ts';

interface Props {
  projects: ProjectSummary[];
  onProjectsChanged: () => Promise<void>;
}

export function AdminFoldersView({ projects, onProjectsChanged }: Props) {
  const { t, label, locale } = useLocale();
  const dirInputRef = useRef<HTMLInputElement | null>(null);

  const [roots, setRoots] = useState<UserFolderRoot[]>([]);
  const [mappings, setMappings] = useState<ProjectFolderMapping[]>([]);
  const [pendingProjects, setPendingProjects] = useState<ProjectSummary[]>([]);
  const [canReview, setCanReview] = useState(false);
  const [ocrProfile, setOcrProfile] = useState<OcrEngineProfile | null>(null);

  const [selectedRootId, setSelectedRootId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  // Add Root Form
  const [rootLabel, setRootLabel] = useState('');
  const [rootPath, setRootPath] = useState('');
  const [osPlatform, setOsPlatform] = useState<'Windows' | 'Linux' | 'MacOS'>('Windows');
  const [ocrMode, setOcrMode] = useState<'auto' | 'full' | 'off'>('auto');
  const [addingRoot, setAddingRoot] = useState(false);

  // Manual subfolder scan input
  const [manualFoldersText, setManualFoldersText] = useState('');
  const [scanning, setScanning] = useState(false);

  // Mapping selection state per mappingId
  const [mapDrafts, setMapDrafts] = useState<Record<number, string>>({});
  const [proposeTypeDrafts, setProposeTypeDrafts] = useState<Record<number, ProjectType>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rootsRes, pendingRes, ocrRes] = await Promise.all([
        apiRequest<{ roots: UserFolderRoot[]; mappings: ProjectFolderMapping[] }>(
          '/api/v1/admin/folder-roots'
        ),
        apiRequest<{ canReview: boolean; items: ProjectSummary[] }>(
          '/api/v1/projects/pending-approvals'
        ),
        apiRequest<OcrEngineProfile>('/api/v1/ocr/profile').catch(() => null),
      ]);
      setRoots(rootsRes.roots);
      setMappings(rootsRes.mappings);
      setPendingProjects(pendingRes.items);
      setCanReview(pendingRes.canReview);
      setOcrProfile(ocrRes);
      setSelectedRootId((prev) => {
        if (prev && rootsRes.roots.some((r) => r.id === prev)) return prev;
        return rootsRes.roots[0]?.id ?? null;
      });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Unable to load admin folder console.' });
    } finally {
      setLoading(false);
    }
  }, []);

  async function handleAddRoot(e: FormEvent) {
    e.preventDefault();
    setAddingRoot(true);
    setBanner(null);
    try {
      const created = await apiRequest<UserFolderRoot>('/api/v1/admin/folder-roots', {
        method: 'POST',
        body: JSON.stringify({
          label: rootLabel,
          rootPath,
          osPlatform,
          ocrMode,
        }),
      });
      setRootLabel('');
      setRootPath('');
      setSelectedRootId(created.id);
      await loadAll();
      setBanner({
        kind: 'info',
        text:
          locale === 'fa'
            ? `پوشه ریشه «${created.label}» ثبت شد. اکنون زیرپوشه‌ها را اسکن یا وارد کنید.`
            : `Root folder "${created.label}" registered. Scan or enter subfolders below.`,
      });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Failed to add folder root.' });
    } finally {
      setAddingRoot(false);
    }
  }

  async function handleDeleteRoot(rootId: number) {
    setBusyId(`del-${rootId}`);
    setBanner(null);
    try {
      await apiRequest(`/api/v1/admin/folder-roots/${rootId}`, { method: 'DELETE' });
      await loadAll();
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Failed to delete root.' });
    } finally {
      setBusyId(null);
    }
  }

  async function syncFoldersList(
    rootId: number,
    folders: Array<{ folderName: string; fileCount: number; pdfCount: number }>
  ) {
    if (folders.length === 0) return;
    setScanning(true);
    setBanner(null);
    try {
      const res = await apiRequest<{ syncedCount: number }>('/api/v1/admin/folder-mappings/scan', {
        method: 'POST',
        body: JSON.stringify({ folderRootId: rootId, folders }),
      });
      await loadAll();
      setBanner({
        kind: 'info',
        text:
          locale === 'fa'
            ? `${res.syncedCount} زیرپوشه محلی همگام‌سازی شد و آماده نگاشت به پروژه‌ها است.`
            : `${res.syncedCount} local subfolder(s) synchronized and ready for project mapping.`,
      });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Unable to sync subfolders.' });
    } finally {
      setScanning(false);
    }
  }

  async function handleBrowserDirectoryPick(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0 || !selectedRootId) return;

    const counts = new Map<string, { fileCount: number; pdfCount: number }>();
    for (let i = 0; i < files.length; i += 1) {
      const f = files[i];
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      const parts = rel.split('/').filter(Boolean);
      // Root folder is parts[0], first-level project folder is parts[1]
      const folderName = parts.length >= 2 ? parts[1] : parts[0];
      if (!folderName) continue;
      const entry = counts.get(folderName) ?? { fileCount: 0, pdfCount: 0 };
      entry.fileCount += 1;
      if (f.name.toLowerCase().endsWith('.pdf')) {
        entry.pdfCount += 1;
      }
      counts.set(folderName, entry);
    }

    const discovered = Array.from(counts.entries()).map(([folderName, stats]) => ({
      folderName,
      fileCount: stats.fileCount,
      pdfCount: stats.pdfCount,
    }));

    e.target.value = '';
    await syncFoldersList(selectedRootId, discovered);
  }

  async function handleManualFoldersSync(e: FormEvent) {
    e.preventDefault();
    if (!selectedRootId || !manualFoldersText.trim()) return;
    const names = manualFoldersText
      .split(/[\n,،]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) return;
    await syncFoldersList(
      selectedRootId,
      names.map((folderName) => ({ folderName, fileCount: 0, pdfCount: 0 }))
    );
    setManualFoldersText('');
  }

  async function handleMapFolder(mappingId: number) {
    const targetProjectId = Number(mapDrafts[mappingId]);
    if (!targetProjectId) return;
    setBusyId(`map-${mappingId}`);
    setBanner(null);
    try {
      await apiRequest(`/api/v1/admin/folder-mappings/${mappingId}/map`, {
        method: 'POST',
        body: JSON.stringify({ projectId: targetProjectId }),
      });
      await Promise.all([loadAll(), onProjectsChanged()]);
      setBanner({
        kind: 'info',
        text:
          locale === 'fa'
            ? 'پوشه محلی با موفقیت به پروژه سامانه نگاشت شد.'
            : 'Local folder mapped to system project.',
      });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Mapping failed.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleUnmapFolder(mappingId: number) {
    setBusyId(`unmap-${mappingId}`);
    setBanner(null);
    try {
      await apiRequest(`/api/v1/admin/folder-mappings/${mappingId}/unmap`, { method: 'POST' });
      await loadAll();
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Unmap failed.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleProposeFromFolder(mapping: ProjectFolderMapping) {
    const projectType = proposeTypeDrafts[mapping.id] || 'Outsourced';
    setBusyId(`prop-${mapping.id}`);
    setBanner(null);
    try {
      await apiRequest(`/api/v1/admin/folder-mappings/${mapping.id}/propose-project`, {
        method: 'POST',
        body: JSON.stringify({
          name: mapping.folderName,
          projectType,
        }),
      });
      await Promise.all([loadAll(), onProjectsChanged()]);
      setBanner({
        kind: 'info',
        text:
          locale === 'fa'
            ? `پیشنهاد پروژه جدید از پوشه «${mapping.folderName}» ثبت شد و در صف تأیید کارشناس قرار گرفت.`
            : `New project proposal created from folder "${mapping.folderName}" and queued for Expert approval.`,
      });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Proposal failed.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleExpertReview(projectId: number, decision: 'Approved' | 'Rejected') {
    setBusyId(`rev-${projectId}`);
    setBanner(null);
    try {
      await apiRequest(`/api/v1/projects/${projectId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reviewNote: reviewNotes[projectId] || '',
        }),
      });
      await Promise.all([loadAll(), onProjectsChanged()]);
      setBanner({
        kind: 'info',
        text:
          decision === 'Approved'
            ? locale === 'fa'
              ? 'پروژه توسط کارشناس تأیید و فعال شد.'
              : 'Project approved and activated by Expert.'
            : locale === 'fa'
              ? 'پیشنهاد پروژه توسط کارشناس رد شد.'
              : 'Project proposal rejected by Expert.',
      });
    } catch (err: any) {
      setBanner({ kind: 'error', text: err.message || 'Review action failed.' });
    } finally {
      setBusyId(null);
    }
  }

  const visibleMappings = selectedRootId
    ? mappings.filter((m) => m.folderRootId === selectedRootId)
    : mappings;

  const projectsById = new Map(projects.map((p) => [p.id, p]));

  return (
    <div className="space-y-6">
      <div
        role="status"
        className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
      >
        {t('legacyFeaturesUnavailable')}
      </div>
      <fieldset
        disabled
        aria-label={t('legacyFeaturesUnavailable')}
        className="min-w-0 border-0 p-0"
      >
        <legend className="sr-only">{t('legacyFeaturesUnavailable')}</legend>
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">{t('adminTitle')}</h1>
            <p className="text-sm text-slate-600 mt-1 max-w-3xl">{t('adminSubtitle')}</p>
          </div>
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {locale === 'fa' ? 'بروزرسانی' : 'Refresh'}
          </button>
        </div>
      </div>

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

      {/* SECTION 1: USER LOCAL SYSTEM FOLDER ROOTS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleAddRoot}
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 h-fit"
        >
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2 pb-3 border-b border-slate-200">
            <FolderPlus className="w-4 h-4 text-blue-700" />
            {t('sectionFolderRoots')}
          </h2>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('rootLabel')}
            </label>
            <input
              required
              value={rootLabel}
              onChange={(e) => setRootLabel(e.target.value)}
              placeholder={locale === 'fa' ? 'پوشه پروژه‌های سیستم من' : 'My IT Projects Root'}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('rootPath')}
            </label>
            <input
              required
              dir="ltr"
              value={rootPath}
              onChange={(e) => setRootPath(e.target.value)}
              placeholder="D:\Projects\IT"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('osPlatform')}
              </label>
              <select
                value={osPlatform}
                onChange={(e) => setOsPlatform(e.target.value as 'Windows' | 'Linux' | 'MacOS')}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-blue-700 focus:outline-none"
              >
                <option value="Windows">Windows</option>
                <option value="Linux">Linux</option>
                <option value="MacOS">macOS</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('ocrMode')}
              </label>
              <select
                value={ocrMode}
                onChange={(e) => setOcrMode(e.target.value as 'auto' | 'full' | 'off')}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-blue-700 focus:outline-none"
              >
                <option value="auto">{label('ocrMode', 'auto')}</option>
                <option value="full">{label('ocrMode', 'full')}</option>
                <option value="off">{label('ocrMode', 'off')}</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={addingRoot}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md"
          >
            <Plus className="w-4 h-4" />
            {t('addRootBtn')}
          </button>
        </form>

        {/* SECTION 2: SUBFOLDER DISCOVERY & PROJECT MAPPING */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-5 border-b border-slate-200 space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-slate-500" />
              {t('sectionFolderMappings')}
            </h2>

            {roots.length === 0 ? (
              <div className="text-sm text-slate-500 py-3">{t('noRootsYet')}</div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {roots.map((r) => {
                    const active = selectedRootId === r.id;
                    return (
                      <div
                        key={r.id}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs ${
                          active
                            ? 'border-blue-700 bg-blue-50 text-blue-900 font-semibold'
                            : 'border-slate-200 bg-slate-50 text-slate-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedRootId(r.id)}
                          className="text-start"
                        >
                          <span>{r.label}</span>
                          <span className="ms-2 font-mono text-[11px] text-slate-500 bidi-ltr">
                            {r.rootPath}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `del-${r.id}`}
                          onClick={() => handleDeleteRoot(r.id)}
                          aria-label={t('deleteBtn')}
                          className="text-slate-400 hover:text-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {selectedRootId && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                    <div className="space-y-2">
                      <input
                        ref={dirInputRef}
                        type="file"
                        multiple
                        // @ts-expect-error non-standard webkitdirectory attribute for local folder scanning
                        webkitdirectory=""
                        directory=""
                        onChange={handleBrowserDirectoryPick}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={scanning}
                        onClick={() => dirInputRef.current?.click()}
                        className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md"
                      >
                        <FolderOpen className="w-4 h-4 text-blue-700" />
                        {t('pickLocalDirBtn')}
                      </button>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        {locale === 'fa'
                          ? 'فایل‌ها آپلود نمی‌شوند؛ تنها نام زیرپوشه‌ها و شمارش فایل‌های PDF برای نگاشت پروژه استخراج می‌شود.'
                          : 'No files are uploaded; only subfolder names and PDF file counts are read to build the mapping table.'}
                      </p>
                    </div>

                    <form onSubmit={handleManualFoldersSync} className="space-y-2">
                      <label className="block text-[11px] font-medium text-slate-600">
                        {t('manualFoldersLabel')}
                      </label>
                      <div className="flex gap-2">
                        <input
                          value={manualFoldersText}
                          onChange={(e) => setManualFoldersText(e.target.value)}
                          placeholder="Agrino-Portal, Core-IAM, Billing-Migration"
                          className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={scanning || !manualFoldersText.trim()}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md whitespace-nowrap"
                        >
                          {t('syncFoldersBtn')}
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </>
            )}
          </div>

          {visibleMappings.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">{t('noMappingsYet')}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4 text-start">{t('colFolder')}</th>
                    <th className="py-2.5 px-4 text-end">{t('colFiles')}</th>
                    <th className="py-2.5 px-4 text-start">{t('colMappingStatus')}</th>
                    <th className="py-2.5 px-4 text-start">{t('colMapAction')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {visibleMappings.map((m) => {
                    const linkedProject = m.projectId ? projectsById.get(m.projectId) : null;
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/60 align-top">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{m.folderName}</div>
                          <div className="font-mono text-[11px] text-slate-500 bidi-ltr mt-0.5">
                            {m.fullPath}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-end font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {m.discoveredFileCount} / {m.discoveredPdfCount} PDF
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              m.mappingStatus === 'Mapped'
                                ? 'text-emerald-700'
                                : m.mappingStatus === 'PendingProjectApproval'
                                  ? 'text-amber-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {label('mappingStatus', m.mappingStatus)}
                          </span>
                          {linkedProject && (
                            <div className="text-[11px] text-slate-600 mt-0.5">
                              {linkedProject.code} · {linkedProject.name}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 space-y-2 min-w-[290px]">
                          {m.projectId ? (
                            <button
                              type="button"
                              disabled={busyId === `unmap-${m.id}`}
                              onClick={() => handleUnmapFolder(m.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-100 rounded"
                            >
                              <Unlink className="w-3.5 h-3.5" />
                              {t('unmapBtn')}
                            </button>
                          ) : (
                            <div className="space-y-2">
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={mapDrafts[m.id] || ''}
                                  onChange={(e) =>
                                    setMapDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))
                                  }
                                  className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs focus:border-blue-700 focus:outline-none"
                                >
                                  <option value="">{t('mapToExisting')}</option>
                                  {projects.map((p) => (
                                    <option key={p.id} value={String(p.id)}>
                                      {p.code} — {p.name}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  disabled={!mapDrafts[m.id] || busyId === `map-${m.id}`}
                                  onClick={() => handleMapFolder(m.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded whitespace-nowrap"
                                >
                                  <Link2 className="w-3.5 h-3.5" />
                                  {t('mapBtn')}
                                </button>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <select
                                  value={proposeTypeDrafts[m.id] || 'Outsourced'}
                                  onChange={(e) =>
                                    setProposeTypeDrafts((prev) => ({
                                      ...prev,
                                      [m.id]: e.target.value as ProjectType,
                                    }))
                                  }
                                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs focus:border-blue-700 focus:outline-none"
                                >
                                  <option value="Outsourced">
                                    {label('projectType', 'Outsourced')}
                                  </option>
                                  <option value="Internal">
                                    {label('projectType', 'Internal')}
                                  </option>
                                </select>
                                <button
                                  type="button"
                                  disabled={busyId === `prop-${m.id}`}
                                  onClick={() => handleProposeFromFolder(m)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50 hover:bg-blue-100 rounded whitespace-nowrap"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  {t('proposeFromFolderBtn')}
                                </button>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 3: EXPERT PROJECT APPROVAL QUEUE */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-700" />
              {t('sectionApprovalQueue')}
            </h2>
            {!canReview && <p className="text-xs text-slate-500 mt-0.5">{t('readonlyQueueNote')}</p>}
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {pendingProjects.length}
          </span>
        </div>

        {pendingProjects.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">{t('approvalEmpty')}</div>
        ) : (
          <div className="divide-y divide-slate-200">
            {pendingProjects.map((proj) => (
              <div
                key={proj.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
                    <span className="bidi-ltr">{proj.code}</span>
                    <span aria-hidden="true">·</span>
                    <span>{label('projectType', proj.projectType)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-blue-700">
                      {label('sourceChannel', proj.sourceChannel)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-amber-700">
                      {label('approval', proj.approvalStatus)}
                    </span>
                  </div>
                  <div className="text-sm font-semibold text-slate-900">{proj.name}</div>
                  {proj.localFolderPath && (
                    <div className="text-xs font-mono text-slate-500 bidi-ltr">
                      {proj.localFolderPath}
                    </div>
                  )}
                  {proj.description && (
                    <p className="text-xs text-slate-600">{proj.description}</p>
                  )}
                </div>

                {canReview && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <input
                      value={reviewNotes[proj.id] || ''}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [proj.id]: e.target.value }))
                      }
                      placeholder={t('reviewNotePlaceholder')}
                      className="rounded-md border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-700 focus:outline-none w-52"
                    />
                    <button
                      type="button"
                      disabled={busyId === `rev-${proj.id}`}
                      onClick={() => handleExpertReview(proj.id, 'Approved')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {t('approveBtn')}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `rev-${proj.id}`}
                      onClick={() => handleExpertReview(proj.id, 'Rejected')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 bg-red-50 hover:bg-red-100 rounded-md whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      {t('rejectBtn')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* SECTION 4: INTEGRATED HYBRID OCR ENGINE PROFILE */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Cpu className="w-4 h-4 text-slate-600" />
            {t('sectionOcrEngine')}
          </h2>
          {ocrProfile && (
            <span className="font-mono text-xs text-slate-500 bidi-ltr">
              v{ocrProfile.version} · {ocrProfile.default_lang}
            </span>
          )}
        </div>

        {!ocrProfile ? (
          <div className="text-xs text-slate-500">{t('ocrProfileLoading')}</div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-slate-500">PyMuPDF</div>
                <div
                  className={`mt-1 font-semibold ${
                    ocrProfile.pymupdf_available ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {ocrProfile.pymupdf_available
                    ? ocrProfile.pymupdf_version || 'OK'
                    : locale === 'fa'
                      ? 'آماده روی ویندوز'
                      : 'Windows Worker Required'}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-slate-500">Tesseract ({ocrProfile.default_lang})</div>
                <div
                  className={`mt-1 font-semibold ${
                    ocrProfile.tesseract_ready ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {ocrProfile.tesseract_ready
                    ? 'OK'
                    : locale === 'fa'
                      ? 'آماده روی ویندوز'
                      : 'Windows Worker Required'}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-slate-500">
                  {locale === 'fa' ? 'حذف خطوط جدول (NumPy)' : 'Table-Line Strip (NumPy)'}
                </div>
                <div className="mt-1 font-semibold text-slate-800">
                  {ocrProfile.table_line_removal_available
                    ? 'Enabled'
                    : locale === 'fa'
                      ? 'نیازمند NumPy'
                      : 'Requires NumPy'}
                </div>
              </div>
              <div className="border border-slate-200 rounded-md p-3">
                <div className="text-slate-500">
                  {locale === 'fa' ? 'مسیر ماژول' : 'Module Path'}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-800 bidi-ltr">
                  src/ai/ocr/pdf_ocr_hybrid.py
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-slate-700">
              {ocrProfile.features.map((feat) => (
                <div key={feat} className="flex items-center gap-2 font-mono text-[11px] bidi-ltr">
                  <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>{feat}</span>
                </div>
              ))}
            </div>

            <p className="text-xs text-slate-500 leading-relaxed pt-2 border-t border-slate-100">
              {t('ocrRuntimeHint')}
            </p>
          </div>
        )}
      </div>
      </fieldset>
    </div>
  );
}
