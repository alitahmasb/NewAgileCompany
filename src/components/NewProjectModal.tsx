import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useLocale } from '../i18n/LocaleContext.tsx';
import type { AccessScope, ProjectSummary, ProjectType } from '../types/api.ts';

interface Props {
  defaultDepartment: string;
  onClose: () => void;
  onCreated: (project: ProjectSummary) => void;
}

export function NewProjectModal({ defaultDepartment, onClose, onCreated }: Props) {
  const { t, label } = useLocale();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [projectType, setProjectType] = useState<ProjectType>('Outsourced');
  const [accessScope, setAccessScope] = useState<AccessScope>('Project');
  const [department, setDepartment] = useState(defaultDepartment || 'Enterprise IT');
  const [sponsor, setSponsor] = useState('');
  const [description, setDescription] = useState('');
  const [jiraKeys, setJiraKeys] = useState('');
  const [internalBudget, setInternalBudget] = useState('');
  const [contractorName, setContractorName] = useState('');
  const [localFolderPath, setLocalFolderPath] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const created = await apiRequest<ProjectSummary>('/api/v1/projects', {
        method: 'POST',
        body: JSON.stringify({
          code,
          name,
          projectType,
          accessScope,
          department,
          sponsor,
          description,
          jiraKeys,
          internalBudget,
          contractorName,
          localFolderPath,
        }),
      });
      onCreated(created);
    } catch (err: any) {
      setError(err.message || 'Unable to submit project proposal.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="w-full max-w-xl rounded-lg border border-slate-200 bg-white p-6 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{t('modalTitle')}</h2>
            <p className="text-xs text-slate-500 mt-0.5">{t('modalSubtitle')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('cancel')}
            className="p-2 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('projectCode')}
              </label>
              <input
                required
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="PRJ-CORE-03"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('projectName')}
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="سامانه یکپارچه پایش زیرساخت / Core Telemetry"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('projectType')}
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                <button
                  type="button"
                  onClick={() => setProjectType('Internal')}
                  className={`py-1.5 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    projectType === 'Internal'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label('projectType', 'Internal')}
                </button>
                <button
                  type="button"
                  onClick={() => setProjectType('Outsourced')}
                  className={`py-1.5 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    projectType === 'Outsourced'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label('projectType', 'Outsourced')}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('accessScope')}
              </label>
              <select
                value={accessScope}
                onChange={(e) => setAccessScope(e.target.value as AccessScope)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              >
                {(['Personal', 'Project', 'Department', 'Organization', 'System'] as const).map(
                  (sc) => (
                    <option key={sc} value={sc}>
                      {label('scope', sc)} ({sc})
                    </option>
                  )
                )}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('department')}
              </label>
              <input
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('sponsor')}
              </label>
              <input
                value={sponsor}
                onChange={(e) => setSponsor(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          {projectType === 'Internal' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('jiraKeys')}
                </label>
                <input
                  dir="ltr"
                  value={jiraKeys}
                  onChange={(e) => setJiraKeys(e.target.value)}
                  placeholder="CORE-PLAT, SEC-API"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('internalBudget')}
                </label>
                <input
                  value={internalBudget}
                  onChange={(e) => setInternalBudget(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('contractorName')}
              </label>
              <input
                value={contractorName}
                onChange={(e) => setContractorName(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('localFolderOptional')}
            </label>
            <input
              dir="ltr"
              value={localFolderPath}
              onChange={(e) => setLocalFolderPath(e.target.value)}
              placeholder="D:\Projects\IT\Agrino"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('summary')}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:text-slate-900 rounded-md hover:bg-slate-100 whitespace-nowrap"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
            >
              {submitting ? t('submitting') : t('submitProposal')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
