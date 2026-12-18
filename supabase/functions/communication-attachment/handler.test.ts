import { describe, expect, it, vi } from "vitest";

import { createAttachmentGateway, SIGN_SECONDS } from "./handler";

const TOKEN = "ab".repeat(32);
const ID = "11111111-2222-4333-8444-555555555555";

function post(body: unknown, method = "POST") {
  return new Request("https://fn.example/communication-attachment", {
    body: method === "POST" ? JSON.stringify(body) : undefined,
    headers: { "content-type": "application/json" },
    method,
  });
}

describe("gateway allegati pubblici (DAS-REV-38 §22)", () => {
  it("token valido + allegato della sua Communication → signed URL breve", async () => {
    const resolvePath = vi.fn(async () => "club/asset.pdf");
    const sign = vi.fn(async () => "https://signed.example/x");
    const res = await createAttachmentGateway({ resolvePath, sign })(post({ attachment_id: ID, token: TOKEN }));

    expect(await res.json()).toEqual({ status: "ok", url: "https://signed.example/x" });
    expect(resolvePath).toHaveBeenCalledWith(TOKEN, ID);
    expect(sign).toHaveBeenCalledWith("club/asset.pdf", SIGN_SECONDS);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("token o id malformati: unavailable senza toccare il DB", async () => {
    const resolvePath = vi.fn();
    const gateway = createAttachmentGateway({ resolvePath, sign: vi.fn() });

    for (const body of [{ attachment_id: ID, token: "x" }, { attachment_id: "../x", token: TOKEN }, null]) {
      expect(await (await gateway(post(body))).json()).toEqual({ status: "unavailable" });
    }
    expect(resolvePath).not.toHaveBeenCalled();
  });

  it("asset non autorizzato o file assente: stesso unavailable", async () => {
    const denied = createAttachmentGateway({ resolvePath: async () => null, sign: vi.fn() });
    const missing = createAttachmentGateway({ resolvePath: async () => "p", sign: async () => null });

    expect(await (await denied(post({ attachment_id: ID, token: TOKEN }))).json()).toEqual({ status: "unavailable" });
    expect(await (await missing(post({ attachment_id: ID, token: TOKEN }))).json()).toEqual({ status: "unavailable" });
  });

  it("guasto del DB: 503 distinto; solo POST", async () => {
    const broken = createAttachmentGateway({ resolvePath: async () => { throw new Error("db"); }, sign: vi.fn() });
    expect((await broken(post({ attachment_id: ID, token: TOKEN }))).status).toBe(503);
    expect((await broken(post(null, "GET"))).status).toBe(405);
  });
});
