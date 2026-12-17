import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdminClient: SupabaseClient | null = null;
let cachedAnonClient: SupabaseClient | null = null;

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

const REQUIRED_TABLES = [
  'company_settings',
  'admin_users',
  'photographers',
  'customers',
  'events',
  'event_photos',
  'photo_face_embeddings',
  'qr_codes',
  'guest_sessions',
  'photo_downloads',
  'subscriptions',
  'audit_logs',
  'ai_provider_settings',
  'ai_processing_jobs',
];

const REQUIRED_BUCKETS = [
  'wedding-originals',
  'wedding-thumbnails',
  'wedding-watermarked',
  'company-branding',
  'guest-temporary',
];

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_ANON_KEY?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(
      process.env.SUPABASE_URL!.trim(),
      process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );
  }
  return cachedAdminClient;
}

export function getSupabaseAnon(): SupabaseClient | null {
  if (!process.env.SUPABASE_URL?.trim() || !process.env.SUPABASE_ANON_KEY?.trim()) return null;
  if (!cachedAnonClient) {
    cachedAnonClient = createClient(
      process.env.SUPABASE_URL!.trim(),
      process.env.SUPABASE_ANON_KEY!.trim(),
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );
  }
  return cachedAnonClient;
}

export async function testSupabaseConnection(): Promise<SupabaseDiagnostics> {
  const hasUrl = Boolean(process.env.SUPABASE_URL?.trim());
  const hasAnonKey = Boolean(process.env.SUPABASE_ANON_KEY?.trim());
  const hasServiceRoleKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());

  if (!hasUrl || !hasAnonKey || !hasServiceRoleKey) {
    return {
      configured: false,
      hasUrl,
      hasAnonKey,
      hasServiceRoleKey,
      connected: false,
      schemaReady: false,
      bucketsReady: [],
      missingBuckets: REQUIRED_BUCKETS,
      missingTables: REQUIRED_TABLES,
      error: 'Supabase environment variables are not configured yet.',
    };
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      configured: false,
      hasUrl,
      hasAnonKey,
      hasServiceRoleKey,
      connected: false,
      schemaReady: false,
      bucketsReady: [],
      missingBuckets: REQUIRED_BUCKETS,
      missingTables: REQUIRED_TABLES,
      error: 'Failed to initialize Supabase client.',
    };
  }

  try {
    const missingTables: string[] = [];
    for (const table of REQUIRED_TABLES) {
      const { error } = await admin.from(table).select('id').limit(1);
      if (error && (error.code === '42P01' || error.message.includes('does not exist'))) {
        missingTables.push(table);
      } else if (error && error.message.toLowerCase().includes('fetch failed')) {
        throw new Error(`Could not reach Supabase URL: ${error.message}`);
      }
    }

    const { data: buckets, error: bucketError } = await admin.storage.listBuckets();
    if (bucketError) {
      throw new Error(`Storage connection failed: ${bucketError.message}`);
    }

    const existingBucketNames = new Set((buckets ?? []).map((b) => b.id));
    const bucketsReady = REQUIRED_BUCKETS.filter((b) => existingBucketNames.has(b));
    const missingBuckets = REQUIRED_BUCKETS.filter((b) => !existingBucketNames.has(b));

    return {
      configured: true,
      hasUrl,
      hasAnonKey,
      hasServiceRoleKey,
      connected: true,
      schemaReady: missingTables.length === 0,
      bucketsReady,
      missingBuckets,
      missingTables,
    };
  } catch (err) {
    return {
      configured: true,
      hasUrl,
      hasAnonKey,
      hasServiceRoleKey,
      connected: false,
      schemaReady: false,
      bucketsReady: [],
      missingBuckets: REQUIRED_BUCKETS,
      missingTables: REQUIRED_TABLES,
      error: err instanceof Error ? err.message : 'Unable to connect to Supabase',
    };
  }
}
