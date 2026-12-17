import { useCallback, useEffect, useState } from 'react';
import { Activity, Cpu, RefreshCw, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiRequest } from '../lib/api';
import type { WeddingEvent } from '../types/platform';

interface AISettingsPayload {
  settings: {
    active_provider: 'gemini_vision' | 'custom_http' | 'aws_rekognition_gateway';
    ai_enabled: boolean;
    confidence_threshold: number;
    review_threshold: number;
    custom_endpoint_url: string | null;
    rekognition_endpoint_url: string | null;
    max_faces_per_photo: number;
    auto_index_on_upload: boolean;
    last_health_check_at: string | null;
    last_health_status: string | null;
  };
  providers: Array<{ id: 'gemini_vision' | 'custom_http' | 'aws_rekognition_gateway'; name: string }>;
  stats: { indexed: number; pending: number; processing: number; failed: number; no_faces: number };
  recentJobs: Array<{
    id: string;
    photo_id: string | null;
    provider_id: string;
    status: string;
    error_message: string | null;
    created_at: string;
    event_photos?: { original_filename: string } | null;
    events?: { title: string } | null;
  }>;
  secretsConfigured: Record<string, boolean>;
}

interface HealthCheckRes {
  health: {
    providerId: string;
    providerName: string;
    available: boolean;
    configured: boolean;
    latencyMs: number;
    message: string;
    checkedAt: string;
  };
}

export function AdminAISettingsPanel({ events }: { events: WeddingEvent[] }) {
  const { authToken } = usePlatform();
  const [data, setData] = useState<AISettingsPayload | null>(null);
  const [form, setForm] = useState<AISettingsPayload['settings'] | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [reindexEventId, setReindexEventId] = useState('');
  const [health, setHealth] = useState<HealthCheckRes['health'] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!authToken) return;
    try {
      const res = await apiRequest<AISettingsPayload>('/api/admin/ai/settings', { token: authToken });
      setData(res);
      setForm(res.settings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load AI settings.');
    }
  }, [authToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveSettings = async () => {
    if (!authToken || !form) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/ai/settings', { method: 'PUT', token: authToken, body: form });
      setNotice('AI provider configuration saved securely. Existing wedding photographs and records remain untouched.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save AI settings.');
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async () => {
    if (!authToken || !form) return;
    setTesting(true);
    setError(null);
    try {
      const res = await apiRequest<HealthCheckRes>('/api/admin/ai/test', {
        method: 'POST',
        token: authToken,
        body: { providerId: form.active_provider },
      });
      setHealth(res.health);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Health check failed.');
    } finally {
      setTesting(false);
    }
  };

  const triggerReindexAll = async () => {
    if (!authToken) return;
    setReindexing(true);
    setError(null);
    try {
      const res = await apiRequest<{ queued: number }>('/api/admin/ai/reindex', {
        method: 'POST',
        token: authToken,
        body: { eventId: reindexEventId || undefined },
      });
      setNotice(`Queued ${res.queued} photograph(s) for fresh AI face indexing using ${form?.active_provider}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-index failed.');
    } finally {
      setReindexing(false);
    }
  };

  const retryFailedPhoto = async (photoId: string) => {
    if (!authToken) return;
    try {
      await apiRequest(`/api/admin/ai/retry-photo/${photoId}`, { method: 'POST', token: authToken });
      setNotice('Retried failed AI face indexing job.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed.');
    }
  };

  if (!data || !form) {
    return <div className="py-12 text-center text-xs text-[#6B7280]">Loading AI engine settings...</div>;
  }

  return (
    <div className="space-y-6">
      {/* Processing Statistics */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        <div className="bg-white border border-[#E5E0D8] rounded-xl p-4">
          <p className="text-xs text-[#6B7280]">Indexed Photos</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#0D1526] mt-1">{data.stats.indexed}</p>
        </div>
        <div className="bg-white border border-[#E5E0D8] rounded-xl p-4">
          <p className="text-xs text-[#6B7280]">No Faces Found</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#0D1526] mt-1">{data.stats.no_faces}</p>
        </div>
        <div className="bg-white border border-[#E5E0D8] rounded-xl p-4">
          <p className="text-xs text-[#6B7280]">Pending Queue</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#0D1526] mt-1">{data.stats.pending}</p>
        </div>
        <div className="bg-white border border-[#E5E0D8] rounded-xl p-4">
          <p className="text-xs text-[#6B7280]">Processing</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#7C6BA6] mt-1">{data.stats.processing}</p>
        </div>
        <div className="bg-white border border-[#E5E0D8] rounded-xl p-4">
          <p className="text-xs text-[#6B7280]">Failed Jobs</p>
          <p className="font-mono-tabular text-2xl font-semibold text-rose-700 mt-1">{data.stats.failed}</p>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">{notice}</div>
      )}
      {error && (
        <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Provider Selection & Thresholds */}
        <div className="lg:col-span-7 bg-white border border-[#E5E0D8] rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#F0ECE4]">
            <div className="flex items-center gap-2.5">
              <Cpu className="w-5 h-5 text-[#0D1526]" />
              <div>
                <h3 className="text-base font-semibold text-[#0D1526]">Replaceable AI Provider Configuration</h3>
                <p className="text-xs text-[#6B7280]">
                  Swap providers without rebuilding the site or losing existing wedding photo records.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0D1526] cursor-pointer">
              <input
                type="checkbox"
                checked={form.ai_enabled}
                onChange={(e) => setForm({ ...form, ai_enabled: e.target.checked })}
                className="accent-[#0D1526]"
              />
              AI Service Active
            </label>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#3E4758] mb-1.5">Active AI Face Recognition Provider</label>
            <select
              value={form.active_provider}
              onChange={(e) =>
                setForm({
                  ...form,
                  active_provider: e.target.value as AISettingsPayload['settings']['active_provider'],
                })
              }
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
            >
              {data.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[#6B7280] mt-1.5">
              Backend secret status:{' '}
              <strong>
                {data.secretsConfigured[form.active_provider]
                  ? 'Credentials detected on server'
                  : 'Server environment credentials not detected'}
              </strong>
              . API secrets remain strictly in server environment variables and are never exposed to browsers.
            </p>
          </div>

          {form.active_provider === 'custom_http' && (
            <div>
              <label className="block text-xs font-medium text-[#3E4758] mb-1">
                External Face Engine Endpoint URL (InsightFace / ArcFace / DeepFace)
              </label>
              <input
                type="url"
                value={form.custom_endpoint_url || ''}
                onChange={(e) => setForm({ ...form, custom_endpoint_url: e.target.value })}
                placeholder="https://face-api.yourstudio.com"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
              />
            </div>
          )}

          {form.active_provider === 'aws_rekognition_gateway' && (
            <div>
              <label className="block text-xs font-medium text-[#3E4758] mb-1">
                AWS Rekognition Gateway Endpoint URL
              </label>
              <input
                type="url"
                value={form.rekognition_endpoint_url || ''}
                onChange={(e) => setForm({ ...form, rekognition_endpoint_url: e.target.value })}
                placeholder="https://rekognition-gateway.yourstudio.com"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-medium text-[#3E4758]">Face Matching Threshold</span>
                <span className="font-mono-tabular font-semibold text-[#0D1526]">
                  {Math.round(form.confidence_threshold * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={0.95}
                step={0.01}
                value={form.confidence_threshold}
                onChange={(e) => setForm({ ...form, confidence_threshold: Number(e.target.value) })}
                className="w-full accent-[#0D1526]"
              />
              <p className="text-[11px] text-[#6B7280] mt-1">Higher values increase precision and prevent false positives.</p>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-medium text-[#3E4758]">Manual Review Cutoff</span>
                <span className="font-mono-tabular font-semibold text-[#0D1526]">
                  {Math.round(form.review_threshold * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.35}
                max={0.85}
                step={0.01}
                value={form.review_threshold}
                onChange={(e) => setForm({ ...form, review_threshold: Number(e.target.value) })}
                className="w-full accent-[#7C6BA6]"
              />
              <p className="text-[11px] text-[#6B7280] mt-1">Uncertain scores below match threshold are withheld from guests.</p>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#3E4758] cursor-pointer">
            <input
              type="checkbox"
              checked={form.auto_index_on_upload}
              onChange={(e) => setForm({ ...form, auto_index_on_upload: e.target.checked })}
              className="accent-[#0D1526]"
            />
            Automatically index faces in background when photographers upload photographs
          </label>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={saveSettings}
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#0D1526] text-white hover:bg-[#19253F] cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save AI Configuration'}
            </button>

            <button
              type="button"
              onClick={testConnection}
              disabled={testing}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg border border-[#0D1526]/20 bg-white text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5" />
              {testing ? 'Testing...' : 'Test AI Connection'}
            </button>
          </div>
        </div>

        {/* Health Status & Re-indexing */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-[#E5E0D8] rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0D1526]">Connection Health Monitor</h3>
              <ShieldCheck className="w-4 h-4 text-[#7C6BA6]" />
            </div>
            {health ? (
              <div
                className={`p-3.5 rounded-lg border text-xs ${
                  health.available
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <p className="font-semibold">
                  {health.providerName} · {health.available ? 'Healthy' : 'Unavailable'} ({health.latencyMs} ms)
                </p>
                <p className="mt-1">{health.message}</p>
              </div>
            ) : (
              <p className="text-xs text-[#6B7280]">
                Last recorded status: <strong>{form.last_health_status || 'Not tested yet'}</strong>
                {form.last_health_check_at ? ` (${new Date(form.last_health_check_at).toLocaleString()})` : ''}. Click “Test AI Connection” to run a live probe.
              </p>
            )}
          </div>

          <div className="bg-white border border-[#E5E0D8] rounded-xl p-6 space-y-3">
            <h3 className="text-sm font-semibold text-[#0D1526]">Re-Index Wedding Photographs</h3>
            <p className="text-xs text-[#6B7280] leading-relaxed">
              Run a fresh face-embedding pass after switching AI providers or updating models. Wedding photographs, events, and guest records are preserved.
            </p>
            <select
              value={reindexEventId}
              onChange={(e) => setReindexEventId(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
            >
              <option value="">All Platform Events</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  Only: {ev.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={triggerReindexAll}
              disabled={reindexing}
              className="w-full py-2.5 text-xs font-semibold rounded-lg border border-[#0D1526] text-[#0D1526] hover:bg-[#0D1526] hover:text-white transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reindexing ? 'animate-spin' : ''}`} />
              {reindexing ? 'Queuing Re-index...' : 'Start Re-indexing Photographs'}
            </button>
          </div>
        </div>
      </div>

      {/* Recent & Failed Processing Jobs */}
      <div className="bg-white border border-[#E5E0D8] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E5E0D8] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#0D1526]">Recent AI Processing Jobs</h3>
          <button
            type="button"
            onClick={() => void load()}
            className="text-xs font-medium text-[#4A5366] hover:text-[#0D1526] cursor-pointer"
          >
            Refresh
          </button>
        </div>
        {data.recentJobs.length === 0 ? (
          <p className="p-6 text-xs text-[#6B7280]">No AI processing jobs have been recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FCFBFA] border-b border-[#E5E0D8] text-[#6B7280]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Photograph</th>
                  <th className="py-2.5 px-4 font-medium">Event</th>
                  <th className="py-2.5 px-4 font-medium">Provider</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium">Time</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0ECE4]">
                {data.recentJobs.map((job) => (
                  <tr key={job.id}>
                    <td className="py-2.5 px-4 font-medium text-[#0D1526]">
                      {job.event_photos?.original_filename || job.photo_id?.slice(0, 8) || 'Batch'}
                    </td>
                    <td className="py-2.5 px-4 text-[#4A5366]">{job.events?.title || '—'}</td>
                    <td className="py-2.5 px-4 font-mono-tabular text-[#4A5366]">{job.provider_id}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`font-semibold capitalize ${
                          job.status === 'completed'
                            ? 'text-emerald-700'
                            : job.status === 'failed'
                            ? 'text-rose-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {job.status}
                      </span>
                      {job.error_message && (
                        <p className="text-[11px] text-rose-700 max-w-xs truncate">{job.error_message}</p>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-[#6B7280]">
                      {new Date(job.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {job.status === 'failed' && job.photo_id && (
                        <button
                          type="button"
                          onClick={() => void retryFailedPhoto(job.photo_id!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E5E0D8] text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
