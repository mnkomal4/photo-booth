import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import QRCode from 'qrcode';
import {
  checkAIHealth,
  getAISettings,
  indexEventPhoto,
  listAvailableProviders,
  triggerReindex,
  updateAISettings,
} from '../ai/aiService.ts';
import type { AIProviderId } from '../ai/types.ts';
import {
  generateSecureQrToken,
  requireAdmin,
  requireAuth,
  validateExternalEndpointUrl,
  writeAuditLog,
  type AuthedRequest,
} from '../security.ts';
import { getSupabaseAdmin } from '../supabaseClient.ts';

const router = Router();
router.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 40 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'image/x-icon'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only JPEG, PNG, WebP, SVG, or ICO image files are permitted.'));
  },
});

async function assertEventAccess(req: AuthedRequest, eventId: string): Promise<{ ok: boolean; event?: Record<string, unknown> }> {
  const admin = getSupabaseAdmin();
  if (!admin) return { ok: false };
  const { data: event } = await admin.from('events').select('*').eq('id', eventId).maybeSingle();
  if (!event) return { ok: false };
  if (req.user?.role === 'master_admin') return { ok: true, event };
  if (req.user?.role === 'photographer' && event.photographer_id === req.user.profileId) {
    return { ok: true, event };
  }
  return { ok: false };
}

function getAppBaseUrl(req: AuthedRequest): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured.startsWith('http')) {
    return configured.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

// ============================================================================
// 1. ADMIN COMPANY BRANDING
// ============================================================================
router.put('/admin/branding', requireAdmin, async (req: AuthedRequest, res) => {
  const admin = getSupabaseAdmin();
  if (!admin) {
    res.status(503).json({ error: 'Supabase not connected.' });
    return;
  }

  const allowedFields = [
    'company_name',
    'tagline',
    'subtitle',
    'primary_color',
    'secondary_color',
    'accent_color',
    'contact_email',
    'contact_phone',
    'contact_address',
    'welcome_title',
    'welcome_message',
    'footer_text',
    'website_domain',
    'recovery_window_days',
    'backups_enabled',
    'guest_selfie_retention_minutes',
    'default_watermark_enabled',
  ] as const;

  const patch: Record<string, unknown> = { updated_by: req.user?.authUserId };
  for (const field of allowedFields) {
    if (req.body?.[field] !== undefined) {
      patch[field] = req.body[field];
    }
  }

  const { data: existing } = await admin.from('company_settings').select('id').limit(1).maybeSingle();
  let updated;
  if (existing?.id) {
    const { data, error } = await admin
      .from('company_settings')
      .update(patch)
      .eq('id', existing.id)
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    updated = data;
  } else {
    const { data, error } = await admin.from('company_settings').insert(patch).select('*').single();
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    updated = data;
  }

  await writeAuditLog({
    actorUserId: req.user?.authUserId,
    actorRole: 'master_admin',
    action: 'update_company_branding',
    resourceType: 'company_settings',
    resourceId: updated.id,
    details: { company_name: updated.company_name },
    ipAddress: req.ip,
  });

  res.json({ branding: updated });
});

router.post('/admin/branding/asset', requireAdmin, upload.single('file'), async (req: AuthedRequest, res) => {
  const admin = getSupabaseAdmin();
  if (!admin) {
    res.status(503).json({ error: 'Supabase not connected.' });
    return;
  }
  const file = req.file;
  const assetType = req.body?.assetType === 'favicon' ? 'favicon' : 'logo';
  if (!file) {
    res.status(400).json({ error: 'Image file is required.' });
    return;
  }

  const ext = path.extname(file.originalname || '.png').toLowerCase() || '.png';
  const storagePath = `${assetType}-${Date.now()}${ext}`;
  const { error: upErr } = await admin.storage
    .from('company-branding')
    .upload(storagePath, file.buffer, { contentType: file.mimetype, upsert: true });

  if (upErr) {
    res.status(500).json({ error: upErr.message });
    return;
  }

  const { data: pub } = admin.storage.from('company-branding').getPublicUrl(storagePath);
  const publicUrl = pub.publicUrl;

  const { data: existing } = await admin.from('company_settings').select('id').limit(1).maybeSingle();
  const colUrl = assetType === 'favicon' ? 'favicon_url' : 'logo_url';
  const colPath = assetType === 'favicon' ? 'favicon_storage_path' : 'logo_storage_path';

  if (existing?.id) {
    await admin
      .from('company_settings')
      .update({ [colUrl]: publicUrl, [colPath]: storagePath })
      .eq('id', existing.id);
  }

  res.json({ assetType, url: publicUrl, storagePath });
});

// ============================================================================
// 2. EVENTS MANAGEMENT (Admin: all | Photographer: strictly own events)
// ============================================================================
router.get('/events', async (req: AuthedRequest, res) => {
  const admin = getSupabaseAdmin();
  if (!admin) {
    res.status(503).json({ error: 'Supabase not connected.' });
    return;
  }

  let query = admin
    .from('events')
    .select('*, photographers(id, full_name, studio_name, email)')
    .order('event_date', { ascending: false });

  if (req.user?.role === 'photographer') {
    query = query.eq('photographer_id', req.user.profileId);
  }

  const { data, error } = await query;
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  res.json({ events: data ?? [] });
});

router.post('/events', async (req: AuthedRequest, res) => {
  const admin = getSupabaseAdmin();
  if (!admin) {
    res.status(503).json({ error: 'Supabase not connected.' });
    return;
  }

  if (req.user?.role === 'photographer' && !req.user.canCreateEvents) {
    res.status(403).json({ error: 'Event creation is disabled for your photographer account.' });
    return;
  }

  const { title, couple_names, event_date, venue, description, photographer_id, expires_at, watermark_enabled, watermark_text } =
    req.body ?? {};

  if (!title || !couple_names || !event_date) {
    res.status(400).json({ error: 'Event title, couple names, and event date are required.' });
    return;
  }

  const assignedPhotographerId =
    req.user?.role === 'photographer' ? req.user.profileId : photographer_id || null;

  const { data: created, error } = await admin
    .from('events')
    .insert({
      title: String(title).trim(),
      couple_names: String(couple_names).trim(),
      event_date,
      venue: venue ? String(venue).trim() : null,
      description: description ? String(description).trim() : null,
      photographer_id: assignedPhotographerId,
      created_by_admin_id: req.user?.role === 'master_admin' ? req.user.profileId : null,
      expires_at: expires_at || null,
      watermark_enabled: Boolean(watermark_enabled),
      watermark_text: watermark_text ? String(watermark_text).trim() : null,
      is_active: true,
    })
    .select('*')
    .single();

  if (error || !created) {
    res.status(400).json({ error: error?.message || 'Failed to create event.' });
    return;
  }

  // Automatically generate a unique cryptographic QR code for the new event
  const { rawToken, tokenHash, tokenPrefix } = generateSecureQrToken();
  const qrUrl = `${getAppBaseUrl(req)}/find?token=${encodeURIComponent(rawToken)}`;

  await admin.from('qr_codes').insert({
    event_id: created.id,
    label: 'Primary Event QR',
    token_hash: tokenHash,
    token_prefix: tokenPrefix,
    expires_at: expires_at || null,
    created_by: req.user?.authUserId,
  });

  await writeAuditLog({
    actorUserId: req.user?.authUserId,
    actorRole: req.user?.role || 'unknown',
    action: 'create_event',
    resourceType: 'events',
    resourceId: created.id,
    details: { title: created.title },
    ipAddress: req.ip,
  });

  res.status(201).json({
    event: created,
    initialQr: {
      url: qrUrl,
      tokenPrefix,
      pngDataUrl: await QRCode.toDataURL(qrUrl, { width: 512, margin: 2 }),
      svgString: await QRCode.toString(qrUrl, { type: 'svg', margin: 2 }),
    },
  });
});

router.patch('/events/:id', async (req: AuthedRequest, res) => {
  const access = await assertEventAccess(req, req.params.id);
  if (!access.ok) {
    res.status(403).json({ error: 'Event not found or access denied.' });
    return;
  }

  const admin = getSupabaseAdmin()!;
  const patch: Record<string, unknown> = {};
  const fields = [
    'title',
    'couple_names',
    'event_date',
    'venue',
    'description',
    'is_active',
    'expires_at',
    'watermark_enabled',
    'watermark_text',
    'allow_guest_downloads',
  ];
  for (const f of fields) {
    if (req.body?.[f] !== undefined) patch[f] = req.body[f];
  }
  if (req.user?.role === 'master_admin' && req.body?.photographer_id !== undefined) {
    patch.photographer_id = req.body.photographer_id || null;
  }

  const { data, error } = await admin.from('events').update(patch).eq('id', req.params.id).select('*').single();
  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }

  res.json({ event: data });
});

router.delete('/events/:id', async (req: AuthedRequest, res) => {
  const access = await assertEventAccess(req, req.params.id);
  if (!access.ok) {
    res.status(403).json({ error: 'Event not found or access denied.' });
    return;
  }

  const admin = getSupabaseAdmin()!;
  // Clean up all storage files belonging to this event first
  const { data: photos } = await admin
    .from('event_photos')
    .select('storage_bucket, storage_path, thumbnail_path, watermarked_path')
    .eq('event_id', req.params.id);

  const origPaths = (photos ?? []).map((p) => p.storage_path).filter(Boolean);
  const thumbPaths = (photos ?? []).map((p) => p.thumbnail_path).filter(Boolean);
  const wmPaths = (photos ?? []).map((p) => p.watermarked_path).filter(Boolean);

  if (origPaths.length) await admin.storage.from('wedding-originals').remove(origPaths);
  if (thumbPaths.length) await admin.storage.from('wedding-thumbnails').remove(thumbPaths);
  if (wmPaths.length) await admin.storage.from('wedding-watermarked').remove(wmPaths);

  const { error } = await admin.from('events').delete().eq('id', req.params.id);
  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }

  await writeAuditLog({
    actorUserId: req.user?.authUserId,
    actorRole: req.user?.role || 'unknown',
    action: 'delete_event',
    resourceType: 'events',
    resourceId: req.params.id,
    ipAddress: req.ip,
  });

  res.json({ deleted: true });
});

// ============================================================================
// 3. PHOTO MANAGEMENT (Upload, Search, Rename, Move, Replace, Delete, Recover)
// ============================================================================
router.get('/photos', async (req: AuthedRequest, res) => {
  const admin = getSupabaseAdmin();
  if (!admin) {
    res.status(503).json({ error: 'Supabase not connected.' });
    return;
  }

  const eventId = typeof req.query.eventId === 'string' ? req.query.eventId : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const aiStatus = typeof req.query.aiStatus === 'string' ? req.query.aiStatus : '';
  const includeDeleted = req.query.includeDeleted === 'true' && req.user?.role === 'master_admin';

  let allowedEventIds: string[] | null = null;
  if (req.user?.role === 'photographer') {
    const { data: myEvents } = await admin
      .from('events')
      .select('id')
      .eq('photographer_id', req.user.profileId);
    allowedEventIds = (myEvents ?? []).map((e) => e.id as string);
    if (allowedEventIds.length === 0) {
      res.json({ photos: [] });
      return;
    }
  }

  let query = admin
    .from('event_photos')
    .select('*, events(id, title, couple_names)')
    .order('created_at', { ascending: false })
    .limit(120);

  if (includeDeleted) {
    query = query.not('deleted_at', 'is', null);
  } else {
    query = query.is('deleted_at', null);
  }

  if (eventId) {
    if (allowedEventIds && !allowedEventIds.includes(eventId)) {
      res.status(403).json({ error: 'Access denied to this event gallery.' });
      return;
    }
    query = query.eq('event_id', eventId);
  } else if (allowedEventIds) {
    query = query.in('event_id', allowedEventIds);
  }

  if (aiStatus) {
    query = query.eq('ai_status', aiStatus);
  }

  if (search) {
    query = query.or(`original_filename.ilike.%${search}%,display_title.ilike.%${search}%`);
  }

  const { data: photos, error } = await query;
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  const enriched = await Promise.all(
    (photos ?? []).map(async (p) => {
      const bucket = p.thumbnail_path ? 'wedding-thumbnails' : p.storage_bucket || 'wedding-originals';
      const storagePath = p.thumbnail_path || p.storage_path;
      const { data: signed } = await admin.storage.from(bucket).createSignedUrl(storagePath, 1800);
      return {
        ...p,
        signedUrl: signed?.signedUrl ?? null,
      };
    })
  );

  res.json({ photos: enriched });
});

router.post('/events/:eventId/photos', upload.array('photos', 40), async (req: AuthedRequest, res) => {
  const access = await assertEventAccess(req, req.params.eventId);
  if (!access.ok) {
    res.status(403).json({ error: 'Event not found or upload access denied.' });
    return;
  }

  const files = (req.files as Express.Multer.File[]) || [];
  if (files.length === 0) {
    res.status(400).json({ error: 'At least one image file is required.' });
    return;
  }

  const admin = getSupabaseAdmin()!;
  const aiSettings = await getAISettings();
  const uploadedRecords = [];
  const failedFiles = [];

  for (const file of files) {
    try {
      const cleanName = (file.originalname || 'photo.jpg').replace(/[^a-zA-Z0-9._-]/g, '_');
      const uniqueName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${cleanName}`;
      const origPath = `${req.params.eventId}/${uniqueName}`;

      const { error: upErr } = await admin.storage
        .from('wedding-originals')
        .upload(origPath, file.buffer, { contentType: file.mimetype, upsert: false });

      if (upErr) throw new Error(upErr.message);

      // Store thumbnail copy for fast gallery previews
      await admin.storage
        .from('wedding-thumbnails')
        .upload(origPath, file.buffer, { contentType: file.mimetype, upsert: true });

      const { data: record, error: dbErr } = await admin
        .from('event_photos')
        .insert({
          event_id: req.params.eventId,
          uploaded_by_user_id: req.user?.authUserId,
          original_filename: file.originalname || cleanName,
          display_title: path.parse(file.originalname || cleanName).name,
          storage_bucket: 'wedding-originals',
          storage_path: origPath,
          thumbnail_path: origPath,
          mime_type: file.mimetype,
          file_size_bytes: file.size,
          watermark_enabled: Boolean(access.event?.watermark_enabled),
          ai_status: 'pending',
        })
        .select('*')
        .single();

      if (dbErr || !record) {
        await admin.storage.from('wedding-originals').remove([origPath]);
        throw new Error(dbErr?.message || 'Database insert failed');
      }

      uploadedRecords.push(record);

      // Trigger background AI face indexing
      if (aiSettings.ai_enabled && aiSettings.auto_index_on_upload) {
        void indexEventPhoto(record.id).catch(() => {
          // Recorded in event_photos + ai_processing_jobs
        });
      }
    } catch (err) {
      failedFiles.push({
        filename: file.originalname,
        error: err instanceof Error ? err.message : 'Upload failed',
      });
    }
  }

  // Update event photo counter
  const { count } = await admin
    .from('event_photos')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', req.params.eventId)
    .is('deleted_at', null);

  await admin.from('events').update({ photo_count: count ?? 0 }).eq('id', req.params.eventId);

  res.status(201).json({ uploaded: uploadedRecords, failed: failedFiles });
});

router.patch('/photos/:id', async (req: AuthedRequest, res) => {
  const admin = getSupabaseAdmin()!;
  const { data: photo } = await admin.from('event_photos').select('*').eq('id', req.params.id).maybeSingle();
  if (!photo) {
    res.status(404).json({ error: 'Photograph not found.' });
    return;
  }

  const access = await assertEventAccess(req, photo.event_id);
  if (!access.ok) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const patch: Record<string, unknown> = {};
  if (typeof req.body?.display_title === 'string') patch.display_title = req.body.display_title.trim();
  if (typeof req.body?.original_filename === 'string') patch.original_filename = req.body.original_filename.trim();
  if (typeof req.body?.watermark_enabled === 'boolean') patch.watermark_enabled = req.body.watermark_enabled;

  // Allow Master Admin to move photo between events (keeps embeddings synchronized!)
  if (req.user?.role === 'master_admin' && typeof req.body?.event_id === 'string' && req.body.event_id !== photo.event_id) {
    patch.event_id = req.body.event_id;
    await admin.from('photo_face_embeddings').update({ event_id: req.body.event_id }).eq('photo_id', photo.id);
  }

  const { data: updated, error } = await admin
    .from('event_photos')
    .update(patch)
    .eq('id', photo.id)
    .select('*')
    .single();

  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }

  res.json({ photo: updated });
});

router.put('/photos/:id/replace', upload.single('photo'), async (req: AuthedRequest, res) => {
  const admin = getSupabaseAdmin()!;
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'Replacement image file is required.' });
    return;
  }

  const { data: photo } = await admin.from('event_photos').select('*').eq('id', req.params.id).maybeSingle();
  if (!photo) {
    res.status(404).json({ error: 'Photograph not found.' });
    return;
  }

  const access = await assertEventAccess(req, photo.event_id);
  if (!access.ok) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const cleanName = (file.originalname || photo.original_filename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const newPath = `${photo.event_id}/${Date.now()}-replaced-${cleanName}`;

  const { error: upErr } = await admin.storage
    .from('wedding-originals')
    .upload(newPath, file.buffer, { contentType: file.mimetype, upsert: true });

  if (upErr) {
    res.status(500).json({ error: upErr.message });
    return;
  }

  await admin.storage
    .from('wedding-thumbnails')
    .upload(newPath, file.buffer, { contentType: file.mimetype, upsert: true });

  // Remove old files from storage
  if (photo.storage_path) await admin.storage.from(photo.storage_bucket || 'wedding-originals').remove([photo.storage_path]);
  if (photo.thumbnail_path) await admin.storage.from('wedding-thumbnails').remove([photo.thumbnail_path]);

  // Clear old face embeddings immediately
  await admin.from('photo_face_embeddings').delete().eq('photo_id', photo.id);

  const { data: updated, error } = await admin
    .from('event_photos')
    .update({
      original_filename: file.originalname || photo.original_filename,
      storage_path: newPath,
      thumbnail_path: newPath,
      mime_type: file.mimetype,
      file_size_bytes: file.size,
      ai_status: 'pending',
      ai_faces_detected: 0,
      ai_error_message: null,
    })
    .eq('id', photo.id)
    .select('*')
    .single();

  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }

  void indexEventPhoto(photo.id).catch(() => {});

  res.json({ photo: updated, reindexing: true });
});

async function deletePhotosInternal(photoIds: string[], permanent: boolean, req: AuthedRequest) {
  const admin = getSupabaseAdmin()!;
  const { data: settings } = await admin
    .from('company_settings')
    .select('backups_enabled, recovery_window_days')
    .limit(1)
    .maybeSingle();

  const useSoftDelete = !permanent && Boolean(settings?.backups_enabled) && Number(settings?.recovery_window_days ?? 30) > 0;
  const recoveryDays = Number(settings?.recovery_window_days ?? 30);

  const { data: photos } = await admin.from('event_photos').select('*').in('id', photoIds);
  const authorizedPhotos = [];

  for (const p of photos ?? []) {
    const access = await assertEventAccess(req, p.event_id);
    if (access.ok) authorizedPhotos.push(p);
  }

  if (authorizedPhotos.length === 0) return { count: 0, mode: useSoftDelete ? 'soft' : 'permanent' };

  const ids = authorizedPhotos.map((p) => p.id as string);

  // ALWAYS delete face embeddings immediately so deleted photos NEVER appear in guest searches
  await admin.from('photo_face_embeddings').delete().in('photo_id', ids);

  if (useSoftDelete) {
    const recoveryUntil = new Date(Date.now() + recoveryDays * 24 * 60 * 60 * 1000).toISOString();
    await admin
      .from('event_photos')
      .update({
        deleted_at: new Date().toISOString(),
        recovery_expires_at: recoveryUntil,
        ai_status: 'pending',
        ai_faces_detected: 0,
      })
      .in('id', ids);
  } else {
    // Hard delete: remove files from every storage bucket + remove DB rows
    const origPaths = authorizedPhotos.map((p) => p.storage_path).filter(Boolean);
    const thumbPaths = authorizedPhotos.map((p) => p.thumbnail_path).filter(Boolean);
    const wmPaths = authorizedPhotos.map((p) => p.watermarked_path).filter(Boolean);

    if (origPaths.length) await admin.storage.from('wedding-originals').remove(origPaths);
    if (thumbPaths.length) await admin.storage.from('wedding-thumbnails').remove(thumbPaths);
    if (wmPaths.length) await admin.storage.from('wedding-watermarked').remove(wmPaths);

    await admin.from('event_photos').delete().in('id', ids);
  }

  // Refresh affected event counts
  const eventIds = Array.from(new Set(authorizedPhotos.map((p) => p.event_id as string)));
  for (const eid of eventIds) {
    const [{ count: total }, { count: indexed }] = await Promise.all([
      admin.from('event_photos').select('id', { count: 'exact', head: true }).eq('event_id', eid).is('deleted_at', null),
      admin
        .from('event_photos')
        .select('id', { count: 'exact', head: true })
        .eq('event_id', eid)
        .in('ai_status', ['indexed', 'no_faces'])
        .is('deleted_at', null),
    ]);
    await admin.from('events').update({ photo_count: total ?? 0, indexed_photo_count: indexed ?? 0 }).eq('id', eid);
  }

  await writeAuditLog({
    actorUserId: req.user?.authUserId,
    actorRole: req.user?.role || 'unknown',
    action: useSoftDelete ? 'soft_delete_photos' : 'permanent_delete_photos',
    resourceType: 'event_photos',
    details: { count: ids.length },
    ipAddress: req.ip,
  });

  return { count: ids.length, mode: useSoftDelete ? 'soft' : 'permanent' };
}

router.delete('/photos/:id', async (req: AuthedRequest, res) => {
  const permanent = req.query.permanent === 'true';
  const result = await deletePhotosInternal([req.params.id], permanent, req);
  res.json(result);
});

router.post('/photos/bulk-delete', async (req: AuthedRequest, res) => {
  const photoIds = Array.isArray(req.body?.photoIds) ? (req.body.photoIds as string[]) : [];
  const permanent = Boolean(req.body?.permanent);
  if (photoIds.length === 0) {
    res.status(400).json({ error: 'photoIds array is required.' });
    return;
  }
  const result = await deletePhotosInternal(photoIds, permanent, req);
  res.json(result);
});

router.post('/photos/:id/recover', requireAdmin, async (req: AuthedRequest, res) => {
  const admin = getSupabaseAdmin()!;
  const { data: photo } = await admin
    .from('event_photos')
    .select('*')
    .eq('id', req.params.id)
    .not('deleted_at', 'is', null)
    .maybeSingle();

  if (!photo) {
    res.status(404).json({ error: 'Deleted photograph not found in recovery bin.' });
    return;
  }

  if (photo.recovery_expires_at && new Date(photo.recovery_expires_at) < new Date()) {
    res.status(410).json({ error: 'Recovery window for this photograph has expired.' });
    return;
  }

  const { data: restored, error } = await admin
    .from('event_photos')
    .update({ deleted_at: null, recovery_expires_at: null, ai_status: 'pending' })
    .eq('id', photo.id)
    .select('*')
    .single();

  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }

  void indexEventPhoto(photo.id).catch(() => {});
  res.json({ photo: restored, reindexing: true });
});

router.get('/photos/:id/download', async (req: AuthedRequest, res) => {
  const admin = getSupabaseAdmin()!;
  const { data: photo } = await admin.from('event_photos').select('*').eq('id', req.params.id).maybeSingle();
  if (!photo) {
    res.status(404).json({ error: 'Photo not found.' });
    return;
  }
  const access = await assertEventAccess(req, photo.event_id);
  if (!access.ok) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const { data: signed, error } = await admin.storage
    .from(photo.storage_bucket || 'wedding-originals')
    .createSignedUrl(photo.storage_path, 300, { download: photo.original_filename });

  if (error || !signed?.signedUrl) {
    res.status(500).json({ error: error?.message || 'Unable to generate download link.' });
    return;
  }

  res.json({ url: signed.signedUrl, filename: photo.original_filename });
});

// ============================================================================
// 4. SECURE QR CODE GENERATOR
// ============================================================================
router.get('/events/:eventId/qr-codes', async (req: AuthedRequest, res) => {
  const access = await assertEventAccess(req, req.params.eventId);
  if (!access.ok) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const admin = getSupabaseAdmin()!;
  const { data, error } = await admin
    .from('qr_codes')
    .select('id, event_id, label, token_prefix, poster_theme, custom_headline, expires_at, revoked_at, scan_count, last_scanned_at, created_at')
    .eq('event_id', req.params.eventId)
    .order('created_at', { ascending: false });

  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  res.json({ qrCodes: data ?? [] });
});

router.post('/events/:eventId/qr-codes', async (req: AuthedRequest, res) => {
  const access = await assertEventAccess(req, req.params.eventId);
  if (!access.ok) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  if (req.user?.role === 'photographer' && !req.user.canGenerateQr) {
    res.status(403).json({ error: 'QR generation is disabled for your photographer account.' });
    return;
  }

  const admin = getSupabaseAdmin()!;
  const { label, expires_at, poster_theme, custom_headline, revoke_previous } = req.body ?? {};

  if (revoke_previous) {
    await admin
      .from('qr_codes')
      .update({ revoked_at: new Date().toISOString() })
      .eq('event_id', req.params.eventId)
      .is('revoked_at', null);
  }

  const { rawToken, tokenHash, tokenPrefix } = generateSecureQrToken();
  const qrUrl = `${getAppBaseUrl(req)}/find?token=${encodeURIComponent(rawToken)}`;

  const { data: created, error } = await admin
    .from('qr_codes')
    .insert({
      event_id: req.params.eventId,
      label: typeof label === 'string' && label.trim() ? label.trim() : 'Wedding Guest QR',
      token_hash: tokenHash,
      token_prefix: tokenPrefix,
      poster_theme: typeof poster_theme === 'string' ? poster_theme : 'champagne_editorial',
      custom_headline: typeof custom_headline === 'string' ? custom_headline.trim() : null,
      expires_at: expires_at || null,
      created_by: req.user?.authUserId,
    })
    .select('id, event_id, label, token_prefix, poster_theme, custom_headline, expires_at, revoked_at, scan_count, created_at')
    .single();

  if (error || !created) {
    res.status(400).json({ error: error?.message || 'Failed to generate QR code.' });
    return;
  }

  const [pngDataUrl, svgString] = await Promise.all([
    QRCode.toDataURL(qrUrl, { width: 800, margin: 2, color: { dark: '#0D1526', light: '#FFFFFF' } }),
    QRCode.toString(qrUrl, { type: 'svg', margin: 2, color: { dark: '#0D1526', light: '#FFFFFF' } }),
  ]);

  await writeAuditLog({
    actorUserId: req.user?.authUserId,
    actorRole: req.user?.role || 'unknown',
    action: 'generate_qr_code',
    resourceType: 'qr_codes',
    resourceId: created.id,
    details: { event_id: req.params.eventId, revoke_previous: Boolean(revoke_previous) },
    ipAddress: req.ip,
  });

  res.status(201).json({
    qrCode: created,
    qrUrl,
    pngDataUrl,
    svgString,
  });
});

router.post('/qr-codes/:id/revoke', async (req: AuthedRequest, res) => {
  const admin = getSupabaseAdmin()!;
  const { data: qr } = await admin.from('qr_codes').select('id, event_id').eq('id', req.params.id).maybeSingle();
  if (!qr) {
    res.status(404).json({ error: 'QR code not found.' });
    return;
  }

  const access = await assertEventAccess(req, qr.event_id);
  if (!access.ok) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  await admin.from('qr_codes').update({ revoked_at: new Date().toISOString() }).eq('id', qr.id);
  res.json({ revoked: true });
});

// ============================================================================
// 5. ADMIN REPLACEABLE AI ENGINE SETTINGS & MONITORING
// ============================================================================
router.get('/admin/ai/settings', requireAdmin, async (_req, res) => {
  const admin = getSupabaseAdmin()!;
  const [settings, jobsRes, statsRes] = await Promise.all([
    getAISettings(),
    admin
      .from('ai_processing_jobs')
      .select('*, event_photos(original_filename), events(title)')
      .order('created_at', { ascending: false })
      .limit(40),
    admin.from('event_photos').select('ai_status').is('deleted_at', null),
  ]);

  const counts = { indexed: 0, pending: 0, processing: 0, failed: 0, no_faces: 0 };
  for (const row of statsRes.data ?? []) {
    const key = row.ai_status as keyof typeof counts;
    if (key in counts) counts[key]++;
  }

  res.json({
    settings,
    providers: listAvailableProviders(),
    stats: counts,
    recentJobs: jobsRes.data ?? [],
    secretsConfigured: {
      gemini_vision: Boolean(process.env.GEMINI_API_KEY?.trim()),
      custom_http: Boolean(process.env.AI_CUSTOM_API_KEY?.trim() || settings.custom_endpoint_url),
      aws_rekognition_gateway: Boolean(process.env.AI_REKOGNITION_API_KEY?.trim() || settings.rekognition_endpoint_url),
    },
  });
});

router.put('/admin/ai/settings', requireAdmin, async (req: AuthedRequest, res) => {
  try {
    if (typeof req.body?.custom_endpoint_url === 'string' && req.body.custom_endpoint_url.trim()) {
      const v = validateExternalEndpointUrl(req.body.custom_endpoint_url);
      if (!v.valid) {
        res.status(400).json({ error: v.reason });
        return;
      }
    }
    if (typeof req.body?.rekognition_endpoint_url === 'string' && req.body.rekognition_endpoint_url.trim()) {
      const v = validateExternalEndpointUrl(req.body.rekognition_endpoint_url);
      if (!v.valid) {
        res.status(400).json({ error: v.reason });
        return;
      }
    }

    const updated = await updateAISettings(req.body ?? {}, req.user?.authUserId);
    await writeAuditLog({
      actorUserId: req.user?.authUserId,
      actorRole: 'master_admin',
      action: 'update_ai_settings',
      resourceType: 'ai_provider_settings',
      details: { active_provider: updated.active_provider, ai_enabled: updated.ai_enabled },
      ipAddress: req.ip,
    });
    res.json({ settings: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save AI settings.' });
  }
});

router.post('/admin/ai/test', requireAdmin, async (req, res) => {
  const providerId = req.body?.providerId as AIProviderId | undefined;
  const health = await checkAIHealth(providerId);
  res.json({ health });
});

router.post('/admin/ai/reindex', requireAdmin, async (req: AuthedRequest, res) => {
  try {
    const eventId = typeof req.body?.eventId === 'string' && req.body.eventId ? req.body.eventId : undefined;
    const result = await triggerReindex(eventId);
    await writeAuditLog({
      actorUserId: req.user?.authUserId,
      actorRole: 'master_admin',
      action: 'trigger_ai_reindex',
      resourceType: 'event_photos',
      resourceId: eventId,
      details: result,
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Re-index failed.' });
  }
});

router.post('/admin/ai/retry-photo/:photoId', requireAdmin, async (req, res) => {
  try {
    const result = await indexEventPhoto(req.params.photoId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Retry failed.' });
  }
});

// ============================================================================
// 6. ADMIN PHOTOGRAPHERS, SUBSCRIPTIONS, ANALYTICS & REPORTS
// ============================================================================
router.get('/admin/photographers', requireAdmin, async (_req, res) => {
  const admin = getSupabaseAdmin()!;
  const { data, error } = await admin.from('photographers').select('*').order('created_at', { ascending: false });
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }
  res.json({ photographers: data ?? [] });
});

router.patch('/admin/photographers/:id', requireAdmin, async (req, res) => {
  const admin = getSupabaseAdmin()!;
  const patch: Record<string, unknown> = {};
  for (const field of ['is_active', 'can_create_events', 'can_generate_qr', 'storage_quota_bytes', 'max_events']) {
    if (req.body?.[field] !== undefined) patch[field] = req.body[field];
  }
  const { data, error } = await admin.from('photographers').update(patch).eq('id', req.params.id).select('*').single();
  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }
  res.json({ photographer: data });
});

router.get('/admin/subscriptions', requireAdmin, async (_req, res) => {
  const admin = getSupabaseAdmin()!;
  const [plansRes, subsRes] = await Promise.all([
    admin.from('subscription_plans').select('*').order('monthly_price_cents', { ascending: true }),
    admin
      .from('subscriptions')
      .select('*, photographers(full_name, studio_name, email)')
      .order('created_at', { ascending: false }),
  ]);
  res.json({ plans: plansRes.data ?? [], subscriptions: subsRes.data ?? [] });
});

router.post('/admin/plans', requireAdmin, async (req, res) => {
  const admin = getSupabaseAdmin()!;
  const { name, description, monthly_price_cents, yearly_price_cents, storage_limit_gb, event_limit, photographer_limit } =
    req.body ?? {};
  if (!name) {
    res.status(400).json({ error: 'Package name is required.' });
    return;
  }
  const slug = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const { data, error } = await admin
    .from('subscription_plans')
    .insert({
      name: String(name).trim(),
      slug: `${slug}-${Date.now().toString(36)}`,
      description: description || null,
      monthly_price_cents: Number(monthly_price_cents) || 0,
      yearly_price_cents: Number(yearly_price_cents) || 0,
      storage_limit_gb: Number(storage_limit_gb) || 50,
      event_limit: Number(event_limit) || 10,
      photographer_limit: Number(photographer_limit) || 1,
      is_active: true,
    })
    .select('*')
    .single();
  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }
  res.status(201).json({ plan: data });
});

router.patch('/admin/plans/:id', requireAdmin, async (req, res) => {
  const admin = getSupabaseAdmin()!;
  const patch: Record<string, unknown> = {};
  for (const f of ['name', 'description', 'monthly_price_cents', 'yearly_price_cents', 'storage_limit_gb', 'event_limit', 'photographer_limit', 'is_active']) {
    if (req.body?.[f] !== undefined) patch[f] = req.body[f];
  }
  const { data, error } = await admin.from('subscription_plans').update(patch).eq('id', req.params.id).select('*').single();
  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }
  res.json({ plan: data });
});

router.patch('/admin/subscriptions/:id', requireAdmin, async (req, res) => {
  const admin = getSupabaseAdmin()!;
  const patch: Record<string, unknown> = {};
  for (const f of ['status', 'billing_cycle', 'amount_cents']) {
    if (req.body?.[f] !== undefined) patch[f] = req.body[f];
  }
  const { data, error } = await admin.from('subscriptions').update(patch).eq('id', req.params.id).select('*').single();
  if (error) {
    res.status(400).json({ error: error.message });
    return;
  }
  res.json({ subscription: data });
});

router.get('/admin/analytics', requireAdmin, async (req, res) => {
  const admin = getSupabaseAdmin()!;
  const days = Math.min(365, Math.max(7, Number(req.query.days) || 30));
  const sinceIso = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const [eventsRes, photographersRes, photosRes, qrRes, sessionsRes, downloadsRes] = await Promise.all([
    admin.from('events').select('id, created_at', { count: 'exact' }),
    admin.from('photographers').select('id', { count: 'exact' }),
    admin.from('event_photos').select('id, ai_status, file_size_bytes, created_at').is('deleted_at', null),
    admin.from('qr_codes').select('scan_count'),
    admin.from('guest_sessions').select('id, searches_count, created_at').gte('created_at', sinceIso),
    admin.from('photo_downloads').select('id, photo_count, created_at').gte('created_at', sinceIso),
  ]);

  const photos = photosRes.data ?? [];
  const totalStorageBytes = photos.reduce((sum, p) => sum + Number(p.file_size_bytes || 0), 0);
  const indexedPhotos = photos.filter((p) => p.ai_status === 'indexed' || p.ai_status === 'no_faces').length;
  const failedPhotos = photos.filter((p) => p.ai_status === 'failed').length;
  const totalQrScans = (qrRes.data ?? []).reduce((sum, q) => sum + Number(q.scan_count || 0), 0);
  const sessions = sessionsRes.data ?? [];
  const totalSearches = sessions.reduce((sum, s) => sum + Number(s.searches_count || 0), 0);
  const downloads = downloadsRes.data ?? [];
  const totalDownloads = downloads.reduce((sum, d) => sum + Number(d.photo_count || 0), 0);

  // Build daily activity series for chart
  const bucketMap = new Map<string, { date: string; sessions: number; downloads: number; uploads: number }>();
  for (let i = Math.min(days, 14) - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    bucketMap.set(d, { date: d.slice(5), sessions: 0, downloads: 0, uploads: 0 });
  }
  for (const s of sessions) {
    const k = String(s.created_at).slice(0, 10);
    const b = bucketMap.get(k);
    if (b) b.sessions += 1;
  }
  for (const d of downloads) {
    const k = String(d.created_at).slice(0, 10);
    const b = bucketMap.get(k);
    if (b) b.downloads += Number(d.photo_count || 1);
  }
  for (const p of photos) {
    const k = String(p.created_at).slice(0, 10);
    const b = bucketMap.get(k);
    if (b) b.uploads += 1;
  }

  res.json({
    summary: {
      totalEvents: eventsRes.count ?? 0,
      totalPhotographers: photographersRes.count ?? 0,
      totalPhotos: photos.length,
      indexedPhotos,
      aiFailures: failedPhotos,
      totalQrScans,
      totalGuestSessions: sessions.length,
      totalMatchingSearches: totalSearches,
      totalPhotoDownloads: totalDownloads,
      storageUsageBytes: totalStorageBytes,
    },
    series: Array.from(bucketMap.values()),
  });
});

router.get('/events/:eventId/report', async (req: AuthedRequest, res) => {
  const access = await assertEventAccess(req, req.params.eventId);
  if (!access.ok) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }

  const admin = getSupabaseAdmin()!;
  const [photosRes, qrRes, sessionsRes, downloadsRes] = await Promise.all([
    admin.from('event_photos').select('id, ai_status, file_size_bytes, ai_faces_detected').eq('event_id', req.params.eventId).is('deleted_at', null),
    admin.from('qr_codes').select('label, scan_count, revoked_at, created_at').eq('event_id', req.params.eventId),
    admin.from('guest_sessions').select('id, searches_count, match_count, created_at').eq('event_id', req.params.eventId),
    admin.from('photo_downloads').select('id, download_type, photo_count, created_at').eq('event_id', req.params.eventId),
  ]);

  res.json({
    generatedAt: new Date().toISOString(),
    event: access.event,
    photosCount: (photosRes.data ?? []).length,
    indexedCount: (photosRes.data ?? []).filter((p) => p.ai_status === 'indexed' || p.ai_status === 'no_faces').length,
    qrScans: (qrRes.data ?? []).reduce((s, q) => s + Number(q.scan_count || 0), 0),
    guestSessions: (sessionsRes.data ?? []).length,
    downloads: (downloadsRes.data ?? []).reduce((s, d) => s + Number(d.photo_count || 0), 0),
    qrCodes: qrRes.data ?? [],
  });
});

router.get('/admin/audit-logs', requireAdmin, async (_req, res) => {
  const admin = getSupabaseAdmin()!;
  const { data } = await admin.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(60);
  res.json({ logs: data ?? [] });
});

export default router;
