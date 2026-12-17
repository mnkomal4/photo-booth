import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Download, Image, LogOut, Plus, QrCode } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiRequest } from '../lib/api';
import type { WeddingEvent } from '../types/platform';
import { PhotoManagerPanel } from './PhotoManagerPanel';
import { QrPosterStudio } from './QrPosterStudio';

type StudioTab = 'projects' | 'photos' | 'qr';

export function PhotographerDashboardView() {
  const { authToken, user, branding, logout, navigate } = usePlatform();
  const [tab, setTab] = useState<StudioTab>('projects');
  const [events, setEvents] = useState<WeddingEvent[]>([]);
  const [newProject, setNewProject] = useState({
    title: '',
    couple_names: '',
    event_date: new Date().toISOString().slice(0, 10),
    venue: '',
    watermark_enabled: false,
  });
  const [error, setError] = useState<string | null>(null);

  const loadMyEvents = useCallback(async () => {
    if (!authToken) return;
    try {
      const res = await apiRequest<{ events: WeddingEvent[] }>('/api/events', { token: authToken });
      setEvents(res.events ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load your wedding projects.');
    }
  }, [authToken]);

  useEffect(() => {
    if (authToken && user?.role === 'photographer') {
      void loadMyEvents();
    }
  }, [authToken, user, loadMyEvents]);

  if (!authToken || user?.role !== 'photographer') {
    return (
      <div className="max-w-lg mx-auto px-6 py-24 text-center">
        <h1 className="font-editorial text-3xl font-semibold text-[#0D1526] mb-2">Photographer Studio Portal</h1>
        <p className="text-sm text-[#4A5366] mb-6">
          Sign in or register your studio account to create wedding projects, bulk upload high-resolution galleries, monitor AI face indexing, and generate secure guest QR posters.
        </p>
        <button
          type="button"
          onClick={() => navigate('login')}
          className="px-6 py-3 text-sm font-semibold rounded-lg bg-[#0D1526] text-white cursor-pointer"
        >
          Photographer Login / Sign Up
        </button>
      </div>
    );
  }

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/events', { method: 'POST', token: authToken, body: newProject });
      setNewProject({
        title: '',
        couple_names: '',
        event_date: new Date().toISOString().slice(0, 10),
        venue: '',
        watermark_enabled: false,
      });
      await loadMyEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create wedding project.');
    }
  };

  const downloadEventReport = async (ev: WeddingEvent) => {
    try {
      const report = await apiRequest<Record<string, unknown>>(`/api/events/${ev.id}/report`, { token: authToken });
      const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${ev.title.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}-report.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export report.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-10 py-10 min-h-[80vh] space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E5E0D8] no-print">
        <div>
          <p className="text-xs font-medium tracking-[0.16em] uppercase text-[#7C6BA6] mb-1">
            {branding.company_name} · Studio Workspace
          </p>
          <h1 className="font-editorial text-4xl font-semibold text-[#0D1526]">
            {user.studioName || user.fullName}
          </h1>
          <p className="text-xs text-[#6B7280] mt-1">
            Isolated project workspace · {user.email} · Your private wedding galleries are strictly inaccessible to other photographers.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#F0ECE4] rounded-lg">
            <button
              type="button"
              onClick={() => setTab('projects')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                tab === 'projects' ? 'bg-white text-[#0D1526] shadow-xs' : 'text-[#4A5366]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              My Projects
            </button>
            <button
              type="button"
              onClick={() => setTab('photos')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                tab === 'photos' ? 'bg-white text-[#0D1526] shadow-xs' : 'text-[#4A5366]'
              }`}
            >
              <Image className="w-3.5 h-3.5" />
              Upload &amp; AI Progress
            </button>
            <button
              type="button"
              onClick={() => setTab('qr')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                tab === 'qr' ? 'bg-white text-[#0D1526] shadow-xs' : 'text-[#4A5366]'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              QR Posters
            </button>
          </div>

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      {tab === 'projects' && (
        <div className="space-y-6">
          {user.canCreateEvents !== false && (
            <form onSubmit={createProject} className="bg-white border border-[#E5E0D8] rounded-xl p-6 space-y-4">
              <h2 className="text-sm font-semibold text-[#0D1526]">Create Wedding Project</h2>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <input
                  type="text"
                  required
                  placeholder="Wedding Title"
                  value={newProject.title}
                  onChange={(e) => setNewProject({ ...newProject, title: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
                <input
                  type="text"
                  required
                  placeholder="Couple Names"
                  value={newProject.couple_names}
                  onChange={(e) => setNewProject({ ...newProject, couple_names: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
                <input
                  type="date"
                  required
                  value={newProject.event_date}
                  onChange={(e) => setNewProject({ ...newProject, event_date: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
                <input
                  type="text"
                  placeholder="Venue"
                  value={newProject.venue}
                  onChange={(e) => setNewProject({ ...newProject, venue: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs text-[#3E4758] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newProject.watermark_enabled}
                    onChange={(e) => setNewProject({ ...newProject, watermark_enabled: e.target.checked })}
                    className="accent-[#0D1526]"
                  />
                  Apply watermark to guest previews
                </label>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#0D1526] text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Project
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {events.map((ev) => {
              const pct = ev.photo_count > 0 ? Math.round((ev.indexed_photo_count / ev.photo_count) * 100) : 0;
              return (
                <article key={ev.id} className="bg-white border border-[#E5E0D8] rounded-xl p-6 space-y-4">
                  <div>
                    <p className="text-xs font-mono-tabular text-[#9C7F54]">
                      {ev.event_date} {ev.venue ? `· ${ev.venue}` : ''}
                    </p>
                    <h3 className="font-editorial text-2xl font-semibold text-[#0D1526] mt-1">{ev.title}</h3>
                    <p className="text-xs text-[#6B7280]">{ev.couple_names}</p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[#4A5366]">AI Face Indexing Progress</span>
                      <span className="font-mono-tabular font-semibold text-[#0D1526]">
                        {ev.indexed_photo_count} / {ev.photo_count} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[#F0ECE4] rounded-full overflow-hidden">
                      <div className="h-full bg-[#0D1526]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F0ECE4]">
                    <button
                      type="button"
                      onClick={() => setTab('photos')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#0D1526] text-white cursor-pointer"
                    >
                      Upload Photos
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('qr')}
                      className="px-3 py-1.5 text-xs font-semibold rounded-md border border-[#E5E0D8] text-[#0D1526] cursor-pointer"
                    >
                      QR Code
                    </button>
                    <button
                      type="button"
                      onClick={() => void downloadEventReport(ev)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-[#E5E0D8] text-[#4A5366] hover:text-[#0D1526] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Report
                    </button>
                  </div>
                </article>
              );
            })}
            {events.length === 0 && (
              <div className="md:col-span-3 bg-white border border-[#E5E0D8] rounded-xl p-10 text-center text-xs text-[#6B7280]">
                You have no wedding projects yet. Create your first wedding project above to upload photographs and generate QR codes.
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'photos' && (
        <PhotoManagerPanel events={events} isAdmin={false} onRefreshEvents={loadMyEvents} />
      )}

      {tab === 'qr' && <QrPosterStudio events={events} />}
    </div>
  );
}
