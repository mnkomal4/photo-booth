import { ArrowRight, Camera, Cpu, Lock, QrCode, ShieldCheck, Sliders, Sparkles } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { EDITORIAL_WEDDING_PHOTOS } from '../types/platform';
import { ThreeHeroStage } from './ThreeHeroStage';

export function LandingView() {
  const { branding, navigate, systemStatus } = usePlatform();

  return (
    <div className="w-full overflow-x-hidden">
      {/* ============================================================
          1. CINEMATIC 3D HERO SECTION
         ============================================================ */}
      <section className="relative min-h-[88vh] flex items-center bg-[#F7F4EF] border-b border-[#E5E0D8]">
        {/* Isolated 3D WebGL Floating Wedding Gallery */}
        <ThreeHeroStage
          primaryColor={branding.primary_color}
          champagneColor={branding.secondary_color}
          lavenderColor={branding.accent_color}
        />

        {/* Soft contrast veil on left side so hero typography stays razor-sharp (no backdrop-filter over WebGL!) */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(90deg, rgba(247,244,239,0.96) 0%, rgba(247,244,239,0.88) 42%, rgba(247,244,239,0.18) 78%, rgba(247,244,239,0.08) 100%)',
          }}
        />

        <div className="relative z-10 max-w-7xl mx-auto w-full px-6 lg:px-10 py-20 lg:py-28">
          <div className="max-w-xl">
            <p className="text-xs font-medium tracking-[0.18em] uppercase text-[#7C6BA6] mb-5">
              {branding.company_name} · Private Wedding Photo Discovery
            </p>

            <h1
              className="font-editorial text-[#0D1526] font-semibold tracking-tight leading-[1.06] mb-6"
              style={{ fontSize: 'clamp(2.65rem, 4.6vw, 4.25rem)' }}
            >
              {branding.tagline || 'Every Wedding Moment. Found in Seconds.'}
            </h1>

            <p className="text-lg lg:text-xl text-[#3E4758] font-normal leading-relaxed mb-10 max-w-lg">
              {branding.subtitle || 'Scan. Smile. Discover Your Memories.'} Private biometric photo discovery built for luxury wedding photography studios and their guests.
            </p>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => navigate('find')}
                className="inline-flex items-center gap-2.5 px-7 py-3.5 text-sm font-semibold text-white rounded-lg transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap shrink-0"
                style={{ backgroundColor: branding.primary_color || '#0D1526' }}
              >
                <Camera className="w-4 h-4" />
                Find My Photos
              </button>

              <button
                type="button"
                onClick={() => navigate('login')}
                className="inline-flex items-center gap-2.5 px-7 py-3.5 text-sm font-semibold text-[#0D1526] bg-[#FCFBFA] border border-[#0D1526]/18 rounded-lg hover:bg-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Photographer Login
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {systemStatus && !systemStatus.supabase.connected && (
              <div className="mt-8 p-4 rounded-lg bg-[#FCFBFA] border border-[#C9A97E]/60 text-sm text-[#3E4758]">
                <p className="font-semibold text-[#0D1526] mb-1">Connect your Supabase project to activate live galleries</p>
                <p className="text-xs leading-relaxed mb-2.5">
                  Database schema, Row Level Security policies, 5 storage buckets, and Edge Functions are ready to deploy.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('setup')}
                  className="text-xs font-semibold underline underline-offset-4 text-[#0D1526] hover:text-[#7C6BA6] cursor-pointer"
                >
                  Open Supabase Setup Guide →
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ============================================================
          2. FULL-WIDTH ARCHITECTURE HIGHLIGHTS STRIP
         ============================================================ */}
      <section className="bg-[#0D1526] text-[#F7F4EF] border-b border-white/10">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 py-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          <div>
            <p className="font-mono-tabular text-2xl font-medium text-[#E8DCC8]">192-bit</p>
            <p className="text-sm text-[#D1D6E0] mt-1">Cryptographic QR tokens stored exclusively as SHA-256 hashes</p>
          </div>
          <div>
            <p className="font-mono-tabular text-2xl font-medium text-[#E8DCC8]">5 Buckets</p>
            <p className="text-sm text-[#D1D6E0] mt-1">Private Supabase Storage with short-lived signed HD delivery URLs</p>
          </div>
          <div>
            <p className="font-mono-tabular text-2xl font-medium text-[#E8DCC8]">0 Min Default</p>
            <p className="text-sm text-[#D1D6E0] mt-1">Immediate temporary guest selfie purge after biometric matching</p>
          </div>
          <div>
            <p className="font-mono-tabular text-2xl font-medium text-[#E8DCC8]">Modular AI</p>
            <p className="text-sm text-[#D1D6E0] mt-1">Swap face engines anytime without rebuilding or deleting photos</p>
          </div>
        </div>
      </section>

      {/* ============================================================
          3. HOW GUEST DISCOVERY WORKS — EDITORIAL NUMBERED FLOW
         ============================================================ */}
      <section id="workflow" className="max-w-7xl mx-auto px-6 lg:px-10 py-24">
        <div className="max-w-2xl mb-16">
          <p className="text-xs font-medium tracking-[0.16em] uppercase text-[#7C6BA6] mb-3">
            The Guest Experience
          </p>
          <h2 className="font-editorial text-4xl lg:text-5xl font-semibold text-[#0D1526] leading-tight">
            From reception table QR code to personal HD gallery in three effortless steps.
          </h2>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
          <div className="pt-8 border-t border-[#E5E0D8]">
            <p className="font-mono-tabular text-xs text-[#9C7F54] mb-4">01 · Cryptographic Event Entry</p>
            <h3 className="font-editorial text-2xl font-semibold text-[#0D1526] mb-3">
              Scan the Wedding QR Code
            </h3>
            <p className="text-sm text-[#4A5366] leading-relaxed">
              Guests scan the printed table poster or welcome easel. The server validates the hashed 192-bit token, confirms the event is active, and opens a private scoped session without ever exposing the full wedding gallery.
            </p>
          </div>

          <div className="pt-8 border-t border-[#E5E0D8]">
            <p className="font-mono-tabular text-xs text-[#9C7F54] mb-4">02 · Automatic Face Capture</p>
            <h3 className="font-editorial text-2xl font-semibold text-[#0D1526] mb-3">
              Consent, Frame &amp; Smile
            </h3>
            <p className="text-sm text-[#4A5366] leading-relaxed">
              After explicit biometric consent and camera permission, the front-facing camera displays a live alignment guide, automatically captures a crisp selfie once centered, or lets guests upload an existing portrait.
            </p>
          </div>

          <div className="pt-8 border-t border-[#E5E0D8]">
            <p className="font-mono-tabular text-xs text-[#9C7F54] mb-4">03 · Instant Private Gallery</p>
            <h3 className="font-editorial text-2xl font-semibold text-[#0D1526] mb-3">
              Download HD &amp; Share
            </h3>
            <p className="text-sm text-[#4A5366] leading-relaxed">
              The replaceable AI engine matches only within that single event above the studio’s confidence threshold. Guests browse their personal HD grid, download single frames or bulk ZIP archives, and share directly to WhatsApp.
            </p>
          </div>
        </div>
      </section>

      {/* ============================================================
          4. ASYMMETRIC EDITORIAL PHOTOGRAPHY SHOWCASE (3D HOVER CARDS)
         ============================================================ */}
      <section className="bg-[#F6F4F0] border-y border-[#E5E0D8] py-24">
        <div className="max-w-7xl mx-auto px-6 lg:px-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14">
            <div className="max-w-xl">
              <p className="text-xs font-medium tracking-[0.16em] uppercase text-[#7C6BA6] mb-3">
                Curated Editorial Delivery
              </p>
              <h2 className="font-editorial text-4xl lg:text-5xl font-semibold text-[#0D1526]">
                Designed to honor fine-art wedding photography.
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigate('find')}
              className="inline-flex items-center gap-2 text-sm font-semibold text-[#0D1526] hover:text-[#7C6BA6] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Try Guest Discovery
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            {/* Large Primary Editorial Feature */}
            <article className="md:col-span-7 card-3d bg-white border border-[#E5E0D8] rounded-xl overflow-hidden">
              <div className="aspect-[4/3] overflow-hidden bg-[#ECE8E0]">
                <img
                  src={EDITORIAL_WEDDING_PHOTOS[1].src}
                  alt={EDITORIAL_WEDDING_PHOTOS[1].title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform duration-500 hover:scale-[1.03]"
                />
              </div>
              <div className="p-6 flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-editorial text-2xl font-semibold text-[#0D1526]">
                    {EDITORIAL_WEDDING_PHOTOS[1].title}
                  </h3>
                  <p className="text-xs text-[#6B7280] mt-1">
                    {EDITORIAL_WEDDING_PHOTOS[1].caption} · Signed HD delivery · Optional studio watermark
                  </p>
                </div>
              </div>
            </article>

            {/* Tall Portrait Editorial Feature */}
            <article className="md:col-span-5 card-3d bg-white border border-[#E5E0D8] rounded-xl overflow-hidden flex flex-col">
              <div className="flex-1 min-h-[280px] overflow-hidden bg-[#ECE8E0]">
                <img
                  src={EDITORIAL_WEDDING_PHOTOS[2].src}
                  alt={EDITORIAL_WEDDING_PHOTOS[2].title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform duration-500 hover:scale-[1.03]"
                />
              </div>
              <div className="p-6">
                <h3 className="font-editorial text-2xl font-semibold text-[#0D1526]">
                  {EDITORIAL_WEDDING_PHOTOS[2].title}
                </h3>
                <p className="text-xs text-[#6B7280] mt-1">
                  {EDITORIAL_WEDDING_PHOTOS[2].caption} · Event-isolated biometric index
                </p>
              </div>
            </article>

            {/* Secondary Row */}
            <article className="md:col-span-4 card-3d bg-white border border-[#E5E0D8] rounded-xl overflow-hidden">
              <div className="aspect-[4/3] overflow-hidden bg-[#ECE8E0]">
                <img
                  src={EDITORIAL_WEDDING_PHOTOS[3].src}
                  alt={EDITORIAL_WEDDING_PHOTOS[3].title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-5">
                <h3 className="font-editorial text-xl font-semibold text-[#0D1526]">
                  {EDITORIAL_WEDDING_PHOTOS[3].title}
                </h3>
                <p className="text-xs text-[#6B7280] mt-1">{EDITORIAL_WEDDING_PHOTOS[3].caption}</p>
              </div>
            </article>

            <article className="md:col-span-4 card-3d bg-white border border-[#E5E0D8] rounded-xl overflow-hidden">
              <div className="aspect-[4/3] overflow-hidden bg-[#ECE8E0]">
                <img
                  src={EDITORIAL_WEDDING_PHOTOS[4].src}
                  alt={EDITORIAL_WEDDING_PHOTOS[4].title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-5">
                <h3 className="font-editorial text-xl font-semibold text-[#0D1526]">
                  {EDITORIAL_WEDDING_PHOTOS[4].title}
                </h3>
                <p className="text-xs text-[#6B7280] mt-1">{EDITORIAL_WEDDING_PHOTOS[4].caption}</p>
              </div>
            </article>

            <article className="md:col-span-4 card-3d bg-white border border-[#E5E0D8] rounded-xl overflow-hidden">
              <div className="aspect-[4/3] overflow-hidden bg-[#ECE8E0]">
                <img
                  src={EDITORIAL_WEDDING_PHOTOS[5].src}
                  alt={EDITORIAL_WEDDING_PHOTOS[5].title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-5">
                <h3 className="font-editorial text-xl font-semibold text-[#0D1526]">
                  {EDITORIAL_WEDDING_PHOTOS[5].title}
                </h3>
                <p className="text-xs text-[#6B7280] mt-1">{EDITORIAL_WEDDING_PHOTOS[5].caption}</p>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* ============================================================
          5. ENTERPRISE SAAS CAPABILITIES — STUDIO & ADMIN CONTROL
         ============================================================ */}
      <section className="max-w-7xl mx-auto px-6 lg:px-10 py-24">
        <div className="max-w-2xl mb-14">
          <p className="text-xs font-medium tracking-[0.16em] uppercase text-[#7C6BA6] mb-3">
            Built for Studios &amp; SaaS Operators
          </p>
          <h2 className="font-editorial text-4xl lg:text-5xl font-semibold text-[#0D1526]">
            Complete white-label control backed by Supabase and a replaceable AI engine.
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-12">
          <div>
            <Sliders className="w-5 h-5 text-[#9C7F54] mb-4" />
            <h3 className="text-base font-semibold text-[#0D1526] mb-2">Live White-Label Branding</h3>
            <p className="text-sm text-[#4A5366] leading-relaxed">
              Master Admins edit company name, logo, favicon, brand palette, taglines, welcome copy, and footer text with instant propagation across every guest page and printed QR poster.
            </p>
          </div>

          <div>
            <QrCode className="w-5 h-5 text-[#9C7F54] mb-4" />
            <h3 className="text-base font-semibold text-[#0D1526] mb-2">Printable Luxury QR Posters</h3>
            <p className="text-sm text-[#4A5366] leading-relaxed">
              Generate cryptographically secure event QR codes, customize poster layouts with studio branding and wedding dates, export PNG, SVG, or printable PDF, and revoke or rotate codes anytime.
            </p>
          </div>

          <div>
            <Cpu className="w-5 h-5 text-[#9C7F54] mb-4" />
            <h3 className="text-base font-semibold text-[#0D1526] mb-2">Replaceable AI Face Engine</h3>
            <p className="text-sm text-[#4A5366] leading-relaxed">
              Switch between Gemini Vision, InsightFace / ArcFace HTTP microservices, or AWS Rekognition gateways directly from Admin AI Settings, tune confidence thresholds, and re-index photos without losing records.
            </p>
          </div>

          <div>
            <ShieldCheck className="w-5 h-5 text-[#9C7F54] mb-4" />
            <h3 className="text-base font-semibold text-[#0D1526] mb-2">Synchronized Photo Lifecycle</h3>
            <p className="text-sm text-[#4A5366] leading-relaxed">
              Bulk upload high-resolution collections, rename, move between events, replace files with automatic AI re-indexing, soft-delete with configurable recovery window, or permanently erase storage and embeddings.
            </p>
          </div>

          <div>
            <Lock className="w-5 h-5 text-[#9C7F54] mb-4" />
            <h3 className="text-base font-semibold text-[#0D1526] mb-2">Row Level Security &amp; Roles</h3>
            <p className="text-sm text-[#4A5366] leading-relaxed">
              Three isolated roles—Master Admin, Photographer, and Guest—backed by Supabase Auth JWT verification, strict PostgreSQL RLS policies, private storage buckets, and signed temporary URLs.
            </p>
          </div>

          <div>
            <Sparkles className="w-5 h-5 text-[#9C7F54] mb-4" />
            <h3 className="text-base font-semibold text-[#0D1526] mb-2">Commercial SaaS Ready</h3>
            <p className="text-sm text-[#4A5366] leading-relaxed">
              Configure monthly and yearly photographer plans, storage and event quotas, monitor live platform analytics with charts and date filters, and export downloadable event reports.
            </p>
          </div>
        </div>
      </section>

      {/* ============================================================
          6. CONVERSION BANNER
         ============================================================ */}
      <section className="max-w-7xl mx-auto px-6 lg:px-10 pb-24">
        <div className="rounded-2xl bg-[#0D1526] text-[#FCFBFA] px-8 py-14 lg:px-16 lg:py-16 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
          <div className="max-w-xl">
            <h2 className="font-editorial text-3xl lg:text-4xl font-semibold text-white mb-3">
              Ready to launch your wedding gallery platform?
            </h2>
            <p className="text-sm text-[#C8D0DF] leading-relaxed">
              Connect your Supabase project, sign in as Master Admin or Photographer, or scan a wedding QR code to experience private biometric photo discovery.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate('login')}
              className="px-6 py-3 text-sm font-semibold rounded-lg bg-[#E8DCC8] text-[#0D1526] hover:bg-white transition-colors cursor-pointer whitespace-nowrap"
            >
              Sign In to Dashboard
            </button>
            <button
              type="button"
              onClick={() => navigate('setup')}
              className="px-6 py-3 text-sm font-semibold rounded-lg border border-white/25 text-white hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
            >
              Supabase Setup Guide
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
