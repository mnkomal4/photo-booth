import { useEffect, useState } from 'react';
import { CheckCircle2, Copy, Database, Download, RefreshCw, Server, ShieldAlert, Sparkles } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiRequest } from '../lib/api';
import type { SupabaseDiagnostics } from '../types/platform';

interface SetupFiles {
  schemaSql: string;
  rlsSql: string;
  storageSql: string;
  edgeIndexTs: string;
  edgeMatchTs: string;
  envExample: string;
}

interface AIHealthResult {
  providerId: string;
  providerName: string;
  available: boolean;
  configured: boolean;
  latencyMs: number;
  message: string;
  checkedAt: string;
}

export function SetupGuideView() {
  const { systemStatus, refreshSystemStatus, navigate } = usePlatform();
  const [files, setFiles] = useState<SetupFiles | null>(null);
  const [activeTab, setActiveTab] = useState<keyof SetupFiles>('schemaSql');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testingDb, setTestingDb] = useState(false);
  const [dbResult, setDbResult] = useState<SupabaseDiagnostics | null>(null);
  const [testingAi, setTestingAi] = useState(false);
  const [aiResult, setAiResult] = useState<AIHealthResult | null>(null);

  useEffect(() => {
    apiRequest<SetupFiles>('/api/system/setup-files')
      .then(setFiles)
      .catch(() => {});
  }, []);

  const currentDb = dbResult || systemStatus?.supabase || null;

  const runDbTest = async () => {
    setTestingDb(true);
    try {
      const diag = await apiRequest<SupabaseDiagnostics>('/api/system/test-supabase', { method: 'POST' });
      setDbResult(diag);
      await refreshSystemStatus();
    } catch (err) {
      setDbResult({
        configured: false,
        hasUrl: false,
        hasAnonKey: false,
        hasServiceRoleKey: false,
        connected: false,
        schemaReady: false,
        bucketsReady: [],
        missingBuckets: [],
        missingTables: [],
        error: err instanceof Error ? err.message : 'Test request failed',
      });
    } finally {
      setTestingDb(false);
    }
  };

  const runAiTest = async () => {
    setTestingAi(true);
    try {
      const health = await apiRequest<AIHealthResult>('/api/system/test-ai', { method: 'POST' });
      setAiResult(health);
      await refreshSystemStatus();
    } catch (err) {
      setAiResult({
        providerId: 'unknown',
        providerName: 'AI Engine',
        available: false,
        configured: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : 'Health check failed',
        checkedAt: new Date().toISOString(),
      });
    } finally {
      setTestingAi(false);
    }
  };

  const copyContent = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const downloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs: Array<{ key: keyof SetupFiles; label: string; filename: string }> = [
    { key: 'schemaSql', label: '1. Database Schema', filename: 'schema.sql' },
    { key: 'rlsSql', label: '2. RLS Policies', filename: 'rls_policies.sql' },
    { key: 'storageSql', label: '3. Storage Buckets', filename: 'storage_setup.sql' },
    { key: 'edgeIndexTs', label: 'Edge: Index Faces', filename: 'process-photo-faces.ts' },
    { key: 'edgeMatchTs', label: 'Edge: Match Selfie', filename: 'match-guest-selfie.ts' },
    { key: 'envExample', label: '.env.example', filename: '.env.example' },
  ];

  const activeTabMeta = tabs.find((t) => t.key === activeTab)!;
  const activeCode = files ? files[activeTab] : 'Loading deployment scripts...';

  return (
    <div className="max-w-6xl mx-auto px-6 lg:px-10 py-14">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-[#E5E0D8]">
        <div>
          <p className="text-xs font-medium tracking-[0.16em] uppercase text-[#7C6BA6] mb-2">
            Infrastructure &amp; Deployment
          </p>
          <h1 className="font-editorial text-4xl font-semibold text-[#0D1526]">
            Supabase &amp; AI Engine Connection Setup
          </h1>
          <p className="text-sm text-[#4A5366] mt-2 max-w-2xl">
            Connect your own Supabase project for PostgreSQL persistence, Auth, Row Level Security, and private Storage buckets. Nothing is simulated—run the live checks below to verify your environment.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={runDbTest}
            disabled={testingDb}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-[#0D1526] text-white hover:bg-[#19253F] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testingDb ? 'animate-spin' : ''}`} />
            Test Supabase Connection
          </button>
          <button
            type="button"
            onClick={runAiTest}
            disabled={testingAi}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg border border-[#0D1526]/20 bg-white text-[#0D1526] hover:bg-[#F6F4F0] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {testingAi ? 'Testing AI...' : 'Test AI Engine'}
          </button>
        </div>
      </div>

      {/* Live Connection Diagnostics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 my-8">
        <div className="bg-white border border-[#E5E0D8] rounded-xl p-6">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div className="flex items-center gap-3">
              <Database className="w-5 h-5 text-[#0D1526]" />
              <div>
                <h2 className="text-base font-semibold text-[#0D1526]">Supabase Backend Status</h2>
                <p className="text-xs text-[#6B7280]">Server-side PostgreSQL, Auth &amp; 5 Storage Buckets</p>
              </div>
            </div>
            <span className={`text-xs font-semibold ${currentDb?.connected && currentDb.schemaReady ? 'text-emerald-700' : 'text-amber-700'}`}>
              {currentDb?.connected && currentDb.schemaReady
                ? 'Connected & Ready'
                : currentDb?.connected
                ? 'Connected · Schema Incomplete'
                : 'Not Connected'}
            </span>
          </div>

          <div className="space-y-2 text-xs text-[#3E4758] font-mono-tabular">
            <div className="flex items-center justify-between py-1.5 border-b border-[#F0ECE4]">
              <span>SUPABASE_URL</span>
              <span>{currentDb?.hasUrl ? 'Set' : 'Missing'}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#F0ECE4]">
              <span>SUPABASE_ANON_KEY</span>
              <span>{currentDb?.hasAnonKey ? 'Set' : 'Missing'}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#F0ECE4]">
              <span>SUPABASE_SERVICE_ROLE_KEY (server-only)</span>
              <span>{currentDb?.hasServiceRoleKey ? 'Set' : 'Missing'}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#F0ECE4]">
              <span>Tables Verified</span>
              <span>
                {currentDb ? `${14 - currentDb.missingTables.length} / 14` : 'Checking...'}
              </span>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <span>Storage Buckets Verified</span>
              <span>{currentDb ? `${currentDb.bucketsReady.length} / 5` : 'Checking...'}</span>
            </div>
          </div>

          {currentDb?.error && (
            <div className="mt-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{currentDb.error}</span>
            </div>
          )}

          {currentDb?.connected && currentDb.schemaReady && currentDb.missingBuckets.length === 0 && (
            <div className="mt-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                Supabase database, RLS, and all 5 buckets verified.
              </span>
              <button
                type="button"
                onClick={() => navigate('login')}
                className="font-semibold underline cursor-pointer"
              >
                Sign In →
              </button>
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E5E0D8] rounded-xl p-6">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div className="flex items-center gap-3">
              <Server className="w-5 h-5 text-[#7C6BA6]" />
              <div>
                <h2 className="text-base font-semibold text-[#0D1526]">Replaceable AI Face Engine</h2>
                <p className="text-xs text-[#6B7280]">Modular backend face detection &amp; identity verification</p>
              </div>
            </div>
            <span className={`text-xs font-semibold ${aiResult?.available || systemStatus?.ai.configured ? 'text-emerald-700' : 'text-amber-700'}`}>
              {aiResult
                ? aiResult.available
                  ? `Healthy (${aiResult.latencyMs} ms)`
                  : 'Unavailable'
                : systemStatus?.ai.configured
                ? 'Configured'
                : 'Awaiting Credentials'}
            </span>
          </div>

          <div className="space-y-2 text-xs text-[#3E4758] font-mono-tabular">
            <div className="flex items-center justify-between py-1.5 border-b border-[#F0ECE4]">
              <span>Active Provider</span>
              <span>{systemStatus?.ai.activeProvider || 'gemini_vision'}</span>
            </div>
            <div className="flex items-center justify-between py-1.5 border-b border-[#F0ECE4]">
              <span>Confidence Threshold</span>
              <span>{Math.round((systemStatus?.ai.confidenceThreshold ?? 0.72) * 100)}%</span>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <span>Service Enabled</span>
              <span>{systemStatus?.ai.enabled ? 'Enabled' : 'Paused'}</span>
            </div>
          </div>

          {aiResult && (
            <div
              className={`mt-4 p-3 rounded-lg border text-xs ${
                aiResult.available
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <strong>{aiResult.providerName}:</strong> {aiResult.message}
            </div>
          )}

          <p className="text-xs text-[#6B7280] mt-4 leading-relaxed">
            Configure <code className="font-mono">GEMINI_API_KEY</code> (built-in Gemini Vision biometric engine) or point <code className="font-mono">AI_CUSTOM_ENDPOINT</code> to your InsightFace / ArcFace microservice in Server Secrets. Master Admins can switch providers live in the Admin AI Settings tab.
          </p>
        </div>
      </div>

      {/* Step-by-Step Setup Instructions */}
      <div className="bg-[#F6F4F0] border border-[#E5E0D8] rounded-xl p-6 mb-8">
        <h2 className="font-editorial text-2xl font-semibold text-[#0D1526] mb-4">
          4-Step Production Deployment Checklist
        </h2>
        <ol className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm text-[#3E4758]">
          <li>
            <p className="font-semibold text-[#0D1526] mb-1">1. Configure Secrets (Server-Only)</p>
            <p className="text-xs leading-relaxed">
              Add <code className="font-mono">SUPABASE_URL</code>, <code className="font-mono">SUPABASE_ANON_KEY</code>, <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code>, and <code className="font-mono">APP_URL</code> in your environment Secrets panel. Never prefix service role keys with <code className="font-mono">VITE_</code>.
            </p>
          </li>
          <li>
            <p className="font-semibold text-[#0D1526] mb-1">2. Run SQL Migrations in Supabase</p>
            <p className="text-xs leading-relaxed">
              Open the Supabase SQL Editor and run the three scripts below in exact order: <strong>schema.sql</strong> → <strong>rls_policies.sql</strong> → <strong>storage_setup.sql</strong>.
            </p>
          </li>
          <li>
            <p className="font-semibold text-[#0D1526] mb-1">3. Create Your First Master Admin</p>
            <p className="text-xs leading-relaxed">
              Create your administrator user in <strong>Supabase Auth → Users</strong> (email + password). The very first user who logs in on the platform when <code className="font-mono">admin_users</code> is empty is automatically provisioned as Master Admin.
            </p>
          </li>
          <li>
            <p className="font-semibold text-[#0D1526] mb-1">4. Optional: Deploy Edge Functions</p>
            <p className="text-xs leading-relaxed">
              Deploy <code className="font-mono">process-photo-faces</code> and <code className="font-mono">match-guest-selfie</code> via <code className="font-mono">supabase functions deploy</code> if offloading face indexing to Supabase Edge Workers.
            </p>
          </li>
        </ol>
      </div>

      {/* Interactive Copyable SQL & Edge Function Viewer */}
      <div className="bg-white border border-[#E5E0D8] rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#E5E0D8] bg-[#FCFBFA]">
          <div className="flex flex-wrap items-center gap-1">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === tab.key
                    ? 'bg-[#0D1526] text-white'
                    : 'text-[#4A5366] hover:bg-[#F0ECE4] hover:text-[#0D1526]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => copyContent(activeTab, activeCode)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#E5E0D8] text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              {copiedKey === activeTab ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={() => downloadFile(activeTabMeta.filename, activeCode)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#E5E0D8] text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
          </div>
        </div>

        <pre className="p-5 text-xs font-mono leading-relaxed text-[#E8EEF8] bg-[#0D1526] overflow-x-auto max-h-[460px] overflow-y-auto">
          <code>{activeCode}</code>
        </pre>
      </div>
    </div>
  );
}
