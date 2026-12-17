import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import type { AppRoute, AuthUser, CompanyBranding, SystemStatus } from '../types/platform';

const FALLBACK_BRANDING: CompanyBranding = {
  company_name: 'MKN WEDSHARE',
  tagline: 'Every Wedding Moment. Found in Seconds.',
  subtitle: 'Scan. Smile. Discover Your Memories.',
  logo_url: null,
  favicon_url: null,
  primary_color: '#0D1526',
  secondary_color: '#C9A97E',
  accent_color: '#7C6BA6',
  contact_email: 'concierge@mknwedshare.com',
  contact_phone: '+1 (555) 234-8900',
  contact_address: '100 Gallery Row, Suite 400',
  welcome_title: 'Find Your Wedding Memories',
  welcome_message: 'Allow camera access to take your selfie and find your photographs.',
  footer_text: 'Crafted for timeless wedding photography studios and their guests.',
  website_domain: null,
  recovery_window_days: 30,
  backups_enabled: true,
  guest_selfie_retention_minutes: 0,
  default_watermark_enabled: false,
};

interface PlatformContextValue {
  route: AppRoute;
  navigate: (next: AppRoute, query?: Record<string, string>) => void;
  qrTokenFromUrl: string;
  branding: CompanyBranding;
  refreshBranding: () => Promise<void>;
  systemStatus: SystemStatus | null;
  refreshSystemStatus: () => Promise<void>;
  authToken: string | null;
  user: AuthUser | null;
  setSession: (token: string | null, user: AuthUser | null) => void;
  logout: () => void;
}

const PlatformContext = createContext<PlatformContextValue | null>(null);

function parseInitialRoute(): { route: AppRoute; qrToken: string } {
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const qrToken = params.get('token') || '';

  if (qrToken || path.startsWith('/find')) return { route: 'find', qrToken };
  if (path.startsWith('/admin')) return { route: 'admin', qrToken: '' };
  if (path.startsWith('/photographer')) return { route: 'photographer', qrToken: '' };
  if (path.startsWith('/login')) return { route: 'login', qrToken: '' };
  if (path.startsWith('/setup')) return { route: 'setup', qrToken: '' };
  return { route: 'home', qrToken: '' };
}

export function PlatformProvider({ children }: { children: React.ReactNode }) {
  const initial = parseInitialRoute();
  const [route, setRoute] = useState<AppRoute>(initial.route);
  const [qrTokenFromUrl, setQrTokenFromUrl] = useState<string>(initial.qrToken);
  const [branding, setBranding] = useState<CompanyBranding>(FALLBACK_BRANDING);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);

  // Security: Keep Bearer access token strictly in React memory (never localStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);

  const applyBrandingToDocument = useCallback((b: CompanyBranding) => {
    const root = document.documentElement;
    root.style.setProperty('--brand-primary', b.primary_color || '#0D1526');
    root.style.setProperty('--brand-champagne', b.secondary_color || '#C9A97E');
    root.style.setProperty('--brand-lavender', b.accent_color || '#7C6BA6');
    document.title = `${b.company_name || 'MKN WEDSHARE'} — ${b.tagline || 'Every Wedding Moment. Found in Seconds.'}`;

    if (b.favicon_url) {
      let link = document.querySelector<HTMLLinkElement>("link[rel='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = b.favicon_url;
    }
  }, []);

  const refreshBranding = useCallback(async () => {
    try {
      const res = await apiRequest<{ branding: CompanyBranding }>('/api/branding');
      const merged = { ...FALLBACK_BRANDING, ...res.branding };
      setBranding(merged);
      applyBrandingToDocument(merged);
    } catch {
      applyBrandingToDocument(FALLBACK_BRANDING);
    }
  }, [applyBrandingToDocument]);

  const refreshSystemStatus = useCallback(async () => {
    try {
      const status = await apiRequest<SystemStatus>('/api/system/status');
      setSystemStatus(status);
    } catch {
      // Keep previous status if offline
    }
  }, []);

  useEffect(() => {
    void refreshBranding();
    void refreshSystemStatus();
  }, [refreshBranding, refreshSystemStatus]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseInitialRoute();
      setRoute(parsed.route);
      setQrTokenFromUrl(parsed.qrToken);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((next: AppRoute, query?: Record<string, string>) => {
    const pathMap: Record<AppRoute, string> = {
      home: '/',
      find: '/find',
      login: '/login',
      admin: '/admin',
      photographer: '/photographer',
      setup: '/setup',
    };
    const qs = query ? new URLSearchParams(query).toString() : '';
    const nextUrl = qs ? `${pathMap[next]}?${qs}` : pathMap[next];
    window.history.pushState({}, '', nextUrl);
    if (query?.token !== undefined) {
      setQrTokenFromUrl(query.token);
    } else if (next !== 'find') {
      setQrTokenFromUrl('');
    }
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const setSession = useCallback((token: string | null, nextUser: AuthUser | null) => {
    setAuthToken(token);
    setUser(nextUser);
  }, []);

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    navigate('home');
  }, [navigate]);

  return (
    <PlatformContext.Provider
      value={{
        route,
        navigate,
        qrTokenFromUrl,
        branding,
        refreshBranding,
        systemStatus,
        refreshSystemStatus,
        authToken,
        user,
        setSession,
        logout,
      }}
    >
      {children}
    </PlatformContext.Provider>
  );
}

export function usePlatform() {
  const ctx = useContext(PlatformContext);
  if (!ctx) throw new Error('usePlatform must be used within PlatformProvider');
  return ctx;
}
