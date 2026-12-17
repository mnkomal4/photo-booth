// Supabase Edge Function: process-photo-faces
// Deploy with: supabase functions deploy process-photo-faces
// Required Edge Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, AI_CUSTOM_ENDPOINT (or GEMINI_API_KEY)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const aiEndpoint = Deno.env.get("AI_CUSTOM_ENDPOINT");
    const aiApiKey = Deno.env.get("AI_CUSTOM_API_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: "Supabase environment not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const { photo_id, event_id } = await req.json();

    if (!photo_id || !event_id) {
      return new Response(JSON.stringify({ error: "photo_id and event_id are required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: photo, error: photoErr } = await supabase
      .from("event_photos")
      .select("*")
      .eq("id", photo_id)
      .eq("event_id", event_id)
      .is("deleted_at", null)
      .single();

    if (photoErr || !photo) {
      return new Response(JSON.stringify({ error: "Photo not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    await supabase.from("event_photos").update({ ai_status: "processing", ai_error_message: null }).eq("id", photo_id);

    const { data: signed, error: signErr } = await supabase.storage
      .from(photo.storage_bucket)
      .createSignedUrl(photo.storage_path, 300);

    if (signErr || !signed?.signedUrl) {
      throw new Error("Could not sign photo URL for AI indexing");
    }

    if (!aiEndpoint) {
      throw new Error("Configure AI_CUSTOM_ENDPOINT in Edge Function secrets or invoke the Node backend AI service.");
    }

    const aiRes = await fetch(`${aiEndpoint.replace(/\/$/, "")}/detect-embed`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(aiApiKey ? { Authorization: `Bearer ${aiApiKey}` } : {}),
      },
      body: JSON.stringify({ image_url: signed.signedUrl }),
    });

    if (!aiRes.ok) {
      throw new Error(`AI provider returned ${aiRes.status}`);
    }

    const aiData = await aiRes.json();
    const faces = Array.isArray(aiData.faces) ? aiData.faces : [];

    // Clear stale embeddings before inserting fresh index
    await supabase.from("photo_face_embeddings").delete().eq("photo_id", photo_id);

    if (faces.length > 0) {
      await supabase.from("photo_face_embeddings").insert(
        faces.map((face: Record<string, unknown>, idx: number) => ({
          photo_id,
          event_id,
          provider_id: "custom_http",
          face_index: idx,
          bounding_box: face.bbox ?? {},
          embedding_vector: face.embedding ?? null,
          descriptor_summary: typeof face.descriptor === "string" ? face.descriptor : null,
          quality_score: typeof face.confidence === "number" ? face.confidence : 0.9,
        }))
      );
    }

    await supabase
      .from("event_photos")
      .update({
        ai_status: faces.length > 0 ? "indexed" : "no_faces",
        ai_faces_detected: faces.length,
        ai_provider_used: "custom_http",
        ai_indexed_at: new Date().toISOString(),
        ai_error_message: null,
      })
      .eq("id", photo_id);

    return new Response(JSON.stringify({ photo_id, faces_indexed: faces.length }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown indexing error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
