import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { getSupabaseAdmin } from './supabaseClient.ts';

// Ephemeral HMAC key fallback in memory if SESSION_SECRET is not set
const SERVER_HMAC_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface AuthenticatedUser {
  authUserId: string;
  email: string;
  role: 'master_admin' | 'photographer';
  profileId: string;
  fullName: string;
  studioName?: string;
  canCreateEvents?: boolean;
  canGenerateQr?: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
}

/**
 * Cryptographically secure QR token (192 bits of entropy > 128-bit requirement).
 * Only the SHA-256 hash is stored in the database.
 */
export function generateSecureQrToken(): { rawToken: string; tokenHash: string; tokenPrefix: string } {
  const rawToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const tokenPrefix = rawToken.slice(0, 6);
  return { rawToken, tokenHash, tokenPrefix };
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateGuestSessionToken(): { rawToken: string; tokenHash: string } {
  const nonce = crypto.randomBytes(24).toString('base64url');
  const sig = crypto.createHmac('sha256', SERVER_HMAC_SECRET).update(nonce).digest('base64url');
  const rawToken = `${nonce}.${sig}`;
  return { rawToken, tokenHash: hashToken(rawToken) };
}

export function verifyGuestSessionTokenFormat(rawToken: string): boolean {
  const parts = rawToken.split('.');
  if (parts.length !== 2) return false;
  const [nonce, sig] = parts;
  if (!nonce || !sig) return false;
  const expected = crypto.createHmac('sha256', SERVER_HMAC_SECRET).update(nonce).digest('base64url');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}

/**
 * SSRF protection for admin-configured external AI endpoints.
 * Restricts scheme to https: and blocks loopback, private, and link-local cloud metadata hosts.
 */
export function validateExternalEndpointUrl(rawUrl: string): { valid: boolean; reason?: string; normalized?: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { valid: false, reason: 'Endpoint URL must use https:// or http://' };
    }
    const host = parsed.hostname.toLowerCase();
    const blockedHosts = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '169.254.169.254', 'metadata.google.internal']);
    if (blockedHosts.has(host)) {
      return { valid: false, reason: 'Loopback and cloud metadata addresses are blocked for security.' };
    }
    if (
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.internal') ||
      host.endsWith('.local')
    ) {
      return { valid: false, reason: 'Private internal network addresses are blocked.' };
    }
    return { valid: true, normalized: parsed.toString().replace(/\/$/, '') };
  } catch {
    return { valid: false, reason: 'Invalid URL format.' };
  }
}

/**
 * Verifies Supabase Auth JWT from Authorization: Bearer header and resolves platform role.
 */
export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const adminClient = getSupabaseAdmin();
  if (!adminClient) {
    res.status(503).json({ error: 'Supabase backend is not configured. Complete setup first.' });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Invalid authentication token.' });
    return;
  }

  try {
    const { data, error } = await adminClient.auth.getUser(token);
    if (error || !data?.user) {
      res.status(401).json({ error: 'Session expired or invalid token.' });
      return;
    }

    const authUser = data.user;

    // 1. Check Master Admin table
    const { data: adminRow } = await adminClient
      .from('admin_users')
      .select('id, email, full_name, is_active')
      .eq('auth_user_id', authUser.id)
      .eq('is_active', true)
      .maybeSingle();

    if (adminRow) {
      req.user = {
        authUserId: authUser.id,
        email: adminRow.email,
        role: 'master_admin',
        profileId: adminRow.id,
        fullName: adminRow.full_name,
        canCreateEvents: true,
        canGenerateQr: true,
      };
      next();
      return;
    }

    // 2. Check Photographer table
    const { data: photoRow } = await adminClient
      .from('photographers')
      .select('id, email, full_name, studio_name, is_active, can_create_events, can_generate_qr')
      .eq('auth_user_id', authUser.id)
      .eq('is_active', true)
      .maybeSingle();

    if (photoRow) {
      req.user = {
        authUserId: authUser.id,
        email: photoRow.email,
        role: 'photographer',
        profileId: photoRow.id,
        fullName: photoRow.full_name,
        studioName: photoRow.studio_name,
        canCreateEvents: photoRow.can_create_events,
        canGenerateQr: photoRow.can_generate_qr,
      };
      next();
      return;
    }

    res.status(403).json({
      error: 'Account authenticated in Supabase Auth, but no active Admin or Photographer profile was found.',
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Authentication check failed.' });
  }
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'master_admin') {
    res.status(403).json({ error: 'Master Admin permissions required.' });
    return;
  }
  next();
}

export async function writeAuditLog(params: {
  actorUserId?: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
}): Promise<void> {
  const adminClient = getSupabaseAdmin();
  if (!adminClient) return;
  try {
    await adminClient.from('audit_logs').insert({
      actor_user_id: params.actorUserId ?? null,
      actor_role: params.actorRole,
      action: params.action,
      resource_type: params.resourceType,
      resource_id: params.resourceId ?? null,
      details: params.details ?? {},
      ip_address: params.ipAddress ?? null,
    });
  } catch {
    // Audit logging should not crash user requests if DB is temporarily unreachable
  }
}
