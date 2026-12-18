/**
 * DAS-REV-38 §20, §22, §25 — Edge Function `communication-attachment`.
 *
 * Unico modo di aprire un allegato dalla proiezione pubblica (pagina web e
 * link aperto nell'app): il bucket `communication-attachments` non ha policy
 * anon, perché una policy sul solo path varrebbe anche per `list` e
 * permetterebbe di elencare e firmare file senza token. Qui il service role
 * verifica token + appartenenza nel DB e firma per 60 s. Il service role vive
 * SOLO qui, mai nel client.
 *
 * Deploy: `supabase functions deploy communication-attachment`. verify_jwt
 * resta attivo: basta la anon key (anche il visitatore anonimo la ha), la
 * funzione non legge né usa la sessione dell'utente.
 */

import { createClient } from "jsr:@supabase/supabase-js@2";

import { createAttachmentGateway } from "./handler.ts";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Response | Promise<Response>): void;
};

const BUCKET = "communication-attachments";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

Deno.serve(
  createAttachmentGateway({
    resolvePath: async (token, attachmentId) => {
      const { data, error } = await admin.rpc("resolve_public_communication_attachment", {
        p_attachment_id: attachmentId,
        p_token: token,
      });

      if (error) throw new Error("rpc");
      return typeof data === "string" && data ? data : null;
    },
    sign: async (path, seconds) => {
      const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(path, seconds);

      if (error) return null;
      return data?.signedUrl ?? null;
    },
  }),
);
