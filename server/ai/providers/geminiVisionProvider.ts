import { GoogleGenAI } from '@google/genai';
import type {
  AIHealthStatus,
  AIProviderSettings,
  CandidatePhotoForMatching,
  DetectedFace,
  FaceMatchResult,
  FaceRecognitionProvider,
} from '../types.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export class GeminiVisionFaceProvider implements FaceRecognitionProvider {
  readonly id = 'gemini_vision' as const;
  readonly name = 'Gemini Vision Biometric Engine';

  async healthCheck(_settings: AIProviderSettings): Promise<AIHealthStatus> {
    const start = Date.now();
    const ai = getGeminiClient();
    if (!ai) {
      return {
        providerId: this.id,
        providerName: this.name,
        available: false,
        configured: false,
        latencyMs: Date.now() - start,
        message: 'GEMINI_API_KEY is not configured in server secrets.',
        checkedAt: new Date().toISOString(),
      };
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: 'Respond with OK.',
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      const ok = Boolean(interaction.output_text);
      return {
        providerId: this.id,
        providerName: this.name,
        available: ok,
        configured: true,
        latencyMs: Date.now() - start,
        message: ok
          ? 'Connected to Gemini Vision multimodal face analysis service.'
          : 'Received empty response from Gemini API.',
        checkedAt: new Date().toISOString(),
      };
    } catch (err) {
      return {
        providerId: this.id,
        providerName: this.name,
        available: false,
        configured: true,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'Gemini Vision connection check failed.',
        checkedAt: new Date().toISOString(),
      };
    }
  }

  async detectAndEmbedFaces(
    imageBuffer: Buffer,
    mimeType: string,
    settings: AIProviderSettings
  ): Promise<DetectedFace[]> {
    const ai = getGeminiClient();
    if (!ai) {
      throw new Error('Gemini Vision AI provider is not configured (missing GEMINI_API_KEY).');
    }

    const base64 = imageBuffer.toString('base64');
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      store: false,
      generation_config: { thinking_level: 'low' },
      system_instruction:
        'You are a precision wedding photography face indexing system. Detect all visible human faces in the image. Return normalized bounding boxes (0..1) and objective facial structural descriptors (eye shape, nose bridge, jawline, cheekbones, hair color/style, facial hair, eyewear) without guessing names or inventing faces that are not visible.',
      input: [
        {
          type: 'image',
          mime_type: mimeType || 'image/jpeg',
          data: base64,
        },
        {
          type: 'text',
          text: `Detect up to ${settings.max_faces_per_photo} human faces in this wedding photograph and return structured JSON.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            faces: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  x: { type: 'number' },
                  y: { type: 'number' },
                  width: { type: 'number' },
                  height: { type: 'number' },
                  qualityScore: { type: 'number' },
                  descriptorSummary: { type: 'string' },
                },
                required: ['x', 'y', 'width', 'height', 'qualityScore', 'descriptorSummary'],
              },
            },
          },
          required: ['faces'],
        },
      },
    });

    const raw = interaction.output_text?.trim();
    if (!raw) return [];

    const parsed = JSON.parse(raw) as {
      faces?: Array<{
        x: number;
        y: number;
        width: number;
        height: number;
        qualityScore: number;
        descriptorSummary: string;
      }>;
    };

    const faces = Array.isArray(parsed.faces) ? parsed.faces : [];
    return faces.slice(0, settings.max_faces_per_photo).map((f, idx) => ({
      faceIndex: idx,
      boundingBox: {
        x: Math.max(0, Math.min(1, Number(f.x) || 0)),
        y: Math.max(0, Math.min(1, Number(f.y) || 0)),
        width: Math.max(0, Math.min(1, Number(f.width) || 0.1)),
        height: Math.max(0, Math.min(1, Number(f.height) || 0.1)),
      },
      descriptorSummary: String(f.descriptorSummary || ''),
      qualityScore: Math.max(0, Math.min(1, Number(f.qualityScore) || 0.8)),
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
    const ai = getGeminiClient();
    if (!ai) {
      throw new Error('Gemini Vision AI provider is not configured (missing GEMINI_API_KEY).');
    }

    // Step 1: Verify selfie contains a clear human face
    const selfieFaces = await this.detectAndEmbedFaces(selfie.imageBuffer, selfie.mimeType, {
      ...settings,
      max_faces_per_photo: 5,
    });
    if (selfieFaces.length === 0) {
      return { selfieFacesDetected: 0, matches: [], uncertainForReview: [] };
    }

    const validCandidates = candidates.filter((c) => c.imageBuffer && c.imageBuffer.length > 0);
    if (validCandidates.length === 0) {
      return { selfieFacesDetected: selfieFaces.length, matches: [], uncertainForReview: [] };
    }

    // Step 2: Compare selfie visually against candidate wedding photographs in batches of 4
    const BATCH_SIZE = 4;
    const matches: FaceMatchResult[] = [];
    const uncertainForReview: FaceMatchResult[] = [];
    const selfieBase64 = selfie.imageBuffer.toString('base64');

    for (let i = 0; i < validCandidates.length; i += BATCH_SIZE) {
      const batch = validCandidates.slice(i, i + BATCH_SIZE);
      const inputBlocks: Array<
        { type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }
      > = [
        {
          type: 'text',
          text: 'IMAGE 0 is the reference GUEST SELFIE. Compare the person in IMAGE 0 against every subsequent numbered wedding photograph and score the biometric facial identity confidence (0.00 to 1.00) that the EXACT SAME person appears in each candidate photograph. Be strict: different people with similar clothing or hair MUST receive a low score (< 0.35).',
        },
        {
          type: 'image',
          mime_type: selfie.mimeType || 'image/jpeg',
          data: selfieBase64,
        },
      ];

      batch.forEach((cand, idx) => {
        inputBlocks.push({
          type: 'text',
          text: `CANDIDATE ${idx + 1} (photoId: "${cand.photoId}"):`,
        });
        inputBlocks.push({
          type: 'image',
          mime_type: cand.mimeType || 'image/jpeg',
          data: cand.imageBuffer!.toString('base64'),
        });
      });

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        generation_config: { thinking_level: 'low' },
        system_instruction:
          'You are a strict forensic-grade facial identity matcher for private wedding galleries. Never leak another person’s photos: only assign confidence >= 0.72 when facial structure (eyes, nose, brow, jawline, proportions) clearly matches the exact individual in IMAGE 0.',
        input: inputBlocks,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              results: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    photoId: { type: 'string' },
                    confidence: { type: 'number' },
                    reason: { type: 'string' },
                  },
                  required: ['photoId', 'confidence', 'reason'],
                },
              },
            },
            required: ['results'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) continue;

      const parsed = JSON.parse(raw) as {
        results?: Array<{ photoId: string; confidence: number; reason: string }>;
      };

      for (const item of parsed.results ?? []) {
        const confidence = Math.max(0, Math.min(1, Number(item.confidence) || 0));
        if (confidence >= settings.confidence_threshold) {
          matches.push({
            photoId: item.photoId,
            confidence: Number(confidence.toFixed(4)),
            status: 'matched',
            reason: item.reason,
          });
        } else if (confidence >= settings.review_threshold) {
          uncertainForReview.push({
            photoId: item.photoId,
            confidence: Number(confidence.toFixed(4)),
            status: 'review',
            reason: item.reason,
          });
        }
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
