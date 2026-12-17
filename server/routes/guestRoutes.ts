import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import JSZip from 'jszip';
import { matchGuestSelfieInEvent } from '../ai/aiService.ts';
import {
  generateGuestSessionToken,
  hashToken,
  verifyGuestSessionTokenFormat,
  writeAuditLog,
} from '../security.ts';
import { getSupabaseAdmin } from '../supabaseClient.ts';
import { DEFAULT_BRANDING } from './publicRoutes.ts';

const router = Router();

const qrValidateLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many QR validation attempts. Please wait a moment.' },
});

const selfieMatchLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many photo searches. Please wait a moment before trying again.' },
});

async function resolveGuestSession(rawToken: string | undefined) {
  if (!rawToken || !verifyGuestSessionTokenFormat(rawToken)) return null;
  const admin = getSupabaseAdmin();
  if (!admin) return null;

  const tokenHash = hashToken(rawToken);
  const { data: session } = await admin
    .from('guest_sessions')
    .select('*, events!inner(id, title, couple_names, event_date, venue, is_active, expires_at, watermark_enabled, allow_guest_downloads)')
    .eq('session_token_hash', tokenHash)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();

  return session;
}

/**
 * Step 1: Validate QR token on the server.
 * Only identifies the event & issues a scoped ephemeral guest session.
 * NEVER exposes the private event photo gallery!
 */
router.post('/validate-qr', qrValidateLimiter, async (req, res) => {
  const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!rawToken || rawToken.length < 16) {
    res.status(400).json({ error: 'Invalid or incomplete wedding QR code token.' });
    return;
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    res.status(503).json({
      error: 'Supabase backend is not yet connected. Ask the event administrator to complete platform setup.',
    });
    return;
  }

  try {
    const tokenHash = hashToken(rawToken);
    const { data: qrRow, error: qrErr } = await admin
      .from('qr_codes')
      .select('id, event_id, label, expires_at, revoked_at, scan_count')
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (qrErr || !qrRow) {
      res.status(404).json({ error: 'This wedding QR code is invalid or no longer recognized.' });
      return;
    }

    if (qrRow.revoked_at) {
      res.status(410).json({ error: 'This wedding QR code has been revoked by the organizer.' });
      return;
    }

    if (qrRow.expires_at && new Date(qrRow.expires_at) < new Date()) {
      res.status(410).json({ error: 'This wedding QR code has expired.' });
      return;
    }

    const { data: event, error: evErr } = await admin
      .from('events')
      .select('id, title, couple_names, event_date, venue, is_active, expires_at, watermark_enabled, allow_guest_downloads, photo_count, indexed_photo_count')
      .eq('id', qrRow.event_id)
      .single();

    if (evErr || !event) {
      res.status(404).json({ error: 'Wedding event not found.' });
      return;
    }

    if (!event.is_active) {
      res.status(403).json({ error: 'This wedding gallery is currently inactive.' });
      return;
    }

    if (event.expires_at && new Date(event.expires_at) < new Date()) {
      res.status(410).json({ error: 'This wedding gallery has passed its expiry date.' });
      return;
    }

    // Increment QR scan analytics
    await admin
      .from('qr_codes')
      .update({
        scan_count: (qrRow.scan_count ?? 0) + 1,
        last_scanned_at: new Date().toISOString(),
      })
      .eq('id', qrRow.id);

    // Issue ephemeral 4-hour guest session strictly bound to this event
    const { rawToken: sessionToken, tokenHash: sessionHash } = generateGuestSessionToken();
    const expiresAt = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();

    await admin.from('guest_sessions').insert({
      event_id: event.id,
      qr_code_id: qrRow.id,
      session_token_hash: sessionHash,
      expires_at: expiresAt,
    });

    const { data: brandingRow } = await admin.from('company_settings').select('*').limit(1).maybeSingle();
    const branding = brandingRow ? { ...DEFAULT_BRANDING, ...brandingRow } : DEFAULT_BRANDING;

    res.json({
      guestSessionToken: sessionToken,
      expiresAt,
      event: {
        id: event.id,
        title: event.title,
        coupleNames: event.couple_names,
        eventDate: event.event_date,
        venue: event.venue,
        watermarkEnabled: event.watermark_enabled,
        allowGuestDownloads: event.allow_guest_downloads,
        indexedPhotoCount: event.indexed_photo_count,
      },
      branding: {
        companyName: branding.company_name,
        logoUrl: branding.logo_url,
        welcomeTitle: branding.welcome_title,
        welcomeMessage: branding.welcome_message,
        primaryColor: branding.primary_color,
        secondaryColor: branding.secondary_color,
        accentColor: branding.accent_color,
        selfieRetentionMinutes: branding.guest_selfie_retention_minutes,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to validate QR code.' });
  }
});

/**
 * Step 3 & 4: Biometric AI face matching strictly within the guest's validated wedding event.
 * Requires explicit consent, purges temporary selfie according to retention policy,
 * and returns short-lived signed URLs ONLY for matched photographs.
 */
router.post('/match-selfie', selfieMatchLimiter, async (req, res) => {
  const sessionToken = req.header('x-guest-session');
  const session = await resolveGuestSession(sessionToken);
  if (!session) {
    res.status(401).json({ error: 'Your wedding QR session has expired. Please scan the wedding QR code again.' });
    return;
  }

  const { imageDataUrl, consentGranted } = req.body ?? {};
  if (!consentGranted) {
    res.status(400).json({ error: 'Explicit biometric consent is required before scanning your selfie.' });
    return;
  }

  if (typeof imageDataUrl !== 'string' || !imageDataUrl.startsWith('data:image/')) {
    res.status(400).json({ error: 'A valid selfie image is required.' });
    return;
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    res.status(503).json({ error: 'Supabase backend is not connected.' });
    return;
  }

  const matchPrefix = imageDataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
  if (!matchPrefix) {
    res.status(400).json({ error: 'Unsupported image format. Please use JPEG, PNG, or WebP.' });
    return;
  }

  const mimeType = matchPrefix[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : matchPrefix[1].toLowerCase();
  const selfieBuffer = Buffer.from(matchPrefix[2], 'base64');
  if (selfieBuffer.length > 8 * 1024 * 1024) {
    res.status(413).json({ error: 'Selfie image exceeds 8 MB limit.' });
    return;
  }

  const tempPath = `${session.event_id}/${session.id}-${Date.now()}.jpg`;
  let uploadedTemp = false;

  try {
    const { data: settingsRow } = await admin
      .from('company_settings')
      .select('guest_selfie_retention_minutes')
      .limit(1)
      .maybeSingle();
    const retentionMinutes = Number(settingsRow?.guest_selfie_retention_minutes ?? 0);

    // Temporarily store in private guest-temporary bucket during processing if retention > 0
    if (retentionMinutes > 0) {
      const { error: upErr } = await admin.storage
        .from('guest-temporary')
        .upload(tempPath, selfieBuffer, { contentType: mimeType, upsert: true });
      if (!upErr) uploadedTemp = true;
    }

    const matchOutput = await matchGuestSelfieInEvent({
      eventId: session.event_id,
      selfieBuffer,
      selfieMimeType: mimeType,
    });

    // Immediately purge temporary selfie when retention policy is 0 minutes
    if (uploadedTemp && retentionMinutes === 0) {
      await admin.storage.from('guest-temporary').remove([tempPath]);
    }

    if (matchOutput.selfieFacesDetected === 0) {
      res.status(200).json({
        noFaceInSelfie: true,
        matches: [],
        uncertainCount: 0,
        message: 'No clear face was detected in your selfie. Please center your face in good lighting and try again.',
      });
      return;
    }

    const matchedIds = matchOutput.matches.map((m) => m.photoId);
    const confidenceById = new Map(matchOutput.matches.map((m) => [m.photoId, m.confidence]));

    // Update guest session with ONLY the authorized matched photo IDs for this guest
    await admin
      .from('guest_sessions')
      .update({
        consent_granted: true,
        consent_granted_at: new Date().toISOString(),
        temp_selfie_path: retentionMinutes > 0 && uploadedTemp ? tempPath : null,
        selfie_deleted_at: retentionMinutes === 0 ? new Date().toISOString() : null,
        matched_photo_ids: matchedIds,
        match_count: matchedIds.length,
        searches_count: (session.searches_count ?? 0) + 1,
      })
      .eq('id', session.id);

    if (matchedIds.length === 0) {
      res.json({
        matches: [],
        uncertainCount: matchOutput.uncertainForReview.length,
        providerUsed: matchOutput.providerUsed,
        selfieDeletedImmediately: retentionMinutes === 0,
        message: 'No matching photos found. Try another selfie.',
      });
      return;
    }

    const { data: photoRows } = await admin
      .from('event_photos')
      .select('id, original_filename, display_title, storage_bucket, storage_path, thumbnail_path, watermarked_path, watermark_enabled, width, height, created_at')
      .eq('event_id', session.event_id)
      .in('id', matchedIds)
      .is('deleted_at', null);

    const signedPhotos = [];
    for (const p of photoRows ?? []) {
      const useWatermarked = Boolean((p.watermark_enabled || session.events?.watermark_enabled) && p.watermarked_path);
      const previewBucket = useWatermarked
        ? 'wedding-watermarked'
        : p.thumbnail_path
        ? 'wedding-thumbnails'
        : p.storage_bucket || 'wedding-originals';
      const previewPath = useWatermarked
        ? p.watermarked_path
        : p.thumbnail_path || p.storage_path;

      const hdBucket = useWatermarked ? 'wedding-watermarked' : p.storage_bucket || 'wedding-originals';
      const hdPath = useWatermarked ? p.watermarked_path : p.storage_path;

      const [previewSigned, hdSigned] = await Promise.all([
        admin.storage.from(previewBucket).createSignedUrl(previewPath, 1800),
        admin.storage.from(hdBucket).createSignedUrl(hdPath, 1800),
      ]);

      if (hdSigned.data?.signedUrl) {
        signedPhotos.push({
          id: p.id,
          title: p.display_title || p.original_filename,
          filename: p.original_filename,
          confidence: confidenceById.get(p.id) ?? 0,
          previewUrl: previewSigned.data?.signedUrl || hdSigned.data.signedUrl,
          hdUrl: hdSigned.data.signedUrl,
          watermarkEnabled: Boolean(p.watermark_enabled || session.events?.watermark_enabled),
          createdAt: p.created_at,
        });
      }
    }

    signedPhotos.sort((a, b) => b.confidence - a.confidence);

    res.json({
      matches: signedPhotos,
      total: signedPhotos.length,
      uncertainCount: matchOutput.uncertainForReview.length,
      providerUsed: matchOutput.providerUsed,
      selfieDeletedImmediately: retentionMinutes === 0,
    });
  } catch (err) {
    if (uploadedTemp) {
      await admin.storage.from('guest-temporary').remove([tempPath]).catch(() => {});
    }
    res.status(502).json({
      error: err instanceof Error ? err.message : 'AI face matching service is currently unavailable. Please try again shortly.',
    });
  }
});

router.post('/download-log', async (req, res) => {
  const session = await resolveGuestSession(req.header('x-guest-session'));
  if (!session) {
    res.status(401).json({ error: 'Invalid guest session.' });
    return;
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    res.status(503).json({ error: 'Supabase not connected.' });
    return;
  }

  const photoId = typeof req.body?.photoId === 'string' ? req.body.photoId : null;
  const allowedIds = new Set<string>(Array.isArray(session.matched_photo_ids) ? session.matched_photo_ids : []);
  if (photoId && !allowedIds.has(photoId)) {
    res.status(403).json({ error: 'Requested photograph is not in your matched gallery.' });
    return;
  }

  await admin.from('photo_downloads').insert({
    event_id: session.event_id,
    photo_id: photoId,
    guest_session_id: session.id,
    download_type: 'single',
    photo_count: 1,
  });

  res.json({ ok: true });
});

router.post('/bulk-zip', async (req, res) => {
  const session = await resolveGuestSession(req.header('x-guest-session'));
  if (!session) {
    res.status(401).json({ error: 'Invalid guest session.' });
    return;
  }
  if (session.events?.allow_guest_downloads === false) {
    res.status(403).json({ error: 'Downloads are disabled for this event.' });
    return;
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    res.status(503).json({ error: 'Supabase not connected.' });
    return;
  }

  const requestedIds: string[] = Array.isArray(req.body?.photoIds) ? req.body.photoIds : [];
  const allowedIds = new Set<string>(Array.isArray(session.matched_photo_ids) ? session.matched_photo_ids : []);
  const authorizedIds = requestedIds.filter((id) => typeof id === 'string' && allowedIds.has(id));

  if (authorizedIds.length === 0) {
    res.status(400).json({ error: 'No authorized photographs selected for download.' });
    return;
  }

  try {
    const { data: photos } = await admin
      .from('event_photos')
      .select('id, original_filename, storage_bucket, storage_path, watermarked_path, watermark_enabled')
      .eq('event_id', session.event_id)
      .in('id', authorizedIds)
      .is('deleted_at', null);

    const zip = new JSZip();
    let count = 0;

    for (const p of photos ?? []) {
      const useWatermarked = Boolean((p.watermark_enabled || session.events?.watermark_enabled) && p.watermarked_path);
      const bucket = useWatermarked ? 'wedding-watermarked' : p.storage_bucket || 'wedding-originals';
      const storagePath = useWatermarked ? p.watermarked_path : p.storage_path;
      const { data: blob } = await admin.storage.from(bucket).download(storagePath);
      if (blob) {
        const safeName = (p.original_filename || `${p.id}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
        zip.file(`${String(++count).padStart(2, '0')}_${safeName}`, Buffer.from(await blob.arrayBuffer()));
      }
    }

    if (count === 0) {
      res.status(404).json({ error: 'Unable to retrieve photographs for ZIP export.' });
      return;
    }

    await admin.from('photo_downloads').insert({
      event_id: session.event_id,
      guest_session_id: session.id,
      download_type: 'bulk_zip',
      photo_count: count,
    });

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="wedding-memories.zip"');
    res.send(zipBuffer);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build ZIP archive.' });
  }
});

/**
 * Privacy deletion request: revokes session, purges any temporary selfie, clears biometric trace.
 */
router.delete('/privacy-delete', async (req, res) => {
  const session = await resolveGuestSession(req.header('x-guest-session'));
  if (!session) {
    res.status(404).json({ error: 'No active guest session found.' });
    return;
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    res.status(503).json({ error: 'Supabase not connected.' });
    return;
  }

  if (session.temp_selfie_path) {
    await admin.storage.from('guest-temporary').remove([session.temp_selfie_path]).catch(() => {});
  }

  await admin
    .from('guest_sessions')
    .update({
      temp_selfie_path: null,
      selfie_deleted_at: new Date().toISOString(),
      matched_photo_ids: [],
      revoked_at: new Date().toISOString(),
    })
    .eq('id', session.id);

  await writeAuditLog({
    actorRole: 'guest',
    action: 'guest_privacy_deletion',
    resourceType: 'guest_sessions',
    resourceId: session.id,
    ipAddress: req.ip,
  });

  res.json({ deleted: true, message: 'Your session and any temporary biometric data have been permanently removed.' });
});

export default router;
