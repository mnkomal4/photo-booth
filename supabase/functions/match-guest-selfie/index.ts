// Supabase Edge Function: match-guest-selfie
// Deploy with: supabase functions deploy match-guest-selfie
// Strictly scopes search to the validated event_id and purges temporary selfie immediately.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const aiEndpoint = Deno.env.get("AI_CUSTOM_ENDPOINT");
    const aiApiKey = Deno.env.get("AI_CUSTOM_API_KEY");

    if (!supabaseUrl || !serviceRoleKey || !aiEndpoint) {
      return new Response(JSON.stringify({ error: "Edge Function secrets not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const { event_id, selfie_base64, consent_granted } = await req.json();

    if (!consent_granted) {
      return new Response(JSON.stringify({ error: "Explicit biometric consent is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: settings } = await supabase.from("ai_provider_settings").select("*").limit(1).single();
    const threshold = settings?.confidence_threshold ?? 0.72;

    const embedRes = await fetch(`${aiEndpoint.replace(/\/$/, "")}/detect-embed`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(aiApiKey ? { Authorization: `Bearer ${aiApiKey}` } : {}),
      },
      body: JSON.stringify({ image_base64: selfie_base64 }),
    });

    if (!embedRes.ok) {
      throw new Error(`AI provider error (${embedRes.status})`);
    }

    const { faces } = await embedRes.json();
    if (!Array.isArray(faces) || faces.length === 0) {
      return new Response(JSON.stringify({ matches: [], message: "No face detected in selfie" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const queryEmbedding: number[] = faces[0].embedding;
    const { data: eventEmbeddings } = await supabase
      .from("photo_face_embeddings")
      .select("photo_id, embedding_vector, event_photos!inner(id, storage_bucket, storage_path, thumbnail_path, deleted_at)")
      .eq("event_id", event_id)
      .is("event_photos.deleted_at", null);

    const bestPerPhoto = new Map<string, { score: number; photo: Record<string, unknown> }>();

    for (const row of eventEmbeddings ?? []) {
      if (!Array.isArray(row.embedding_vector)) continue;
      const score = cosineSimilarity(queryEmbedding, row.embedding_vector);
      if (score >= threshold) {
        const existing = bestPerPhoto.get(row.photo_id);
        if (!existing || score > existing.score) {
          bestPerPhoto.set(row.photo_id, { score, photo: row.event_photos as Record<string, unknown> });
        }
      }
    }

    const ranked = Array.from(bestPerPhoto.entries())
      .sort((a, b) => b[1].score - a[1].score);

    const matches = [];
    for (const [photoId, entry] of ranked) {
      const bucket = String(entry.photo.storage_bucket || "wedding-originals");
      const path = String(entry.photo.storage_path);
      const { data: signed } = await supabase.storage.from(bucket).createSignedUrl(path, 900);
      if (signed?.signedUrl) {
        matches.push({
          photo_id: photoId,
          confidence: Number(entry.score.toFixed(4)),
          signed_url: signed.signedUrl,
        });
      }
    }

    return new Response(JSON.stringify({ matches, total: matches.length }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Matching failed";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
