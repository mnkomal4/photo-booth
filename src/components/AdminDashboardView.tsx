import React, { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Calendar,
  Cpu,
  CreditCard,
  Image,
  LogOut,
  Palette,
  Plus,
  QrCode,
  Save,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiRequest, formatBytes } from '../lib/api';
import type { CompanyBranding, WeddingEvent } from '../types/platform';
import { AdminAISettingsPanel } from './AdminAISettingsPanel';
import { PhotoManagerPanel } from './PhotoManagerPanel';
import { QrPosterStudio } from './QrPosterStudio';

type AdminTab = 'analytics' | 'branding' | 'events' | 'photos' | 'qr' | 'ai' | 'photographers' | 'subscriptions';

interface AnalyticsResponse {
  summary: {
    totalEvents: number;
    totalPhotographers: number;
    totalPhotos: number;
    indexedPhotos: number;
    aiFailures: number;
    totalQrScans: number;
    totalGuestSessions: number;
    totalMatchingSearches: number;
    totalPhotoDownloads: number;
    storageUsageBytes: number;
  };
  series: Array<{ date: string; sessions: number; downloads: number; uploads: number }>;
}

interface PhotographerRecord {
  id: string;
  email: string;
  full_name: string;
  studio_name: string;
  is_active: boolean;
  can_create_events: boolean;
  can_generate_qr: boolean;
  storage_quota_bytes: number;
  max_events: number;
  created_at: string;
}

interface PlanRecord {
  id: string;
  name: string;
  description: string | null;
  monthly_price_cents: number;
  yearly_price_cents: number;
  storage_limit_gb: number;
  event_limit: number;
  photographer_limit: number;
  is_active: boolean;
}

interface SubscriptionRecord {
  id: string;
  plan_name: string;
  billing_cycle: string;
  amount_cents: number;
  status: string;
  current_period_end: string;
  photographers?: { full_name: string; studio_name: string; email: string } | null;
}

export function AdminDashboardView() {
  const { authToken, user, branding, refreshBranding, logout, navigate } = usePlatform();
  const [tab, setTab] = useState<AdminTab>('analytics');
  const [events, setEvents] = useState<WeddingEvent[]>([]);
  const [photographers, setPhotographers] = useState<PhotographerRecord[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [analyticsDays, setAnalyticsDays] = useState(30);
  const [plans, setPlans] = useState<PlanRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);

  // Branding editable state
  const [brandForm, setBrandForm] = useState<CompanyBranding>(branding);
  const [brandSaved, setBrandSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create Event Form
  const [newEvent, setNewEvent] = useState({
    title: '',
    couple_names: '',
    event_date: new Date().toISOString().slice(0, 10),
    venue: '',
    photographer_id: '',
    expires_at: '',
    watermark_enabled: false,
  });

  // Create Plan Form
  const [newPlan, setNewPlan] = useState({
    name: '',
    description: '',
    monthly_price_dollars: '79',
    yearly_price_dollars: '790',
    storage_limit_gb: '250',
    event_limit: '25',
    photographer_limit: '3',
  });

  useEffect(() => {
    setBrandForm(branding);
  }, [branding]);

  const loadEvents = useCallback(async () => {
    if (!authToken) return;
    try {
      const res = await apiRequest<{ events: WeddingEvent[] }>('/api/events', { token: authToken });
      setEvents(res.events ?? []);
    } catch {
      // handled per tab
    }
  }, [authToken]);

  const loadAnalytics = useCallback(async () => {
    if (!authToken) return;
    try {
      const res = await apiRequest<AnalyticsResponse>(`/api/admin/analytics?days=${analyticsDays}`, {
        token: authToken,
      });
      setAnalytics(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.');
    }
  }, [authToken, analyticsDays]);

  const loadPhotographers = useCallback(async () => {
    if (!authToken) return;
    try {
      const res = await apiRequest<{ photographers: PhotographerRecord[] }>('/api/admin/photographers', {
        token: authToken,
      });
      setPhotographers(res.photographers ?? []);
    } catch {
      // noop
    }
  }, [authToken]);

  const loadSubscriptions = useCallback(async () => {
    if (!authToken) return;
    try {
      const res = await apiRequest<{ plans: PlanRecord[]; subscriptions: SubscriptionRecord[] }>(
        '/api/admin/subscriptions',
        { token: authToken }
      );
      setPlans(res.plans ?? []);
      setSubscriptions(res.subscriptions ?? []);
    } catch {
      // noop
    }
  }, [authToken]);

  useEffect(() => {
    if (!authToken || user?.role !== 'master_admin') return;
    void loadEvents();
    void loadAnalytics();
    void loadPhotographers();
    void loadSubscriptions();
  }, [authToken, user, loadEvents, loadAnalytics, loadPhotographers, loadSubscriptions]);

  if (!authToken || user?.role !== 'master_admin') {
    return (
      <div className="max-w-lg mx-auto px-6 py-24 text-center">
        <h1 className="font-editorial text-3xl font-semibold text-[#0D1526] mb-2">Master Admin Access Required</h1>
        <p className="text-sm text-[#4A5366] mb-6">
          Sign in with your Supabase Master Administrator credentials to control company branding, wedding events, photos, QR codes, subscriptions, and AI settings.
        </p>
        <button
          type="button"
          onClick={() => navigate('login')}
          className="px-6 py-3 text-sm font-semibold rounded-lg bg-[#0D1526] text-white cursor-pointer"
        >
          Go to Admin Login
        </button>
      </div>
    );
  }

  const saveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBrandSaved(null);
    try {
      await apiRequest('/api/admin/branding', {
        method: 'PUT',
        token: authToken,
        body: brandForm,
      });
      await refreshBranding();
      setBrandSaved('Company branding saved and reflected across the entire platform.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save company branding.');
    }
  };

  const uploadBrandAsset = async (assetType: 'logo' | 'favicon', file: File) => {
    const formData = new FormData();
    formData.append('assetType', assetType);
    formData.append('file', file);
    try {
      await apiRequest('/api/admin/branding/asset', { method: 'POST', token: authToken, formData });
      await refreshBranding();
      setBrandSaved(`Uploaded new company ${assetType}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to upload ${assetType}.`);
    }
  };

  const createEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/events', {
        method: 'POST',
        token: authToken,
        body: {
          ...newEvent,
          photographer_id: newEvent.photographer_id || null,
          expires_at: newEvent.expires_at ? new Date(newEvent.expires_at).toISOString() : null,
        },
      });
      setNewEvent({
        title: '',
        couple_names: '',
        event_date: new Date().toISOString().slice(0, 10),
        venue: '',
        photographer_id: '',
        expires_at: '',
        watermark_enabled: false,
      });
      await Promise.all([loadEvents(), loadAnalytics()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create event.');
    }
  };

  const toggleEventActive = async (ev: WeddingEvent) => {
    await apiRequest(`/api/events/${ev.id}`, {
      method: 'PATCH',
      token: authToken,
      body: { is_active: !ev.is_active },
    });
    await loadEvents();
  };

  const deleteEvent = async (id: string) => {
    await apiRequest(`/api/events/${id}`, { method: 'DELETE', token: authToken });
    await Promise.all([loadEvents(), loadAnalytics()]);
  };

  const togglePhotographerField = async (p: PhotographerRecord, field: 'is_active' | 'can_create_events' | 'can_generate_qr') => {
    await apiRequest(`/api/admin/photographers/${p.id}`, {
      method: 'PATCH',
      token: authToken,
      body: { [field]: !p[field] },
    });
    await loadPhotographers();
  };

  const createPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/admin/plans', {
      method: 'POST',
      token: authToken,
      body: {
        name: newPlan.name,
        description: newPlan.description,
        monthly_price_cents: Math.round(Number(newPlan.monthly_price_dollars) * 100),
        yearly_price_cents: Math.round(Number(newPlan.yearly_price_dollars) * 100),
        storage_limit_gb: Number(newPlan.storage_limit_gb),
        event_limit: Number(newPlan.event_limit),
        photographer_limit: Number(newPlan.photographer_limit),
      },
    });
    setNewPlan({
      name: '',
      description: '',
      monthly_price_dollars: '79',
      yearly_price_dollars: '790',
      storage_limit_gb: '250',
      event_limit: '25',
      photographer_limit: '3',
    });
    await loadSubscriptions();
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'analytics', label: 'Analytics', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'branding', label: 'Company Branding', icon: <Palette className="w-4 h-4" /> },
    { id: 'events', label: 'Wedding Events', icon: <Calendar className="w-4 h-4" /> },
    { id: 'photos', label: 'Photo Library', icon: <Image className="w-4 h-4" /> },
    { id: 'qr', label: 'QR Code Studio', icon: <QrCode className="w-4 h-4" /> },
    { id: 'ai', label: 'AI Engine Settings', icon: <Cpu className="w-4 h-4" /> },
    { id: 'photographers', label: 'Photographers', icon: <Users className="w-4 h-4" /> },
    { id: 'subscriptions', label: 'SaaS Plans', icon: <CreditCard className="w-4 h-4" /> },
  ];

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-8 py-8 flex flex-col lg:flex-row gap-8 min-h-[82vh]">
      {/* Sidebar Navigation */}
      <aside className="lg:w-64 shrink-0 no-print">
        <div className="bg-white border border-[#E5E0D8] rounded-2xl p-4 sticky top-24 space-y-1">
          <div className="px-3 py-2.5 mb-2 border-b border-[#F0ECE4]">
            <p className="text-xs font-semibold text-[#0D1526] truncate">{user.fullName}</p>
            <p className="text-[11px] text-[#6B7280] truncate">Master Admin · {user.email}</p>
          </div>

          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                tab === item.id ? 'bg-[#0D1526] text-white' : 'text-[#4A5366] hover:bg-[#F6F4F0] hover:text-[#0D1526]'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}

          <div className="pt-3 mt-3 border-t border-[#F0ECE4]">
            <button
              type="button"
              onClick={logout}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E5E0D8] no-print">
          <div>
            <p className="text-xs text-[#6B7280]">
              {branding.company_name} / Master Admin / {navItems.find((n) => n.id === tab)?.label}
            </p>
            <h1 className="font-editorial text-3xl font-semibold text-[#0D1526] mt-0.5">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
        )}

        {/* TAB: ANALYTICS */}
        {tab === 'analytics' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <p className="text-xs text-[#6B7280]">Live platform activity aggregated directly from Supabase tables.</p>
              <select
                value={analyticsDays}
                onChange={(e) => setAnalyticsDays(Number(e.target.value))}
                className="px-3 py-1.5 text-xs rounded-lg border border-[#D8D2C8] bg-white"
              >
                <option value={7}>Last 7 Days</option>
                <option value={30}>Last 30 Days</option>
                <option value={90}>Last 90 Days</option>
                <option value={365}>Last 12 Months</option>
              </select>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              {[
                { label: 'Wedding Events', val: analytics?.summary.totalEvents ?? 0 },
                { label: 'Photographers', val: analytics?.summary.totalPhotographers ?? 0 },
                { label: 'Uploaded Photos', val: analytics?.summary.totalPhotos ?? 0 },
                { label: 'AI Indexed', val: analytics?.summary.indexedPhotos ?? 0 },
                { label: 'AI Failures', val: analytics?.summary.aiFailures ?? 0 },
                { label: 'QR Scans', val: analytics?.summary.totalQrScans ?? 0 },
                { label: 'Guest Sessions', val: analytics?.summary.totalGuestSessions ?? 0 },
                { label: 'Face Searches', val: analytics?.summary.totalMatchingSearches ?? 0 },
                { label: 'Photo Downloads', val: analytics?.summary.totalPhotoDownloads ?? 0 },
                { label: 'Storage Used', val: formatBytes(analytics?.summary.storageUsageBytes ?? 0) },
              ].map((stat) => (
                <div key={stat.label} className="bg-white border border-[#E5E0D8] rounded-xl p-4">
                  <p className="text-xs text-[#6B7280]">{stat.label}</p>
                  <p className="font-mono-tabular text-xl font-semibold text-[#0D1526] mt-1">{stat.val}</p>
                </div>
              ))}
            </div>

            <div className="bg-white border border-[#E5E0D8] rounded-xl p-6">
              <h3 className="text-sm font-semibold text-[#0D1526] mb-4">Daily Uploads, Guest Sessions &amp; Downloads</h3>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics?.series ?? []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#ECE8E0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#6B7280' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} />
                    <Tooltip />
                    <Bar dataKey="uploads" name="Photo Uploads" fill="#0D1526" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="sessions" name="Guest Sessions" fill="#7C6BA6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="downloads" name="Downloads" fill="#C9A97E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {/* TAB: COMPANY BRANDING */}
        {tab === 'branding' && (
          <form onSubmit={saveBranding} className="bg-white border border-[#E5E0D8] rounded-xl p-6 lg:p-8 space-y-6">
            {brandSaved && (
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                {brandSaved}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Company / Platform Name</label>
                <input
                  type="text"
                  required
                  value={brandForm.company_name}
                  onChange={(e) => setBrandForm({ ...brandForm, company_name: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Website Domain (Optional)</label>
                <input
                  type="text"
                  value={brandForm.website_domain || ''}
                  onChange={(e) => setBrandForm({ ...brandForm, website_domain: e.target.value })}
                  placeholder="photos.yourstudio.com"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Hero Main Headline / Tagline</label>
                <input
                  type="text"
                  value={brandForm.tagline}
                  onChange={(e) => setBrandForm({ ...brandForm, tagline: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Hero Subtitle</label>
                <input
                  type="text"
                  value={brandForm.subtitle}
                  onChange={(e) => setBrandForm({ ...brandForm, subtitle: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Guest Welcome Title</label>
                <input
                  type="text"
                  value={brandForm.welcome_title}
                  onChange={(e) => setBrandForm({ ...brandForm, welcome_title: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Guest Welcome Message</label>
                <input
                  type="text"
                  value={brandForm.welcome_message}
                  onChange={(e) => setBrandForm({ ...brandForm, welcome_message: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>

              {/* Brand Colors */}
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                <div>
                  <label className="block text-xs font-medium text-[#3E4758] mb-1">Primary Color (Navy)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={brandForm.primary_color}
                      onChange={(e) => setBrandForm({ ...brandForm, primary_color: e.target.value })}
                      className="w-10 h-10 rounded border border-[#D8D2C8] cursor-pointer"
                    />
                    <input
                      type="text"
                      value={brandForm.primary_color}
                      onChange={(e) => setBrandForm({ ...brandForm, primary_color: e.target.value })}
                      className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-[#D8D2C8]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3E4758] mb-1">Secondary Color (Champagne)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={brandForm.secondary_color}
                      onChange={(e) => setBrandForm({ ...brandForm, secondary_color: e.target.value })}
                      className="w-10 h-10 rounded border border-[#D8D2C8] cursor-pointer"
                    />
                    <input
                      type="text"
                      value={brandForm.secondary_color}
                      onChange={(e) => setBrandForm({ ...brandForm, secondary_color: e.target.value })}
                      className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-[#D8D2C8]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3E4758] mb-1">Accent Color (Lavender)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={brandForm.accent_color}
                      onChange={(e) => setBrandForm({ ...brandForm, accent_color: e.target.value })}
                      className="w-10 h-10 rounded border border-[#D8D2C8] cursor-pointer"
                    />
                    <input
                      type="text"
                      value={brandForm.accent_color}
                      onChange={(e) => setBrandForm({ ...brandForm, accent_color: e.target.value })}
                      className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-[#D8D2C8]"
                    />
                  </div>
                </div>
              </div>

              {/* Logo & Favicon Uploads */}
              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1.5">Company Logo</label>
                <div className="flex items-center gap-3">
                  {branding.logo_url && (
                    <img src={branding.logo_url} alt="Logo" className="h-9 object-contain border border-[#E5E0D8] rounded p-1" />
                  )}
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#D8D2C8] hover:bg-[#F6F4F0] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Logo
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/svg+xml,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void uploadBrandAsset('logo', f);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1.5">Browser Favicon</label>
                <div className="flex items-center gap-3">
                  {branding.favicon_url && (
                    <img src={branding.favicon_url} alt="Favicon" className="h-8 w-8 object-contain border border-[#E5E0D8] rounded p-1" />
                  )}
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#D8D2C8] hover:bg-[#F6F4F0] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Upload Favicon
                    <input
                      type="file"
                      accept="image/png,image/x-icon,image/svg+xml"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void uploadBrandAsset('favicon', f);
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Contact & Footer */}
              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Contact Email</label>
                <input
                  type="email"
                  value={brandForm.contact_email}
                  onChange={(e) => setBrandForm({ ...brandForm, contact_email: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Contact Phone</label>
                <input
                  type="text"
                  value={brandForm.contact_phone}
                  onChange={(e) => setBrandForm({ ...brandForm, contact_phone: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Footer Text</label>
                <input
                  type="text"
                  value={brandForm.footer_text}
                  onChange={(e) => setBrandForm({ ...brandForm, footer_text: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>

              {/* Retention & Recovery Policies */}
              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Deleted Photo Recovery Window (Days)</label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={brandForm.recovery_window_days}
                  onChange={(e) => setBrandForm({ ...brandForm, recovery_window_days: Number(e.target.value) })}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">
                  Guest Selfie Retention (0 = Delete Immediately)
                </label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={brandForm.guest_selfie_retention_minutes}
                  onChange={(e) =>
                    setBrandForm({ ...brandForm, guest_selfie_retention_minutes: Number(e.target.value) })
                  }
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-2">
              <label className="flex items-center gap-2 text-xs text-[#3E4758] cursor-pointer">
                <input
                  type="checkbox"
                  checked={brandForm.backups_enabled}
                  onChange={(e) => setBrandForm({ ...brandForm, backups_enabled: e.target.checked })}
                  className="accent-[#0D1526]"
                />
                Enable Soft-Delete Backup &amp; Recovery Bin
              </label>
              <label className="flex items-center gap-2 text-xs text-[#3E4758] cursor-pointer">
                <input
                  type="checkbox"
                  checked={brandForm.default_watermark_enabled}
                  onChange={(e) => setBrandForm({ ...brandForm, default_watermark_enabled: e.target.checked })}
                  className="accent-[#0D1526]"
                />
                Enable Watermark by Default
              </label>
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-[#0D1526] text-white hover:bg-[#19253F] cursor-pointer"
            >
              <Save className="w-4 h-4" />
              Save Platform Branding &amp; Policies
            </button>
          </form>
        )}

        {/* TAB: WEDDING EVENTS */}
        {tab === 'events' && (
          <div className="space-y-6">
            <form onSubmit={createEvent} className="bg-white border border-[#E5E0D8] rounded-xl p-6 space-y-4">
              <h3 className="text-sm font-semibold text-[#0D1526]">Create New Wedding Event</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  type="text"
                  required
                  placeholder="Event Title (e.g., Lake Como Villa Wedding)"
                  value={newEvent.title}
                  onChange={(e) => setNewEvent({ ...newEvent, title: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
                <input
                  type="text"
                  required
                  placeholder="Couple Names (e.g., Aria & Julian)"
                  value={newEvent.couple_names}
                  onChange={(e) => setNewEvent({ ...newEvent, couple_names: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
                <input
                  type="date"
                  required
                  value={newEvent.event_date}
                  onChange={(e) => setNewEvent({ ...newEvent, event_date: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
                <input
                  type="text"
                  placeholder="Venue (Optional)"
                  value={newEvent.venue}
                  onChange={(e) => setNewEvent({ ...newEvent, venue: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
                <select
                  value={newEvent.photographer_id}
                  onChange={(e) => setNewEvent({ ...newEvent, photographer_id: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                >
                  <option value="">Assign Photographer (Optional)</option>
                  {photographers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.studio_name} ({p.full_name})
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={newEvent.expires_at}
                  onChange={(e) => setNewEvent({ ...newEvent, expires_at: e.target.value })}
                  title="Event expiry date"
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA]"
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <label className="flex items-center gap-2 text-xs text-[#3E4758] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newEvent.watermark_enabled}
                    onChange={(e) => setNewEvent({ ...newEvent, watermark_enabled: e.target.checked })}
                    className="accent-[#0D1526]"
                  />
                  Enable gallery watermark
                </label>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#0D1526] text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Event &amp; Auto-Generate QR
                </button>
              </div>
            </form>

            <div className="bg-white border border-[#E5E0D8] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FCFBFA] border-b border-[#E5E0D8] text-[#6B7280]">
                    <tr>
                      <th className="py-3 px-4 font-medium">Wedding Event</th>
                      <th className="py-3 px-4 font-medium">Date &amp; Venue</th>
                      <th className="py-3 px-4 font-medium">Photographer</th>
                      <th className="py-3 px-4 font-medium">Photos / Indexed</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0ECE4]">
                    {events.map((ev) => (
                      <tr key={ev.id} className="hover:bg-[#FCFBFA]">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#0D1526]">{ev.title}</p>
                          <p className="text-[#6B7280]">{ev.couple_names}</p>
                        </td>
                        <td className="py-3 px-4 text-[#4A5366]">
                          <p className="font-mono-tabular">{ev.event_date}</p>
                          <p className="text-[#6B7280]">{ev.venue || '—'}</p>
                        </td>
                        <td className="py-3 px-4 text-[#4A5366]">
                          {ev.photographers?.studio_name || 'Unassigned'}
                        </td>
                        <td className="py-3 px-4 font-mono-tabular text-[#0D1526]">
                          {ev.photo_count} total · {ev.indexed_photo_count} indexed
                        </td>
                        <td className="py-3 px-4">
                          <span className={`font-semibold ${ev.is_active ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {ev.is_active ? 'Active' : 'Paused'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void toggleEventActive(ev)}
                            className="px-2.5 py-1 rounded border border-[#E5E0D8] text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer"
                          >
                            {ev.is_active ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteEvent(ev.id)}
                            className="p-1.5 rounded text-rose-700 hover:bg-rose-50 cursor-pointer align-middle"
                            title="Delete event and storage files"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {events.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-[#6B7280]">
                          No wedding events created yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB: PHOTO LIBRARY */}
        {tab === 'photos' && (
          <PhotoManagerPanel events={events} isAdmin={true} onRefreshEvents={loadEvents} />
        )}

        {/* TAB: QR CODE STUDIO */}
        {tab === 'qr' && <QrPosterStudio events={events} />}

        {/* TAB: AI ENGINE SETTINGS */}
        {tab === 'ai' && <AdminAISettingsPanel events={events} />}

        {/* TAB: PHOTOGRAPHERS */}
        {tab === 'photographers' && (
          <div className="bg-white border border-[#E5E0D8] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FCFBFA] border-b border-[#E5E0D8] text-[#6B7280]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Studio / Photographer</th>
                    <th className="py-3 px-4 font-medium">Email</th>
                    <th className="py-3 px-4 font-medium">Storage Quota</th>
                    <th className="py-3 px-4 font-medium">Permissions</th>
                    <th className="py-3 px-4 font-medium text-right">Account Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0ECE4]">
                  {photographers.map((p) => (
                    <tr key={p.id}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#0D1526]">{p.studio_name}</p>
                        <p className="text-[#6B7280]">{p.full_name}</p>
                      </td>
                      <td className="py-3 px-4 text-[#4A5366]">{p.email}</td>
                      <td className="py-3 px-4 font-mono-tabular">
                        {formatBytes(p.storage_quota_bytes)} · {p.max_events} events
                      </td>
                      <td className="py-3 px-4 space-x-2">
                        <button
                          type="button"
                          onClick={() => void togglePhotographerField(p, 'can_create_events')}
                          className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                            p.can_create_events ? 'border-emerald-300 text-emerald-800 bg-emerald-50' : 'border-[#E5E0D8] text-[#6B7280]'
                          }`}
                        >
                          Events: {p.can_create_events ? 'On' : 'Off'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void togglePhotographerField(p, 'can_generate_qr')}
                          className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                            p.can_generate_qr ? 'border-emerald-300 text-emerald-800 bg-emerald-50' : 'border-[#E5E0D8] text-[#6B7280]'
                          }`}
                        >
                          QR: {p.can_generate_qr ? 'On' : 'Off'}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => void togglePhotographerField(p, 'is_active')}
                          className={`px-3 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
                            p.is_active ? 'border-emerald-300 text-emerald-800' : 'border-rose-300 text-rose-700'
                          }`}
                        >
                          {p.is_active ? 'Active' : 'Suspended'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {photographers.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[#6B7280]">
                        No photographers registered yet. Photographers can register from the Portal Login page.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: COMMERCIAL SAAS PLANS & SUBSCRIPTIONS */}
        {tab === 'subscriptions' && (
          <div className="space-y-6">
            <form onSubmit={createPlan} className="bg-white border border-[#E5E0D8] rounded-xl p-6 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#0D1526]">Create Commercial SaaS Package</h3>
                <p className="text-xs text-[#6B7280]">
                  Define monthly/yearly studio pricing, photo storage quotas, and event limits. Ready for Stripe / payment gateway webhooks.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <input
                  type="text"
                  required
                  placeholder="Package Name (e.g., Atelier Pro)"
                  value={newPlan.name}
                  onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8]"
                />
                <input
                  type="number"
                  required
                  placeholder="Monthly Price (USD)"
                  value={newPlan.monthly_price_dollars}
                  onChange={(e) => setNewPlan({ ...newPlan, monthly_price_dollars: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8]"
                />
                <input
                  type="number"
                  required
                  placeholder="Yearly Price (USD)"
                  value={newPlan.yearly_price_dollars}
                  onChange={(e) => setNewPlan({ ...newPlan, yearly_price_dollars: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8]"
                />
                <input
                  type="number"
                  required
                  placeholder="Storage Limit (GB)"
                  value={newPlan.storage_limit_gb}
                  onChange={(e) => setNewPlan({ ...newPlan, storage_limit_gb: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8]"
                />
                <input
                  type="number"
                  required
                  placeholder="Max Wedding Events"
                  value={newPlan.event_limit}
                  onChange={(e) => setNewPlan({ ...newPlan, event_limit: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8]"
                />
                <input
                  type="number"
                  required
                  placeholder="Photographer Seats"
                  value={newPlan.photographer_limit}
                  onChange={(e) => setNewPlan({ ...newPlan, photographer_limit: e.target.value })}
                  className="px-3.5 py-2 text-sm rounded-lg border border-[#D8D2C8]"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-[#0D1526] text-white cursor-pointer"
              >
                Create SaaS Plan
              </button>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {plans.map((plan) => (
                <div key={plan.id} className="bg-white border border-[#E5E0D8] rounded-xl p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-semibold text-[#0D1526]">{plan.name}</h4>
                    <span className="text-xs font-medium text-[#7C6BA6]">
                      {plan.is_active ? 'Active' : 'Archived'}
                    </span>
                  </div>
                  <p className="font-mono-tabular text-xl font-semibold text-[#0D1526]">
                    ${(plan.monthly_price_cents / 100).toFixed(0)}/mo · ${(plan.yearly_price_cents / 100).toFixed(0)}/yr
                  </p>
                  <p className="text-xs text-[#6B7280]">
                    {plan.storage_limit_gb} GB Storage · {plan.event_limit} Events · {plan.photographer_limit} Photographers
                  </p>
                </div>
              ))}
            </div>

            {subscriptions.length > 0 && (
              <div className="bg-white border border-[#E5E0D8] rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#E5E0D8] text-xs font-semibold text-[#0D1526]">
                  Active &amp; Historical Studio Subscriptions
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FCFBFA] border-b border-[#E5E0D8] text-[#6B7280]">
                    <tr>
                      <th className="py-2.5 px-4">Studio</th>
                      <th className="py-2.5 px-4">Plan</th>
                      <th className="py-2.5 px-4">Billing</th>
                      <th className="py-2.5 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0ECE4]">
                    {subscriptions.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 px-4 font-medium text-[#0D1526]">{s.photographers?.studio_name || '—'}</td>
                        <td className="py-2.5 px-4">{s.plan_name}</td>
                        <td className="py-2.5 px-4 font-mono-tabular">
                          ${(s.amount_cents / 100).toFixed(2)} / {s.billing_cycle}
                        </td>
                        <td className="py-2.5 px-4 capitalize font-semibold">{s.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
