/**
 * Pagina pubblica di una Comunicazione (DAS-REV-38 §20–§22, §25; screen 11).
 * `fetch` è iniettato: nessuna rete, nessun Supabase.
 */
import { describe, expect, it, vi } from "vitest";

import {
  createCommunicationLandingHandler,
  type CommunicationLandingConfig,
  type FetchLike,
} from "./communication-landing-handler";
import { loginHref, parsePublicCommunication, publicSentLabel } from "./communication-landing-model";

const CONFIG: CommunicationLandingConfig = {
  androidStoreUrl: "https://play.example/store/apps/prolink",
  anonKey: "anon-key",
  appScheme: "footme",
  discoverUrl: "https://prolink.example/scopri",
  iosStoreUrl: "https://apps.example/app/prolink",
  supabaseUrl: "https://db.example/",
  webOrigin: "https://prolink.example",
};

const TOKEN = "a".repeat(64);
const ATTACHMENT_ID = "11111111-2222-4333-8444-555555555555";
const SENT_AT = "2026-12-18T14:00:00Z"; // 15:00 a Roma
const NOW = Date.parse("2026-12-18T14:45:00Z");

function payload(overrides: Record<string, unknown> = {}) {
  return {
    communication: {
      attachments: [
        { attachment_id: ATTACHMENT_ID, file_name: "Programma allenamento.pdf", is_available: true, mime_type: "application/pdf", size_bytes: 245760 },
      ],
      body: "L’allenamento di domani è anticipato alle ore 17:30.\nIl ritrovo è previsto alle 17:00 presso il centro sportivo.",
      published_at: SENT_AT,
      society: { is_verified: true, logo_url: "https://cdn.example/como.png", name: "AC Como" },
      title: "Convocazione allenamento",
      ...overrides,
    },
    status: "ok",
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" }, status });
}

type Route = (url: string, init: RequestInit) => Response | Promise<Response>;

function setup(rpc: Route, gateway: Route = () => json({ status: "unavailable" })) {
  const fetch = vi.fn<FetchLike>(async (url, init) => (url.includes("/rest/v1/rpc/") ? rpc(url, init) : gateway(url, init)));
  const handler = createCommunicationLandingHandler(CONFIG, { fetch, now: () => NOW });
  const request = (path: string, init: { cookie?: string; method?: string } = {}) =>
    handler(
      new Request(`https://prolink.example${path}`, {
        headers: { cookie: init.cookie ?? "", "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" },
        method: init.method ?? "GET",
      }),
    );

  return { fetch, request };
}

describe("pagina pubblica (screen 11)", () => {
  it("contenuto prima del blocco discovery, wordmark PROLINK, nessun dato interno (QA-080/081)", async () => {
    const { fetch, request } = setup(() => json(payload()));
    const res = await request(`/c/${TOKEN}`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toContain('<p class="wordmark">PROLINK</p>');
    expect(html).toContain("AC Como");
    expect(html).toContain("Convocazione allenamento");
    expect(html).toContain("Inviata oggi alle 15:00");
    expect(html).toContain("Programma allenamento.pdf");
    expect(html).toContain("PDF · 240 KB");
    expect(html.indexOf("Convocazione allenamento")).toBeLessThan(html.indexOf("Il calcio che fa rete"));
    expect(html).toContain("Scopri il mondo PROLINK");
    expect(html).toContain("Hai già un account?");
    expect(html).toMatch(/<a href="footme:\/\/sign-in"[^>]*>Accedi<\/a>/);
    expect(html).not.toMatch(/hamburger|<nav|<script|recipient|audience|read_count|letture|destinatari/i);
    expect(html).toContain(`href="/c/${TOKEN}/attachments/${ATTACHMENT_ID}"`);
    // Il body arriva solo dalla RPC anon, senza sessione inoltrata.
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://db.example/rest/v1/rpc/fetch_public_communication");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer anon-key");
  });

  it("header: noindex, no-store, no-referrer, CSP senza script (§25, QA-085/086)", async () => {
    const { request } = setup(() => json(payload()));
    const res = await request(`/c/${TOKEN}`, { cookie: "sb-access-token=user-session" });

    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("content-security-policy")).toContain("script-src 'none'");
  });

  it("escape di titolo, corpo e nome file; gli a capo restano testo (QA-084)", async () => {
    const { request } = setup(() =>
      json(payload({
        attachments: [{ attachment_id: ATTACHMENT_ID, file_name: '<img src=x onerror=alert(1)>.pdf', is_available: true, mime_type: "application/pdf", size_bytes: 10 }],
        body: "<script>alert(1)</script>\njavascript:alert(2)",
        title: '"><svg onload=alert(1)>',
      })),
    );
    const html = await (await request(`/c/${TOKEN}`)).text();

    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<svg onload");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toMatch(/href="javascript:/);
  });

  it("token malformato, inesistente o con id: 404 identico senza dati (QA-074/083)", async () => {
    const { fetch, request } = setup(() => json({ status: "unavailable" }));

    for (const path of ["/c/short", "/c/" + "A".repeat(64), "/c/11111111-2222-4333-8444-555555555555"]) {
      const res = await request(path);
      expect(res.status).toBe(404);
      expect(await res.text()).toContain("Questa comunicazione non è disponibile.");
    }
    expect(fetch).not.toHaveBeenCalled();

    const res = await request(`/c/${TOKEN}`);
    const html = await res.text();
    expect(res.status).toBe(404);
    expect(html).toContain("Questa comunicazione non è disponibile.");
    expect(html).not.toContain("AC Como");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("errore di rete o 5xx: 503 con Riprova, distinto dall'indisponibilità", async () => {
    const { request } = setup(() => json({}, 500));
    const res = await request(`/c/${TOKEN}`);
    const html = await res.text();

    expect(res.status).toBe(503);
    expect(html).toContain("Non è stato possibile caricare la comunicazione.");
    expect(html).toContain(`href="/c/${TOKEN}"`);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("allegato non disponibile: riga senza link (§22, QA-088)", async () => {
    const { request } = setup(() =>
      json(payload({ attachments: [{ attachment_id: ATTACHMENT_ID, file_name: "Assente.pdf", is_available: false, mime_type: "application/pdf", size_bytes: 10 }] })),
    );
    const html = await (await request(`/c/${TOKEN}`)).text();

    expect(html).toContain("Allegato non disponibile");
    expect(html).not.toContain(`/attachments/${ATTACHMENT_ID}`);
  });

  it("solo GET/HEAD", async () => {
    const { request } = setup(() => json(payload()));
    expect((await request(`/c/${TOKEN}`, { method: "POST" })).status).toBe(405);
    const head = await request(`/c/${TOKEN}`, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });
});

describe("allegati pubblici (§22)", () => {
  it("passa dal gateway (token + asset), poi redirect alla signed URL breve", async () => {
    const { fetch, request } = setup(() => json(payload()), () => json({ status: "ok", url: "https://db.example/storage/v1/object/sign/x?token=t" }));
    const res = await request(`/c/${TOKEN}/attachments/${ATTACHMENT_ID}`);

    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://db.example/storage/v1/object/sign/x?token=t");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(fetch.mock.calls[0][0]).toBe("https://db.example/functions/v1/communication-attachment");
    expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toEqual({ attachment_id: ATTACHMENT_ID, token: TOKEN });
    expect((fetch.mock.calls[0][1].headers as Record<string, string>).Authorization).toBe("Bearer anon-key");
  });

  it("allegato di un'altra Communication o id non valido: 404; guasto del gateway: 503", async () => {
    const denied = setup(() => json(payload()), () => json({ status: "unavailable" }));
    expect((await denied.request(`/c/${TOKEN}/attachments/${ATTACHMENT_ID}`)).status).toBe(404);
    expect((await denied.request(`/c/${TOKEN}/attachments/../../etc`)).status).toBe(404);
    const broken = setup(() => json(payload()), () => json({ status: "error" }, 503));
    expect((await broken.request(`/c/${TOKEN}/attachments/${ATTACHMENT_ID}`)).status).toBe(503);
  });
});

describe("modello", () => {
  it("data nel fuso di Roma, relativa solo nel giorno pertinente (QA-009)", () => {
    expect(publicSentLabel(SENT_AT, new Date(NOW))).toBe("Inviata oggi alle 15:00");
    expect(publicSentLabel(SENT_AT, new Date("2026-12-19T09:00:00Z"))).toBe("Inviata ieri alle 15:00");
    expect(publicSentLabel(SENT_AT, new Date("2026-12-28T09:00:00Z"))).toBe("Inviata il 18 dic");
    expect(publicSentLabel("2026-12-17T23:30:00Z", new Date("2026-12-18T08:00:00Z"))).toBe("Inviata oggi alle 00:30");
  });

  it("parser: ignora campi interni e scarta payload incompleti", () => {
    const parsed = parsePublicCommunication({
      ...payload(),
      communication: { ...payload().communication, audience_label: "Prima squadra", read_count: 19, recipient_count: 26 },
    });
    expect(JSON.stringify(parsed)).not.toMatch(/Prima squadra|audience|recipient|read_?count/i);
    expect(parsePublicCommunication({ status: "unavailable" })).toBeNull();
    expect(parsePublicCommunication({ communication: { title: "x" }, status: "ok" })).toBeNull();
  });

  it("Accedi: login configurato se http(s), altrimenti l'app", () => {
    const base = { appScheme: "footme", platform: "other" as const, webOrigin: "" };
    expect(loginHref({ ...base, loginUrl: "https://prolink.example/accedi" })).toBe("https://prolink.example/accedi");
    expect(loginHref({ ...base, loginUrl: "javascript:alert(1)" })).toBe("footme://sign-in");
  });
});
