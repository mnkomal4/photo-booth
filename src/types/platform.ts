export type AppRoute = 'home' | 'find' | 'login' | 'admin' | 'photographer' | 'setup';

export interface CompanyBranding {
  company_name: string;
  tagline: string;
  subtitle: string;
  logo_url: string | null;
  favicon_url: string | null;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  contact_email: string;
  contact_phone: string;
  contact_address: string;
  welcome_title: string;
  welcome_message: string;
  footer_text: string;
  website_domain: string | null;
  recovery_window_days: number;
  backups_enabled: boolean;
  guest_selfie_retention_minutes: number;
  default_watermark_enabled: boolean;
}

export interface SupabaseDiagnostics {
  configured: boolean;
  hasUrl: boolean;
  hasAnonKey: boolean;
  hasServiceRoleKey: boolean;
  connected: boolean;
  schemaReady: boolean;
  bucketsReady: string[];
  missingBuckets: string[];
  missingTables: string[];
  error?: string;
}

export interface SystemStatus {
  supabase: SupabaseDiagnostics;
  ai: {
    activeProvider: 'gemini_vision' | 'custom_http' | 'aws_rekognition_gateway';
    enabled: boolean;
    configured: boolean;
    confidenceThreshold: number;
    lastHealthStatus: string | null;
    lastHealthCheckAt: string | null;
  };
  appUrl: string;
}

export interface AuthUser {
  authUserId: string;
  email: string;
  role: 'master_admin' | 'photographer';
  profileId: string;
  fullName: string;
  studioName?: string;
  canCreateEvents?: boolean;
  canGenerateQr?: boolean;
}

export interface WeddingEvent {
  id: string;
  title: string;
  couple_names: string;
  event_date: string;
  venue: string | null;
  description: string | null;
  photographer_id: string | null;
  is_active: boolean;
  watermark_enabled: boolean;
  watermark_text: string | null;
  allow_guest_downloads: boolean;
  expires_at: string | null;
  photo_count: number;
  indexed_photo_count: number;
  created_at: string;
  photographers?: {
    id: string;
    full_name: string;
    studio_name: string;
    email: string;
  } | null;
}

export interface EventPhoto {
  id: string;
  event_id: string;
  original_filename: string;
  display_title: string | null;
  storage_path: string;
  mime_type: string;
  file_size_bytes: number;
  watermark_enabled: boolean;
  ai_status: 'pending' | 'processing' | 'indexed' | 'failed' | 'no_faces';
  ai_provider_used: string | null;
  ai_faces_detected: number;
  ai_error_message: string | null;
  ai_indexed_at: string | null;
  deleted_at: string | null;
  recovery_expires_at: string | null;
  created_at: string;
  signedUrl: string | null;
  events?: { id: string; title: string; couple_names: string } | null;
}

export interface QrCodeRecord {
  id: string;
  event_id: string;
  label: string;
  token_prefix: string;
  poster_theme: string;
  custom_headline: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  scan_count: number;
  last_scanned_at: string | null;
  created_at: string;
}

export interface GeneratedQrPayload {
  qrCode: QrCodeRecord;
  qrUrl: string;
  pngDataUrl: string;
  svgString: string;
}

export interface GuestMatchedPhoto {
  id: string;
  title: string;
  filename: string;
  confidence: number;
  previewUrl: string;
  hdUrl: string;
  watermarkEnabled: boolean;
  createdAt: string;
}

export interface EditorialPhotoAsset {
  id: string;
  src: string;
  title: string;
  caption: string;
  aspect: 'portrait' | 'landscape';
}

export const EDITORIAL_WEDDING_PHOTOS: EditorialPhotoAsset[] = [
  {
    id: 'ceremony',
    src: '/src/assets/images/wedding_hero_ceremony_1797485166606.jpg',
    title: 'Villa Courtyard Ceremony',
    caption: 'Natural daylight floral procession',
    aspect: 'portrait',
  },
  {
    id: 'reception',
    src: '/src/assets/images/wedding_hero_reception_1797485165866.jpg',
    title: 'Candlelit Reception Hall',
    caption: 'Chandeliers, champagne, and lavender botanicals',
    aspect: 'landscape',
  },
  {
    id: 'portrait',
    src: '/src/assets/images/wedding_hero_portrait_1797485165728.jpg',
    title: 'Palace Window Portrait',
    caption: 'Editorial bridal light study',
    aspect: 'portrait',
  },
  {
    id: 'firstdance',
    src: '/src/assets/images/wedding_hero_firstdance_1797485166069.jpg',
    title: 'Grand Ballroom First Dance',
    caption: 'Evening navy and golden chandelier light',
    aspect: 'landscape',
  },
  {
    id: 'guests',
    src: '/src/assets/images/wedding_hero_guests_1797485167531.jpg',
    title: 'Golden Hour Terrace Toast',
    caption: 'Candid guest celebrations',
    aspect: 'landscape',
  },
  {
    id: 'details',
    src: '/src/assets/images/wedding_hero_details_1797485167667.jpg',
    title: 'Stationery & Botanicals',
    caption: 'Cotton paper, silk ribbon, and lavender',
    aspect: 'portrait',
  },
];
