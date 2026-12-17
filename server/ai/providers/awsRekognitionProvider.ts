import { validateExternalEndpointUrl } from '../../security.ts';
import type {
  AIHealthStatus,
  AIProviderSettings,
  CandidatePhotoForMatching,
  DetectedFace,
  FaceMatchResult,
  FaceRecognitionProvider,
} from '../types.ts';

/**
 * Modular adapter for AWS Rekognition-compatible REST gateways.
 */
export class AwsRekognitionGatewayProvider implements FaceRecognitionProvider {
  readonly id = 'aws_rekognition_gateway' as const;
  readonly name = 'AWS Rekognition Gateway';

  private getEndpoint(settings: AIProviderSettings): string | null {
    return settings.rekognition_endpoint_url?.trim() || process.env.AI_REKOGNITION_ENDPOINT?.trim() || null;
  }

  private getHeaders(): Record<string, string> {
    const apiKey = process.env.AI_REKOGNITION_API_KEY?.trim();
    return {
      'Content-Type': 'application/json',
      ...(apiKey ? { 'x-api-key': apiKey } : {}),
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
        message: 'Configure AI_REKOGNITION_ENDPOINT and AI_REKOGNITION_API_KEY on the backend to activate AWS Rekognition.',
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
        message: check.reason || 'Invalid Rekognition gateway URL.',
        checkedAt: new Date().toISOString(),
      };
    }

    try {
      const res = await fetch(`${check.normalized}/health`, {
        method: 'GET',
        headers: this.getHeaders(),
      });
      return {
        providerId: this.id,
        providerName: this.name,
        available: res.ok,
        configured: true,
        latencyMs: Date.now() - start,
        message: res.ok ? 'Connected to AWS Rekognition gateway.' : `Gateway returned HTTP ${res.status}.`,
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      return {
        providerId: this.id,
        providerName: this.name,
        available: false,
        configured: true,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'Unable to connect to AWS Rekognition gateway.',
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
    if (!rawUrl) throw new Error('AWS Rekognition gateway endpoint is not configured.');
    const check = validateExternalEndpointUrl(rawUrl);
    if (!check.valid || !check.normalized) throw new Error(check.reason || 'Invalid gateway URL.');

    const res = await fetch(`${check.normalized}/detect-faces`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({
        image_base64: imageBuffer.toString('base64'),
        mime_type: mimeType,
      }),
    });

    if (!res.ok) throw new Error(`Rekognition gateway returned HTTP ${res.status}`);
    const data = (await res.json()) as {
      FaceDetails?: Array<{
        BoundingBox?: { Left: number; Top: number; Width: number; Height: number };
        Confidence?: number;
      }>;
    };

    return (data.FaceDetails ?? []).map((f, idx) => ({
      faceIndex: idx,
      boundingBox: {
        x: f.BoundingBox?.Left ?? 0,
        y: f.BoundingBox?.Top ?? 0,
        width: f.BoundingBox?.Width ?? 0.2,
        height: f.BoundingBox?.Height ?? 0.2,
      },
      qualityScore: (f.Confidence ?? 90) / 100,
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
    const rawUrl = this.getEndpoint(settings);
    if (!rawUrl) throw new Error('AWS Rekognition gateway endpoint is not configured.');
    const check = validateExternalEndpointUrl(rawUrl);
    if (!check.valid || !check.normalized) throw new Error(check.reason || 'Invalid gateway URL.');

    const matches: FaceMatchResult[] = [];
    const uncertainForReview: FaceMatchResult[] = [];
    const selfieBase64 = selfie.imageBuffer.toString('base64');

    for (const cand of candidates) {
      if (!cand.imageBuffer) continue;
      const res = await fetch(`${check.normalized}/compare-faces`, {
        method: 'POST',
        headers: this.getHeaders(),
        body: JSON.stringify({
          source_image_base64: selfieBase64,
          target_image_base64: cand.imageBuffer.toString('base64'),
          similarity_threshold: settings.review_threshold * 100,
        }),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { FaceMatches?: Array<{ Similarity?: number }> };
      const best = Math.max(0, ...(data.FaceMatches ?? []).map((m) => (m.Similarity ?? 0) / 100));
      if (best >= settings.confidence_threshold) {
        matches.push({ photoId: cand.photoId, confidence: Number(best.toFixed(4)), status: 'matched' });
      } else if (best >= settings.review_threshold) {
        uncertainForReview.push({ photoId: cand.photoId, confidence: Number(best.toFixed(4)), status: 'review' });
      }
    }

    matches.sort((a, b) => b.confidence - a.confidence);
    return { selfieFacesDetected: 1, matches, uncertainForReview };
  }
}
