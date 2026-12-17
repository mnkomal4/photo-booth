export type AIProviderId = 'gemini_vision' | 'custom_http' | 'aws_rekognition_gateway';

export interface AIProviderSettings {
  active_provider: AIProviderId;
  ai_enabled: boolean;
  confidence_threshold: number;
  review_threshold: number;
  custom_endpoint_url: string | null;
  rekognition_endpoint_url: string | null;
  max_faces_per_photo: number;
  auto_index_on_upload: boolean;
  last_health_check_at: string | null;
  last_health_status: string | null;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DetectedFace {
  faceIndex: number;
  boundingBox: BoundingBox;
  embeddingVector?: number[];
  descriptorSummary?: string;
  qualityScore: number;
}

export interface CandidatePhotoForMatching {
  photoId: string;
  imageBuffer?: Buffer;
  mimeType?: string;
  embeddings: Array<{
    faceIndex: number;
    embeddingVector?: number[] | null;
    descriptorSummary?: string | null;
    qualityScore?: number;
  }>;
}

export interface FaceMatchResult {
  photoId: string;
  confidence: number;
  status: 'matched' | 'review';
  reason?: string;
}

export interface AIHealthStatus {
  providerId: AIProviderId;
  providerName: string;
  available: boolean;
  configured: boolean;
  latencyMs: number;
  message: string;
  checkedAt: string;
}

export interface FaceRecognitionProvider {
  readonly id: AIProviderId;
  readonly name: string;
  healthCheck(settings: AIProviderSettings): Promise<AIHealthStatus>;
  detectAndEmbedFaces(
    imageBuffer: Buffer,
    mimeType: string,
    settings: AIProviderSettings
  ): Promise<DetectedFace[]>;
  compareFaces(
    selfie: { imageBuffer: Buffer; mimeType: string },
    candidates: CandidatePhotoForMatching[],
    settings: AIProviderSettings
  ): Promise<{
    selfieFacesDetected: number;
    matches: FaceMatchResult[];
    uncertainForReview: FaceMatchResult[];
  }>;
}
