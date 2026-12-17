-- ============================================================================
-- MKN WEDSHARE — Row Level Security (RLS) Policies
-- Run AFTER schema.sql in the Supabase SQL Editor
-- ============================================================================

-- Helper functions for role checks (SECURITY DEFINER avoids recursive RLS reads)
CREATE OR REPLACE FUNCTION public.is_master_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_users
    WHERE auth_user_id = auth.uid() AND is_active = TRUE
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

CREATE OR REPLACE FUNCTION public.current_photographer_id()
RETURNS UUID AS $$
  SELECT id FROM public.photographers
  WHERE auth_user_id = auth.uid() AND is_active = TRUE
  LIMIT 1;
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Enable RLS on every table
ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photographers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photo_face_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qr_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photo_downloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_provider_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_processing_jobs ENABLE ROW LEVEL SECURITY;

-- 1. company_settings: public read for branding; Admin-only write
CREATE POLICY "company_settings_public_read" ON public.company_settings
  FOR SELECT USING (TRUE);
CREATE POLICY "company_settings_admin_all" ON public.company_settings
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());

-- 2. admin_users: Master Admin read/write only
CREATE POLICY "admin_users_admin_all" ON public.admin_users
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());

-- 3. photographers: Admin full access; Photographer reads/updates own profile
CREATE POLICY "photographers_admin_all" ON public.photographers
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());
CREATE POLICY "photographers_self_read" ON public.photographers
  FOR SELECT USING (auth_user_id = auth.uid());
CREATE POLICY "photographers_self_update" ON public.photographers
  FOR UPDATE USING (auth_user_id = auth.uid()) WITH CHECK (auth_user_id = auth.uid());

-- 4. customers: Admin full access
CREATE POLICY "customers_admin_all" ON public.customers
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());

-- 5. events: Admin full access; Photographer isolated to own events
CREATE POLICY "events_admin_all" ON public.events
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());
CREATE POLICY "events_photographer_own" ON public.events
  FOR ALL
  USING (photographer_id = public.current_photographer_id())
  WITH CHECK (photographer_id = public.current_photographer_id());

-- 6. event_photos: Admin full access; Photographer strictly scoped to own events
--    Guests NEVER query event_photos directly; backend issues short-lived signed URLs only for matched photos.
CREATE POLICY "event_photos_admin_all" ON public.event_photos
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());
CREATE POLICY "event_photos_photographer_own" ON public.event_photos
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_photos.event_id
        AND e.photographer_id = public.current_photographer_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_photos.event_id
        AND e.photographer_id = public.current_photographer_id()
    )
  );

-- 7. photo_face_embeddings: Strictly backend service role & Master Admin
CREATE POLICY "embeddings_admin_read" ON public.photo_face_embeddings
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());

-- 8. qr_codes: Admin full access; Photographer manages QR codes for own events
CREATE POLICY "qr_codes_admin_all" ON public.qr_codes
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());
CREATE POLICY "qr_codes_photographer_own" ON public.qr_codes
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = qr_codes.event_id
        AND e.photographer_id = public.current_photographer_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = qr_codes.event_id
        AND e.photographer_id = public.current_photographer_id()
    )
  );

-- 9. guest_sessions: Server-managed only; Admin can inspect aggregate telemetry
CREATE POLICY "guest_sessions_admin_read" ON public.guest_sessions
  FOR SELECT USING (public.is_master_admin());

-- 10. photo_downloads: Admin full read; Photographer read own event downloads
CREATE POLICY "photo_downloads_admin_all" ON public.photo_downloads
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());
CREATE POLICY "photo_downloads_photographer_read" ON public.photo_downloads
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = photo_downloads.event_id
        AND e.photographer_id = public.current_photographer_id()
    )
  );

-- 11. subscription_plans & subscriptions
CREATE POLICY "plans_public_read" ON public.subscription_plans
  FOR SELECT USING (is_active = TRUE OR public.is_master_admin());
CREATE POLICY "plans_admin_all" ON public.subscription_plans
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());

CREATE POLICY "subscriptions_admin_all" ON public.subscriptions
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());
CREATE POLICY "subscriptions_photographer_read" ON public.subscriptions
  FOR SELECT USING (photographer_id = public.current_photographer_id());

-- 12. audit_logs, ai_provider_settings, ai_processing_jobs: Admin only
CREATE POLICY "audit_logs_admin_read" ON public.audit_logs
  FOR SELECT USING (public.is_master_admin());
CREATE POLICY "ai_settings_admin_all" ON public.ai_provider_settings
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());
CREATE POLICY "ai_jobs_admin_all" ON public.ai_processing_jobs
  FOR ALL USING (public.is_master_admin()) WITH CHECK (public.is_master_admin());
