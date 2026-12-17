import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { checkAIHealth, getAISettings } from '../ai/aiService.ts';
import { requireAuth, writeAuditLog, type AuthedRequest } from '../security.ts';
import { getSupabaseAdmin, getSupabaseAnon, testSupabaseConnection } from '../supabaseClient.ts';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again shortly.' },
});

export const DEFAULT_BRANDING = {
  company_name: 'MKN WEDSHARE',
  tagline: 'Every Wedding Moment. Found in Seconds.',
  subtitle: 'Scan. Smile. Discover Your Memories.',
  logo_url: null as string | null,
  favicon_url: null as string | null,
  primary_color: '#0D1526',
  secondary_color: '#C9A97E',
  accent_color: '#7C6BA6',
  contact_email: 'concierge@mknwedshare.com',
  contact_phone: '+1 (555) 234-8900',
  contact_address: '100 Gallery Row, Suite 400',
  welcome_title: 'Find Your Wedding Memories',
  welcome_message: 'Allow camera access to take your selfie and find your photographs.',
  footer_text: 'Crafted for timeless wedding photography studios and their guests.',
  website_domain: null as string | null,
  recovery_window_days: 30,
  backups_enabled: true,
  guest_selfie_retention_minutes: 0,
  default_watermark_enabled: false,
};

function readProjectFileSafe(relPath: string): string {
  try {
    const abs = path.resolve(process.cwd(), relPath);
    if (!abs.startsWith(process.cwd() + path.sep)) return '';
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return '';
  }
}

router.get('/system/status', async (_req, res) => {
  const [supabase, aiSettings] = await Promise.all([testSupabaseConnection(), getAISettings()]);
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasCustomAi = Boolean(aiSettings.custom_endpoint_url || process.env.AI_CUSTOM_ENDPOINT?.trim());
  const hasRekognition = Boolean(aiSettings.rekognition_endpoint_url || process.env.AI_REKOGNITION_ENDPOINT?.trim());

  res.json({
    supabase,
    ai: {
      activeProvider: aiSettings.active_provider,
      enabled: aiSettings.ai_enabled,
      configured:
        (aiSettings.active_provider === 'gemini_vision' && hasGeminiKey) ||
        (aiSettings.active_provider === 'custom_http' && hasCustomAi) ||
        (aiSettings.active_provider === 'aws_rekognition_gateway' && hasRekognition),
      confidenceThreshold: aiSettings.confidence_threshold,
      lastHealthStatus: aiSettings.last_health_status,
      lastHealthCheckAt: aiSettings.last_health_check_at,
    },
    appUrl: process.env.APP_URL || '',
  });
});

router.post('/system/test-supabase', async (_req, res) => {
  const diagnostics = await testSupabaseConnection();
  res.json(diagnostics);
});

router.post('/system/test-ai', async (_req, res) => {
  const health = await checkAIHealth();
  res.json(health);
});

router.get('/system/setup-files', (_req, res) => {
  res.json({
    schemaSql: readProjectFileSafe('supabase/schema.sql'),
    rlsSql: readProjectFileSafe('supabase/rls_policies.sql'),
    storageSql: readProjectFileSafe('supabase/storage_setup.sql'),
    edgeIndexTs: readProjectFileSafe('supabase/functions/process-photo-faces/index.ts'),
    edgeMatchTs: readProjectFileSafe('supabase/functions/match-guest-selfie/index.ts'),
    envExample: readProjectFileSafe('.env.example'),
  });
});

router.get('/branding', async (_req, res) => {
  const admin = getSupabaseAdmin();
  if (!admin) {
    res.json({ branding: DEFAULT_BRANDING, source: 'default' });
    return;
  }

  try {
    const { data, error } = await admin.from('company_settings').select('*').limit(1).maybeSingle();
    if (error || !data) {
      res.json({ branding: DEFAULT_BRANDING, source: 'default' });
      return;
    }
    res.json({ branding: { ...DEFAULT_BRANDING, ...data }, source: 'supabase' });
  } catch {
    res.json({ branding: DEFAULT_BRANDING, source: 'default' });
  }
});

router.post('/auth/login', authLimiter, async (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const anon = getSupabaseAnon();
  const admin = getSupabaseAdmin();
  if (!anon || !admin) {
    res.status(503).json({
      error: 'Supabase is not connected yet. Configure SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY in Secrets.',
    });
    return;
  }

  try {
    const { data, error } = await anon.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error || !data.session || !data.user) {
      res.status(401).json({ error: error?.message || 'Invalid email or password.' });
      return;
    }

    const authUser = data.user;

    const { data: adminRow } = await admin
      .from('admin_users')
      .select('id, email, full_name, is_active')
      .eq('auth_user_id', authUser.id)
      .eq('is_active', true)
      .maybeSingle();

    if (adminRow) {
      await admin.from('admin_users').update({ last_login_at: new Date().toISOString() }).eq('id', adminRow.id);
      await writeAuditLog({
        actorUserId: authUser.id,
        actorRole: 'master_admin',
        action: 'admin_login',
        resourceType: 'auth',
        resourceId: adminRow.id,
        ipAddress: req.ip,
      });

      res.json({
        accessToken: data.session.access_token,
        expiresAt: data.session.expires_at,
        user: {
          authUserId: authUser.id,
          email: adminRow.email,
          role: 'master_admin',
          profileId: adminRow.id,
          fullName: adminRow.full_name,
        },
      });
      return;
    }

    const { data: photoRow } = await admin
      .from('photographers')
      .select('id, email, full_name, studio_name, is_active, can_create_events, can_generate_qr')
      .eq('auth_user_id', authUser.id)
      .eq('is_active', true)
      .maybeSingle();

    if (photoRow) {
      await writeAuditLog({
        actorUserId: authUser.id,
        actorRole: 'photographer',
        action: 'photographer_login',
        resourceType: 'auth',
        resourceId: photoRow.id,
        ipAddress: req.ip,
      });

      res.json({
        accessToken: data.session.access_token,
        expiresAt: data.session.expires_at,
        user: {
          authUserId: authUser.id,
          email: photoRow.email,
          role: 'photographer',
          profileId: photoRow.id,
          fullName: photoRow.full_name,
          studioName: photoRow.studio_name,
          canCreateEvents: photoRow.can_create_events,
          canGenerateQr: photoRow.can_generate_qr,
        },
      });
      return;
    }

    // First-run bootstrap: if NO admin_users exist at all in Supabase yet, check if caller explicitly requested claim or inform clearly
    const { count: adminCount } = await admin
      .from('admin_users')
      .select('id', { count: 'exact', head: true });

    if ((adminCount ?? 0) === 0) {
      const { data: createdAdmin } = await admin
        .from('admin_users')
        .insert({
          auth_user_id: authUser.id,
          email: authUser.email || email.trim().toLowerCase(),
          full_name: (authUser.user_metadata?.full_name as string) || 'Master Administrator',
          role: 'master_admin',
          is_active: true,
          last_login_at: new Date().toISOString(),
        })
        .select('id, email, full_name')
        .single();

      if (createdAdmin) {
        res.json({
          accessToken: data.session.access_token,
          expiresAt: data.session.expires_at,
          user: {
            authUserId: authUser.id,
            email: createdAdmin.email,
            role: 'master_admin',
            profileId: createdAdmin.id,
            fullName: createdAdmin.full_name,
          },
          firstAdminClaimed: true,
        });
        return;
      }
    }

    res.status(403).json({
      error: 'Signed in to Supabase Auth, but this email is not assigned an active Admin or Photographer role.',
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Login failed.' });
  }
});

router.post('/auth/register-photographer', authLimiter, async (req, res) => {
  const { email, password, fullName, studioName, phone } = req.body ?? {};
  if (!email || !password || !fullName || !studioName) {
    res.status(400).json({ error: 'Full name, studio name, email, and password are required.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters.' });
    return;
  }

  const admin = getSupabaseAdmin();
  const anon = getSupabaseAnon();
  if (!admin || !anon) {
    res.status(503).json({ error: 'Supabase is not configured yet. Complete setup before registering accounts.' });
    return;
  }

  try {
    const cleanEmail = String(email).trim().toLowerCase();
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
      user_metadata: { full_name: String(fullName).trim(), studio_name: String(studioName).trim() },
    });

    if (createErr || !created.user) {
      res.status(400).json({ error: createErr?.message || 'Unable to register photographer account.' });
      return;
    }

    const { data: profile, error: profErr } = await admin
      .from('photographers')
      .insert({
        auth_user_id: created.user.id,
        email: cleanEmail,
        full_name: String(fullName).trim(),
        studio_name: String(studioName).trim(),
        phone: phone ? String(phone).trim() : null,
        is_active: true,
        can_create_events: true,
        can_generate_qr: true,
      })
      .select('*')
      .single();

    if (profErr || !profile) {
      await admin.auth.admin.deleteUser(created.user.id);
      res.status(500).json({ error: profErr?.message || 'Failed to create photographer profile.' });
      return;
    }

    const { data: signInData } = await anon.auth.signInWithPassword({ email: cleanEmail, password });

    await writeAuditLog({
      actorUserId: created.user.id,
      actorRole: 'photographer',
      action: 'photographer_registered',
      resourceType: 'photographers',
      resourceId: profile.id,
      ipAddress: req.ip,
    });

    res.status(201).json({
      accessToken: signInData?.session?.access_token ?? null,
      user: {
        authUserId: created.user.id,
        email: profile.email,
        role: 'photographer',
        profileId: profile.id,
        fullName: profile.full_name,
        studioName: profile.studio_name,
        canCreateEvents: profile.can_create_events,
        canGenerateQr: profile.can_generate_qr,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
  }
});

router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

export default router;
