-- ============================================================================
-- MKN WEDSHARE — Supabase Storage Buckets & Access Policies
-- Run AFTER rls_policies.sql in the Supabase SQL Editor
-- ============================================================================

-- 1. High-resolution original wedding photographs (PRIVATE — signed URLs only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'wedding-originals',
  'wedding-originals',
  FALSE,
  52428800, -- 50 MB per image
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic']
)
ON CONFLICT (id) DO NOTHING;

-- 2. Optimised gallery thumbnails (PRIVATE — signed URLs only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'wedding-thumbnails',
  'wedding-thumbnails',
  FALSE,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- 3. Watermarked previews (PRIVATE — signed URLs only)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'wedding-watermarked',
  'wedding-watermarked',
  FALSE,
  20971520, -- 20 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- 4. Company logo, favicon, and public QR poster branding (PUBLIC READ)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'company-branding',
  'company-branding',
  TRUE,
  5242880, -- 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'image/x-icon']
)
ON CONFLICT (id) DO NOTHING;

-- 5. Ephemeral guest selfies (PRIVATE — purged immediately after matching)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'guest-temporary',
  'guest-temporary',
  FALSE,
  10485760, -- 10 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- Storage RLS Policies
CREATE POLICY "company_branding_public_select"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'company-branding');

CREATE POLICY "company_branding_admin_write"
  ON storage.objects FOR ALL
  USING (bucket_id = 'company-branding' AND public.is_master_admin())
  WITH CHECK (bucket_id = 'company-branding' AND public.is_master_admin());

CREATE POLICY "wedding_buckets_admin_all"
  ON storage.objects FOR ALL
  USING (
    bucket_id IN ('wedding-originals', 'wedding-thumbnails', 'wedding-watermarked', 'guest-temporary')
    AND public.is_master_admin()
  )
  WITH CHECK (
    bucket_id IN ('wedding-originals', 'wedding-thumbnails', 'wedding-watermarked', 'guest-temporary')
    AND public.is_master_admin()
  );

-- Photographers may only access objects prefixed with their event_id folder
CREATE POLICY "wedding_buckets_photographer_scoped"
  ON storage.objects FOR ALL
  USING (
    bucket_id IN ('wedding-originals', 'wedding-thumbnails', 'wedding-watermarked')
    AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id::text = (storage.foldername(name))[1]
        AND e.photographer_id = public.current_photographer_id()
    )
  )
  WITH CHECK (
    bucket_id IN ('wedding-originals', 'wedding-thumbnails', 'wedding-watermarked')
    AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id::text = (storage.foldername(name))[1]
        AND e.photographer_id = public.current_photographer_id()
    )
  );
