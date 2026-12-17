-- ============================================================================
-- MKN WEDSHARE — Complete Supabase PostgreSQL Schema
-- Run this script in the Supabase SQL Editor before applying rls_policies.sql
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Optional pgvector extension (enable if using vector-based external AI engine)
CREATE EXTENSION IF NOT EXISTS "vector";

-- Helper trigger function for updated_at timestamps
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ----------------------------------------------------------------------------
-- 1. company_settings (Single-row platform branding & operational config)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.company_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name TEXT NOT NULL DEFAULT 'MKN WEDSHARE',
  tagline TEXT NOT NULL DEFAULT 'Every Wedding Moment. Found in Seconds.',
  subtitle TEXT NOT NULL DEFAULT 'Scan. Smile. Discover Your Memories.',
  logo_url TEXT,
  logo_storage_path TEXT,
  favicon_url TEXT,
  favicon_storage_path TEXT,
  primary_color TEXT NOT NULL DEFAULT '#0D1526',
  secondary_color TEXT NOT NULL DEFAULT '#C9A97E',
  accent_color TEXT NOT NULL DEFAULT '#7C6BA6',
  contact_email TEXT NOT NULL DEFAULT 'concierge@mknwedshare.com',
  contact_phone TEXT NOT NULL DEFAULT '+1 (555) 234-8900',
  contact_address TEXT NOT NULL DEFAULT '100 Gallery Row, Suite 400',
  welcome_title TEXT NOT NULL DEFAULT 'Find Your Wedding Memories',
  welcome_message TEXT NOT NULL DEFAULT 'Allow camera access to take your selfie and find your photographs.',
  footer_text TEXT NOT NULL DEFAULT 'Crafted for timeless wedding photography studios and their guests.',
  website_domain TEXT,
  recovery_window_days INTEGER NOT NULL DEFAULT 30 CHECK (recovery_window_days >= 0 AND recovery_window_days <= 365),
  backups_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  guest_selfie_retention_minutes INTEGER NOT NULL DEFAULT 0 CHECK (guest_selfie_retention_minutes >= 0 AND guest_selfie_retention_minutes <= 1440),
  default_watermark_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_company_settings_updated_at
  BEFORE UPDATE ON public.company_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Insert default company settings row if empty
INSERT INTO public.company_settings (company_name)
SELECT 'MKN WEDSHARE'
WHERE NOT EXISTS (SELECT 1 FROM public.company_settings);

-- ----------------------------------------------------------------------------
-- 2. admin_users (Master Administrators linked to Supabase auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'master_admin' CHECK (role IN ('master_admin', 'support_admin')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_users_auth ON public.admin_users(auth_user_id);

-- ----------------------------------------------------------------------------
-- 3. photographers (Partner studios & wedding photographers)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.photographers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  studio_name TEXT NOT NULL,
  phone TEXT,
  avatar_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  can_create_events BOOLEAN NOT NULL DEFAULT TRUE,
  can_generate_qr BOOLEAN NOT NULL DEFAULT TRUE,
  storage_quota_bytes BIGINT NOT NULL DEFAULT 53687091200, -- 50 GB default
  storage_used_bytes BIGINT NOT NULL DEFAULT 0,
  max_events INTEGER NOT NULL DEFAULT 25,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_photographers_auth ON public.photographers(auth_user_id);

-- ----------------------------------------------------------------------------
-- 4. customers (Couples / Wedding Clients)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  partner_name TEXT,
  email TEXT,
  phone TEXT,
  notes TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 5. events (Wedding Events / Galleries)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  couple_names TEXT NOT NULL,
  event_date DATE NOT NULL,
  venue TEXT,
  description TEXT,
  cover_photo_path TEXT,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  photographer_id UUID REFERENCES public.photographers(id) ON DELETE SET NULL,
  created_by_admin_id UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  watermark_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  watermark_text TEXT,
  allow_guest_downloads BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  photo_count INTEGER NOT NULL DEFAULT 0,
  indexed_photo_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_photographer ON public.events(photographer_id);
CREATE INDEX IF NOT EXISTS idx_events_active_date ON public.events(is_active, event_date DESC);

CREATE TRIGGER trg_events_updated_at
  BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. event_photos (High-res photos synced with Supabase Storage)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.event_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  uploaded_by_user_id UUID,
  original_filename TEXT NOT NULL,
  display_title TEXT,
  storage_bucket TEXT NOT NULL DEFAULT 'wedding-originals',
  storage_path TEXT NOT NULL,
  thumbnail_path TEXT,
  watermarked_path TEXT,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  file_size_bytes BIGINT NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  watermark_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ai_status TEXT NOT NULL DEFAULT 'pending' CHECK (ai_status IN ('pending', 'processing', 'indexed', 'failed', 'no_faces')),
  ai_provider_used TEXT,
  ai_faces_detected INTEGER NOT NULL DEFAULT 0,
  ai_error_message TEXT,
  ai_indexed_at TIMESTAMPTZ,
  exif_metadata JSONB DEFAULT '{}'::jsonb,
  deleted_at TIMESTAMPTZ,
  recovery_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_event_photos_event ON public.event_photos(event_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_event_photos_ai_status ON public.event_photos(ai_status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_event_photos_deleted ON public.event_photos(deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TRIGGER trg_event_photos_updated_at
  BEFORE UPDATE ON public.event_photos
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. photo_face_embeddings (Biometric face index scoped per event & photo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.photo_face_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  photo_id UUID NOT NULL REFERENCES public.event_photos(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  face_index INTEGER NOT NULL DEFAULT 0,
  bounding_box JSONB NOT NULL DEFAULT '{}'::jsonb,
  embedding_vector DOUBLE PRECISION[],
  descriptor_summary TEXT,
  quality_score REAL DEFAULT 0.0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_face_embeddings_event ON public.photo_face_embeddings(event_id);
CREATE INDEX IF NOT EXISTS idx_face_embeddings_photo ON public.photo_face_embeddings(photo_id);
CREATE INDEX IF NOT EXISTS idx_face_embeddings_provider ON public.photo_face_embeddings(provider_id);

-- ----------------------------------------------------------------------------
-- 8. qr_codes (Cryptographically random QR access tokens — ONLY hashes stored)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.qr_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT 'Main Event QR',
  token_hash TEXT UNIQUE NOT NULL,
  token_prefix TEXT NOT NULL,
  poster_theme TEXT NOT NULL DEFAULT 'champagne_editorial',
  custom_headline TEXT,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  scan_count INTEGER NOT NULL DEFAULT 0,
  last_scanned_at TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_qr_codes_hash ON public.qr_codes(token_hash);
CREATE INDEX IF NOT EXISTS idx_qr_codes_event ON public.qr_codes(event_id);

-- ----------------------------------------------------------------------------
-- 9. guest_sessions (Privacy-preserving ephemeral guest discovery sessions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.guest_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  qr_code_id UUID REFERENCES public.qr_codes(id) ON DELETE SET NULL,
  session_token_hash TEXT UNIQUE NOT NULL,
  consent_granted BOOLEAN NOT NULL DEFAULT FALSE,
  consent_granted_at TIMESTAMPTZ,
  temp_selfie_path TEXT,
  selfie_deleted_at TIMESTAMPTZ,
  matched_photo_ids UUID[] DEFAULT '{}',
  match_count INTEGER NOT NULL DEFAULT 0,
  searches_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_guest_sessions_event ON public.guest_sessions(event_id);
CREATE INDEX IF NOT EXISTS idx_guest_sessions_token ON public.guest_sessions(session_token_hash);

-- ----------------------------------------------------------------------------
-- 10. photo_downloads (Guest & Admin download telemetry)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.photo_downloads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  photo_id UUID REFERENCES public.event_photos(id) ON DELETE SET NULL,
  guest_session_id UUID REFERENCES public.guest_sessions(id) ON DELETE SET NULL,
  download_type TEXT NOT NULL DEFAULT 'single' CHECK (download_type IN ('single', 'bulk_zip', 'admin_original')),
  photo_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_photo_downloads_event ON public.photo_downloads(event_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 11. subscription_plans & subscriptions (Commercial SaaS billing model)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT,
  monthly_price_cents INTEGER NOT NULL DEFAULT 0,
  yearly_price_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  storage_limit_gb INTEGER NOT NULL DEFAULT 50,
  event_limit INTEGER NOT NULL DEFAULT 10,
  photographer_limit INTEGER NOT NULL DEFAULT 1,
  ai_indexing_included BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  photographer_id UUID NOT NULL REFERENCES public.photographers(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES public.subscription_plans(id) ON DELETE SET NULL,
  plan_name TEXT NOT NULL,
  billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'yearly')),
  amount_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trialing', 'past_due', 'cancelled', 'inactive')),
  payment_gateway TEXT DEFAULT 'stripe_ready',
  external_subscription_id TEXT,
  current_period_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  current_period_end TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_photographer ON public.subscriptions(photographer_id);

-- ----------------------------------------------------------------------------
-- 12. audit_logs (Immutable administrative & security audit trail)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID,
  actor_role TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  details JSONB DEFAULT '{}'::jsonb,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);

-- ----------------------------------------------------------------------------
-- 13. ai_provider_settings & ai_processing_jobs (Replaceable AI Engine)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_provider_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  active_provider TEXT NOT NULL DEFAULT 'gemini_vision' CHECK (active_provider IN ('gemini_vision', 'custom_http', 'aws_rekognition_gateway')),
  ai_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  confidence_threshold REAL NOT NULL DEFAULT 0.72 CHECK (confidence_threshold >= 0.40 AND confidence_threshold <= 0.98),
  review_threshold REAL NOT NULL DEFAULT 0.58 CHECK (review_threshold >= 0.30 AND review_threshold <= 0.90),
  custom_endpoint_url TEXT,
  rekognition_endpoint_url TEXT,
  max_faces_per_photo INTEGER NOT NULL DEFAULT 30,
  auto_index_on_upload BOOLEAN NOT NULL DEFAULT TRUE,
  last_health_check_at TIMESTAMPTZ,
  last_health_status TEXT,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.ai_provider_settings (active_provider)
SELECT 'gemini_vision'
WHERE NOT EXISTS (SELECT 1 FROM public.ai_provider_settings);

CREATE TABLE IF NOT EXISTS public.ai_processing_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID REFERENCES public.events(id) ON DELETE CASCADE,
  photo_id UUID REFERENCES public.event_photos(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  job_type TEXT NOT NULL DEFAULT 'index_photo' CHECK (job_type IN ('index_photo', 'reindex_event', 'reindex_all')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_jobs_status ON public.ai_processing_jobs(status, created_at DESC);
