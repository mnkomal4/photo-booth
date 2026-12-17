import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { AdminDashboardView } from './components/AdminDashboardView';
import { AuthLoginView } from './components/AuthLoginView';
import { GuestFindPhotosView } from './components/GuestFindPhotosView';
import { LandingView } from './components/LandingView';
import { PhotographerDashboardView } from './components/PhotographerDashboardView';
import { SetupGuideView } from './components/SetupGuideView';
import { PlatformProvider, usePlatform } from './context/PlatformContext';
import type { AppRoute } from './types/platform';

function AppShell() {
  const { route, navigate, branding, user } = usePlatform();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNav = (target: AppRoute) => {
    setMobileMenuOpen(false);
    navigate(target);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FCFBFA] text-[#0D1526]">
      {/* Strict 3-Zone Top Bar Contract: [Brand] — [4-5 single-line nav links] — [1 primary CTA] */}
      <header className="sticky top-0 z-40 bg-[#FCFBFA]/95 border-b border-[#E5E0D8] no-print">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Company Wordmark / Dynamic Logo */}
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="flex items-center gap-2.5 text-left cursor-pointer whitespace-nowrap shrink-0"
          >
            {branding.logo_url ? (
              <img src={branding.logo_url} alt={branding.company_name} className="h-7 object-contain" />
            ) : (
              <span className="font-editorial text-xl font-bold tracking-tight text-[#0D1526]">
                {branding.company_name}
              </span>
            )}
          </button>

          {/* Zone 2: 5 clean single-line text navigation links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4A5366]">
            <button
              type="button"
              onClick={() => handleNav('home')}
              className={`hover:text-[#0D1526] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                route === 'home' ? 'text-[#0D1526] underline underline-offset-8 decoration-[#C9A97E]' : ''
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => handleNav('find')}
              className={`hover:text-[#0D1526] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                route === 'find' ? 'text-[#0D1526] underline underline-offset-8 decoration-[#C9A97E]' : ''
              }`}
            >
              Find Photos
            </button>
            <button
              type="button"
              onClick={() => handleNav(user?.role === 'photographer' ? 'photographer' : 'login')}
              className={`hover:text-[#0D1526] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                route === 'photographer' || route === 'login'
                  ? 'text-[#0D1526] underline underline-offset-8 decoration-[#C9A97E]'
                  : ''
              }`}
            >
              Photographer
            </button>
            <button
              type="button"
              onClick={() => handleNav(user?.role === 'master_admin' ? 'admin' : 'login')}
              className={`hover:text-[#0D1526] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                route === 'admin' ? 'text-[#0D1526] underline underline-offset-8 decoration-[#C9A97E]' : ''
              }`}
            >
              Admin
            </button>
            <button
              type="button"
              onClick={() => handleNav('setup')}
              className={`hover:text-[#0D1526] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                route === 'setup' ? 'text-[#0D1526] underline underline-offset-8 decoration-[#C9A97E]' : ''
              }`}
            >
              Setup
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleNav('find')}
              className="hidden sm:inline-flex items-center px-4 py-2 text-xs font-semibold text-white rounded-lg transition-opacity hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
              style={{ backgroundColor: branding.primary_color || '#0D1526' }}
            >
              Find My Photos
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 rounded-lg text-[#0D1526] hover:bg-[#F0ECE4] cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#E5E0D8] bg-[#FCFBFA] px-6 py-4 space-y-2">
            {(
              [
                ['home', 'Overview'],
                ['find', 'Find My Photos'],
                [user?.role === 'photographer' ? 'photographer' : 'login', 'Photographer Login'],
                [user?.role === 'master_admin' ? 'admin' : 'login', 'Admin Dashboard'],
                ['setup', 'Supabase Setup'],
              ] as Array<[AppRoute, string]>
            ).map(([target, label]) => (
              <button
                key={label}
                type="button"
                onClick={() => handleNav(target)}
                className="block w-full text-left py-2.5 text-sm font-medium text-[#0D1526] cursor-pointer"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Main Active Route */}
      <main className="flex-1">
        {route === 'home' && <LandingView />}
        {route === 'find' && <GuestFindPhotosView />}
        {route === 'login' && <AuthLoginView />}
        {route === 'admin' && <AdminDashboardView />}
        {route === 'photographer' && <PhotographerDashboardView />}
        {route === 'setup' && <SetupGuideView />}
      </main>

      {/* Quiet Editorial Footer (dynamically reflects Admin branding) */}
      <footer className="bg-[#FCFBFA] border-t border-[#E5E0D8] no-print">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <p className="font-editorial text-xl font-semibold text-[#0D1526]">{branding.company_name}</p>
            <p className="text-xs text-[#6B7280] mt-1 max-w-md">{branding.footer_text}</p>
          </div>

          <div className="text-xs text-[#6B7280] space-y-1 md:text-right">
            <p>
              {branding.contact_email} · {branding.contact_phone}
            </p>
            <p>
              {branding.contact_address} · © {new Date().getFullYear()} {branding.company_name}
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <PlatformProvider>
      <AppShell />
    </PlatformProvider>
  );
}
