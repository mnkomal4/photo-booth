import React, { useState } from 'react';
import { Loader2, Lock, UserPlus } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiRequest } from '../lib/api';
import type { AuthUser } from '../types/platform';

export function AuthLoginView() {
  const { branding, systemStatus, setSession, navigate } = usePlatform();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [studioName, setStudioName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);

    try {
      if (mode === 'login') {
        const res = await apiRequest<{ accessToken: string; user: AuthUser }>('/api/auth/login', {
          method: 'POST',
          body: { email, password },
        });
        setSession(res.accessToken, res.user);
        navigate(res.user.role === 'master_admin' ? 'admin' : 'photographer');
      } else {
        const res = await apiRequest<{ accessToken: string | null; user: AuthUser }>('/api/auth/register-photographer', {
          method: 'POST',
          body: { email, password, fullName, studioName, phone },
        });
        if (res.accessToken) {
          setSession(res.accessToken, res.user);
          navigate('photographer');
        } else {
          setMode('login');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-6 py-16 min-h-[75vh]">
      <div className="text-center mb-8">
        <p className="text-xs font-medium tracking-[0.16em] uppercase text-[#7C6BA6] mb-2">
          {branding.company_name} · Portal Access
        </p>
        <h1 className="font-editorial text-4xl font-semibold text-[#0D1526]">
          {mode === 'login' ? 'Studio & Admin Sign In' : 'Photographer Registration'}
        </h1>
        <p className="text-sm text-[#4A5366] mt-2">
          Authenticated through Supabase Auth with server-verified role permissions.
        </p>
      </div>

      {systemStatus && !systemStatus.supabase.connected && (
        <div className="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
          <p className="font-semibold">Supabase Backend Required</p>
          <p className="leading-relaxed">
            Configure your Supabase project credentials and run the SQL schema first to sign in or register studio accounts.
          </p>
          <button
            type="button"
            onClick={() => navigate('setup')}
            className="font-semibold underline cursor-pointer"
          >
            Open Supabase Setup Guide →
          </button>
        </div>
      )}

      <div className="bg-white border border-[#E5E0D8] rounded-2xl p-7">
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#F0ECE4] rounded-lg mb-6">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'login' ? 'bg-white text-[#0D1526] shadow-xs' : 'text-[#4A5366]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mode === 'register' ? 'bg-white text-[#0D1526] shadow-xs' : 'text-[#4A5366]'
            }`}
          >
            Photographer Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Elena Vance"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA] focus:outline-none focus:border-[#0D1526]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Photography Studio Name</label>
                <input
                  type="text"
                  required
                  value={studioName}
                  onChange={(e) => setStudioName(e.target.value)}
                  placeholder="Atelier Lumiere Weddings"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA] focus:outline-none focus:border-[#0D1526]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E4758] mb-1">Phone (Optional)</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+1 (555) 019-2834"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA] focus:outline-none focus:border-[#0D1526]"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-medium text-[#3E4758] mb-1">Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="studio@example.com"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA] focus:outline-none focus:border-[#0D1526]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#3E4758] mb-1">Password</label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA] focus:outline-none focus:border-[#0D1526]"
            />
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 text-sm font-semibold text-white rounded-lg flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            style={{ backgroundColor: branding.primary_color || '#0D1526' }}
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : mode === 'login' ? (
              <Lock className="w-4 h-4" />
            ) : (
              <UserPlus className="w-4 h-4" />
            )}
            {mode === 'login' ? 'Sign In' : 'Create Photographer Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
