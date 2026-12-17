import { getSupabaseAdmin } from '../supabaseClient.ts';
import { AwsRekognitionGatewayProvider } from './providers/awsRekognitionProvider.ts';
import { CustomHttpFaceProvider } from './providers/customHttpProvider.ts';
import { GeminiVisionFaceProvider } from './providers/geminiVisionProvider.ts';
import type {
  AIHealthStatus,
  AIProviderId,
  AIProviderSettings,
  CandidatePhotoForMatching,
  FaceMatchResult,
  FaceRecognitionProvider,
} from './types.ts';

const PROVIDERS: Record<AIProviderId, FaceRecognitionProvider> = {
  gemini_vision: new GeminiVisionFaceProvider(),
  custom_http: new CustomHttpFaceProvider(),
  aws_rekognition_gateway: new AwsRekognitionGatewayProvider(),
};

const DEFAULT_SETTINGS: AIProviderSettings = {
  active_provider: (process.env.AI_PROVIDER as AIProviderId) || 'gemini_vision',
  ai_enabled: true,
  confidence_threshold: Number(process.env.AI_DEFAULT_THRESHOLD || '0.72'),
  review_threshold: 0.58,
  custom_endpoint_url: process.env.AI_CUSTOM_ENDPOINT || null,
  rekognition_endpoint_url: process.env.AI_REKOGNITION_ENDPOINT || null,
  max_faces_per_photo: 30,
  auto_index_on_upload: true,
  last_health_check_at: null,
  last_health_status: null,
};

export function listAvailableProviders() {
  return Object.values(PROVIDERS).map((p) => ({
    id: p.id,
    name: p.name,
  }));
}

export async function getAISettings(): Promise<AIProviderSettings> {
  const admin = getSupabaseAdmin();
  if (!admin) return { ...DEFAULT_SETTINGS };

  const { data } = await admin.from('ai_provider_settings').select('*').limit(1).maybeSingle();
  if (!data) return { ...DEFAULT_SETTINGS };

  return {
    active_provider: (data.active_provider as AIProviderId) || 'gemini_vision',
    ai_enabled: Boolean(data.ai_enabled),
    confidence_threshold: Number(data.confidence_threshold ?? 0.72),
    review_threshold: Number(data.review_threshold ?? 0.58),
    custom_endpoint_url: data.custom_endpoint_url ?? null,
    rekognition_endpoint_url: data.rekognition_endpoint_url ?? null,
    max_faces_per_photo: Number(data.max_faces_per_photo ?? 30),
    auto_index_on_upload: Boolean(data.auto_index_on_upload ?? true),
    last_health_check_at: data.last_health_check_at ?? null,
    last_health_status: data.last_health_status ?? null,
  };
}

export async function updateAISettings(
  patch: Partial<AIProviderSettings>,
  updatedByUserId?: string
): Promise<AIProviderSettings> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new Error('Supabase must be connected to persist AI provider settings.');
  }

  const { data: existing } = await admin.from('ai_provider_settings').select('id').limit(1).maybeSingle();
  const payload = {
    ...(patch.active_provider ? { active_provider: patch.active_provider } : {}),
    ...(typeof patch.ai_enabled === 'boolean' ? { ai_enabled: patch.ai_enabled } : {}),
    ...(typeof patch.confidence_threshold === 'number'
      ? { confidence_threshold: Math.max(0.4, Math.min(0.98, patch.confidence_threshold)) }
      : {}),
    ...(typeof patch.review_threshold === 'number'
      ? { review_threshold: Math.max(0.3, Math.min(0.9, patch.review_threshold)) }
      : {}),
    ...(patch.custom_endpoint_url !== undefined ? { custom_endpoint_url: patch.custom_endpoint_url || null } : {}),
    ...(patch.rekognition_endpoint_url !== undefined
      ? { rekognition_endpoint_url: patch.rekognition_endpoint_url || null }
      : {}),
    ...(typeof patch.max_faces_per_photo === 'number' ? { max_faces_per_photo: patch.max_faces_per_photo } : {}),
    ...(typeof patch.auto_index_on_upload === 'boolean'
      ? { auto_index_on_upload: patch.auto_index_on_upload }
      : {}),
    updated_by: updatedByUserId ?? null,
    updated_at: new Date().toISOString(),
  };

  if (existing?.id) {
    await admin.from('ai_provider_settings').update(payload).eq('id', existing.id);
  } else {
    await admin.from('ai_provider_settings').insert(payload);
  }

  return getAISettings();
}

export async function checkAIHealth(overrideProvider?: AIProviderId): Promise<AIHealthStatus> {
  const settings = await getAISettings();
  const providerId = overrideProvider || settings.active_provider;
  const provider = PROVIDERS[providerId] ?? PROVIDERS.gemini_vision;
  const result = await provider.healthCheck(settings);

  const admin = getSupabaseAdmin();
  if (admin && !overrideProvider) {
    const { data: row } = await admin.from('ai_provider_settings').select('id').limit(1).maybeSingle();
    if (row?.id) {
      await admin
        .from('ai_provider_settings')
        .update({
          last_health_check_at: result.checkedAt,
          last_health_status: result.available ? 'healthy' : 'unavailable',
        })
        .eq('id', row.id);
    }
  }

  return result;
}

/**
 * Indexes faces in a single uploaded event photograph using the active modular AI provider.
 */
export async function indexEventPhoto(photoId: string): Promise<{
  photoId: string;
  facesDetected: number;
  status: string;
}> {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Supabase is not connected.');

  const settings = await getAISettings();
  if (!settings.ai_enabled) {
    throw new Error('AI face indexing is currently disabled in Admin AI Settings.');
  }

  const provider = PROVIDERS[settings.active_provider] ?? PROVIDERS.gemini_vision;

  const { data: photo, error: photoErr } = await admin
    .from('event_photos')
    .select('*')
    .eq('id', photoId)
    .is('deleted_at', null)
    .single();

  if (photoErr || !photo) {
    throw new Error('Photograph not found or deleted.');
  }

  // Record processing job
  const { data: job } = await admin
    .from('ai_processing_jobs')
    .insert({
      event_id: photo.event_id,
      photo_id: photo.id,
      provider_id: provider.id,
      job_type: 'index_photo',
      status: 'processing',
      attempts: 1,
      started_at: new Date().toISOString(),
    })
    .select('id')
    .single();

  await admin
    .from('event_photos')
    .update({ ai_status: 'processing', ai_error_message: null })
    .eq('id', photoId);

  try {
    const { data: blob, error: dlErr } = await admin.storage
      .from(photo.storage_bucket || 'wedding-originals')
      .download(photo.storage_path);

    if (dlErr || !blob) {
      throw new Error(`Could not retrieve stored photo: ${dlErr?.message || 'missing file'}`);
    }

    const buffer = Buffer.from(await blob.arrayBuffer());
    const detectedFaces = await provider.detectAndEmbedFaces(buffer, photo.mime_type || 'image/jpeg', settings);

    // Replace stale embeddings for this photo
    await admin.from('photo_face_embeddings').delete().eq('photo_id', photo.id);

    if (detectedFaces.length > 0) {
      await admin.from('photo_face_embeddings').insert(
        detectedFaces.map((face) => ({
          photo_id: photo.id,
          event_id: photo.event_id,
          provider_id: provider.id,
          face_index: face.faceIndex,
          bounding_box: face.boundingBox,
          embedding_vector: face.embeddingVector ?? null,
          descriptor_summary: face.descriptorSummary ?? null,
          quality_score: face.qualityScore,
        }))
      );
    }

    const nextStatus = detectedFaces.length > 0 ? 'indexed' : 'no_faces';

    await admin
      .from('event_photos')
      .update({
        ai_status: nextStatus,
        ai_faces_detected: detectedFaces.length,
        ai_provider_used: provider.id,
        ai_indexed_at: new Date().toISOString(),
        ai_error_message: null,
      })
      .eq('id', photo.id);

    if (job?.id) {
      await admin
        .from('ai_processing_jobs')
        .update({ status: 'completed', completed_at: new Date().toISOString() })
        .eq('id', job.id);
    }

    // Refresh event indexed counter
    const { count: indexedCount } = await admin
      .from('event_photos')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', photo.event_id)
      .in('ai_status', ['indexed', 'no_faces'])
      .is('deleted_at', null);

    await admin
      .from('events')
      .update({ indexed_photo_count: indexedCount ?? 0 })
      .eq('id', photo.event_id);

    return { photoId: photo.id, facesDetected: detectedFaces.length, status: nextStatus };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Face indexing failed';
    await admin
      .from('event_photos')
      .update({ ai_status: 'failed', ai_error_message: message })
      .eq('id', photo.id);

    if (job?.id) {
      await admin
        .from('ai_processing_jobs')
        .update({ status: 'failed', error_message: message, completed_at: new Date().toISOString() })
        .eq('id', job.id);
    }
    throw err;
  }
}

/**
 * Re-indexes all active photographs in a specific event or across the entire platform
 * (e.g. after switching AI providers) without deleting any photos or event records.
 */
export async function triggerReindex(eventId?: string): Promise<{ queued: number }> {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Supabase is not connected.');

  let query = admin.from('event_photos').select('id').is('deleted_at', null);
  if (eventId) {
    query = query.eq('event_id', eventId);
  }

  const { data: photos, error } = await query;
  if (error) throw new Error(error.message);

  const ids = (photos ?? []).map((p) => p.id as string);
  if (ids.length === 0) return { queued: 0 };

  await admin.from('event_photos').update({ ai_status: 'pending', ai_error_message: null }).in('id', ids);

  // Process sequentially in the background so the HTTP response returns immediately
  void (async () => {
    for (const id of ids) {
      try {
        await indexEventPhoto(id);
      } catch {
        // Error recorded per photo in event_photos + ai_processing_jobs
      }
    }
  })();

  return { queued: ids.length };
}

/**
 * Matches a guest selfie strictly within the single event identified by their validated QR session.
 */
export async function matchGuestSelfieInEvent(params: {
  eventId: string;
  selfieBuffer: Buffer;
  selfieMimeType: string;
}): Promise<{
  providerUsed: AIProviderId;
  selfieFacesDetected: number;
  matches: FaceMatchResult[];
  uncertainForReview: FaceMatchResult[];
}> {
  const admin = getSupabaseAdmin();
  if (!admin) throw new Error('Supabase is not connected.');

  const settings = await getAISettings();
  if (!settings.ai_enabled) {
    throw new Error('AI face matching is temporarily paused by the administrator.');
  }

  const provider = PROVIDERS[settings.active_provider] ?? PROVIDERS.gemini_vision;

  // Fetch ONLY non-deleted, indexed photos belonging to THIS specific event
  const { data: photos, error: photosErr } = await admin
    .from('event_photos')
    .select('id, storage_bucket, storage_path, thumbnail_path, mime_type')
    .eq('event_id', params.eventId)
    .is('deleted_at', null)
    .in('ai_status', ['indexed', 'pending']);

  if (photosErr) throw new Error(photosErr.message);
  if (!photos || photos.length === 0) {
    return {
      providerUsed: provider.id,
      selfieFacesDetected: 1,
      matches: [],
      uncertainForReview: [],
    };
  }

  const photoIds = photos.map((p) => p.id as string);
  const { data: embeddings } = await admin
    .from('photo_face_embeddings')
    .select('photo_id, face_index, embedding_vector, descriptor_summary, quality_score')
    .eq('event_id', params.eventId)
    .in('photo_id', photoIds);

  const embeddingsByPhoto = new Map<string, CandidatePhotoForMatching['embeddings']>();
  for (const row of embeddings ?? []) {
    const list = embeddingsByPhoto.get(row.photo_id) ?? [];
    list.push({
      faceIndex: row.face_index,
      embeddingVector: row.embedding_vector,
      descriptorSummary: row.descriptor_summary,
      qualityScore: row.quality_score,
    });
    embeddingsByPhoto.set(row.photo_id, list);
  }

  const needsImageBuffers = provider.id !== 'custom_http';
  const candidates: CandidatePhotoForMatching[] = [];

  for (const p of photos) {
    let imageBuffer: Buffer | undefined;
    if (needsImageBuffers) {
      const bucket = p.thumbnail_path ? 'wedding-thumbnails' : p.storage_bucket || 'wedding-originals';
      const path = p.thumbnail_path || p.storage_path;
      const { data: blob } = await admin.storage.from(bucket).download(path);
      if (blob) {
        imageBuffer = Buffer.from(await blob.arrayBuffer());
      }
    }
    candidates.push({
      photoId: p.id,
      imageBuffer,
      mimeType: p.mime_type || 'image/jpeg',
      embeddings: embeddingsByPhoto.get(p.id) ?? [],
    });
  }

  const result = await provider.compareFaces(
    { imageBuffer: params.selfieBuffer, mimeType: params.selfieMimeType },
    candidates,
    settings
  );

  return {
    providerUsed: provider.id,
    ...result,
  };
}
