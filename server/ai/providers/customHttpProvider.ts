import { validateExternalEndpointUrl } from '../../security.ts';
import type {
  AIHealthStatus,
  AIProviderSettings,
  CandidatePhotoForMatching,
  DetectedFace,
  FaceMatchResult,
  FaceRecognitionProvider,
} from '../types.ts';

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Modular adapter for external dedicated vector face recognition APIs
 * (e.g. InsightFace / ArcFace / DeepFace / CompreFace GPU server).
 */
export class CustomHttpFaceProvider implements FaceRecognitionProvider {
  readonly id = 'custom_http' as const;
  readonly name = 'External Vector Face API (InsightFace / ArcFace)';

  private getEndpoint(settings: AIProviderSettings): string | null {
    return settings.custom_endpoint_url?.trim() || process.env.AI_CUSTOM_ENDPOINT?.trim() || null;
  }

  private getHeaders(): Record<string, string> {
    const apiKey = process.env.AI_CUSTOM_API_KEY?.trim();
    return {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    };
  }

  async healthCheck(settings: AIProviderSettings): Promise<AIHealthStatus> {
    const start = Date.now();
    const rawUrl = this.getEndpoint(settings);
    if (!rawUrl) {
      return {
        providerId: this.id,
        providerName: this.name,
        available: false,
        configured: false,
        latencyMs: Date.now() - start,
        message: 'No custom AI endpoint URL configured. Set AI_CUSTOM_ENDPOINT or configure in Admin AI Settings.',
        checkedAt: new Date().toISOString(),
      };
    }

    const check = validateExternalEndpointUrl(rawUrl);
    if (!check.valid || !check.normalized) {
      return {
        providerId: this.id,
        providerName: this.name,
        available: false,
        configured: true,
        latencyMs: Date.now() - start,
        message: check.reason || 'Invalid external endpoint URL.',
        checkedAt: new Date().toISOString(),
      };
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`${check.normalized}/health`, {
        method: 'GET',
        headers: this.getHeaders(),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      return {
        providerId: this.id,
        providerName: this.name,
        available: res.ok,
        configured: true,
        latencyMs: Date.now() - start,
        message: res.ok
          ? `Connected to external face engine (${res.status}).`
          : `External face engine returned HTTP ${res.status}.`,
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      return {
        providerId: this.id,
        providerName: this.name,
        available: false,
        configured: true,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'Unable to reach custom AI endpoint.',
        checkedAt: new Date().toISOString(),
      };
    }
  }

  async detectAndEmbedFaces(
    imageBuffer: Buffer,
    mimeType: string,
    settings: AIProviderSettings
  ): Promise<DetectedFace[]> {
    const rawUrl = this.getEndpoint(settings);
    if (!rawUrl) {
      throw new Error('Custom AI endpoint URL is not configured.');
    }
    const check = validateExternalEndpointUrl(rawUrl);
    if (!check.valid || !check.normalized) {
      throw new Error(check.reason || 'Invalid custom AI endpoint URL.');
    }

    const res = await fetch(`${check.normalized}/detect-embed`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({
        image_base64: imageBuffer.toString('base64'),
        mime_type: mimeType,
        max_faces: settings.max_faces_per_photo,
      }),
    });

    if (!res.ok) {
      throw new Error(`External face engine failed with HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      faces?: Array<{
        bbox?: { x: number; y: number; width: number; height: number };
        embedding?: number[];
        confidence?: number;
      }>;
    };

    return (data.faces ?? []).map((f, idx) => ({
      faceIndex: idx,
      boundingBox: f.bbox ?? { x: 0, y: 0, width: 0.2, height: 0.2 },
      embeddingVector: Array.isArray(f.embedding) ? f.embedding : undefined,
      qualityScore: typeof f.confidence === 'number' ? f.confidence : 0.9,
    }));
  }

  async compareFaces(
    selfie: { imageBuffer: Buffer; mimeType: string },
    candidates: CandidatePhotoForMatching[],
    settings: AIProviderSettings
  ): Promise<{
    selfieFacesDetected: number;
    matches: FaceMatchResult[];
    uncertainForReview: FaceMatchResult[];
  }> {
    const selfieFaces = await this.detectAndEmbedFaces(selfie.imageBuffer, selfie.mimeType, settings);
    if (selfieFaces.length === 0 || !selfieFaces[0].embeddingVector?.length) {
      return { selfieFacesDetected: selfieFaces.length, matches: [], uncertainForReview: [] };
    }

    const queryVector = selfieFaces[0].embeddingVector;
    const matches: FaceMatchResult[] = [];
    const uncertainForReview: FaceMatchResult[] = [];

    for (const cand of candidates) {
      let bestScore = 0;
      for (const emb of cand.embeddings) {
        if (Array.isArray(emb.embeddingVector) && emb.embeddingVector.length === queryVector.length) {
          const score = cosineSimilarity(queryVector, emb.embeddingVector);
          if (score > bestScore) bestScore = score;
        }
      }

      if (bestScore >= settings.confidence_threshold) {
        matches.push({
          photoId: cand.photoId,
          confidence: Number(bestScore.toFixed(4)),
          status: 'matched',
          reason: `Vector cosine similarity ${(bestScore * 100).toFixed(1)}%`,
        });
      } else if (bestScore >= settings.review_threshold) {
        uncertainForReview.push({
          photoId: cand.photoId,
          confidence: Number(bestScore.toFixed(4)),
          status: 'review',
          reason: `Borderline cosine similarity ${(bestScore * 100).toFixed(1)}%`,
        });
      }
    }

    matches.sort((a, b) => b.confidence - a.confidence);
    uncertainForReview.sort((a, b) => b.confidence - a.confidence);

    return {
      selfieFacesDetected: selfieFaces.length,
      matches,
      uncertainForReview,
    };
  }
}
