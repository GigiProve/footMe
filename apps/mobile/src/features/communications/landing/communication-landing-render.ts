/**
 * HTML della pagina pubblica di una Comunicazione (DAS-REV-38 §21, §25;
 * screen 11).
 *
 * Stringhe pure, nessun DOM, nessuno script: la pagina è statica e la CSP non
 * ammette script. Mobile-first, colonna centrata, il contenuto prima
 * dell'invito a scoprire PROLINK (§21). Wordmark PROLINK tipografico, niente
 * logo grafico, hamburger o navigazione aggiunta.
 *
 * Sicurezza (§25): ogni testo dinamico passa da `escapeHtml`, il corpo
 * conserva gli a capo via CSS (`white-space: pre-line`) senza interpretare
 * markup né creare link; nessun dato interno in attributi o metadata. I meta
 * social usano solo Società e titolo (campi pubblici autorizzati).
 */
import { escapeHtml as e } from "../../dashboard/events/landing/landing-render";
import type { CtaTarget } from "../../dashboard/events/landing/landing-model";
import {
  COMMUNICATION_LANDING_COPY as COPY,
  attachmentHref,
  publicSentLabel,
  type PublicCommunication,
} from "./communication-landing-model";

const STYLE = `
:root{--text:#111111;--meta:#686868;--blue:#1B4FD8;--border:#E5E7EB;--divider:#EEF0F3;--card:#F4F5F7;--pdf:#C62828;--bg:#FFFFFF}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-size:15px;line-height:1.45;overflow-wrap:anywhere}
main{max-width:480px;margin:0 auto;padding:16px 16px calc(32px + env(safe-area-inset-bottom))}
.wordmark{margin:4px 0 20px;font-size:20px;font-weight:900;letter-spacing:.02em}
.club{display:flex;align-items:center;gap:10px;margin:0 0 14px}
.club-logo,.club-initial{width:40px;height:40px;border-radius:50%;flex:none}
.club-logo{object-fit:contain;border:1px solid var(--border);background:var(--bg)}
.club-initial{display:flex;align-items:center;justify-content:center;background:var(--card);border:1px solid var(--border);color:var(--meta);font-weight:700}
.club-name{display:flex;align-items:center;gap:4px;font-weight:700}
.club-kind{color:var(--meta);font-size:13px}
.verified{flex:none}
h1{margin:0;font-size:22px;line-height:1.25;font-weight:800}
.sent{margin:2px 0 14px;color:var(--meta);font-size:14px}
.body{margin:0 0 18px;white-space:pre-line}
h2{margin:0 0 8px;font-size:15px;font-weight:700}
.files{margin:0 0 20px;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
.file{display:flex;align-items:center;gap:12px;min-height:56px;padding:10px 14px;border:1px solid var(--border);border-radius:16px;color:var(--text);text-decoration:none}
.file:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.file-kind{flex:none;display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:8px;border:1px solid var(--pdf);color:var(--pdf);font-size:10px;font-weight:800}
.file-kind.off{border-color:var(--border);color:var(--meta)}
.file-text{flex:1;min-width:0}
.file-name{display:block;font-weight:600}
.file-meta{display:block;color:var(--meta);font-size:13px}
.file-action{flex:none;color:var(--blue)}
hr{border:0;border-top:1px solid var(--divider);margin:8px 0 18px}
.pitch h2{margin:0 0 4px;font-size:18px;font-weight:800}
.pitch p{margin:0 0 14px;color:var(--meta);font-size:14px}
.btn{display:flex;align-items:center;justify-content:center;width:100%;min-height:44px;padding:10px 20px;border-radius:999px;border:1px solid var(--blue);background:var(--blue);color:#FFFFFF;font:inherit;font-weight:700;text-decoration:none}
.btn:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.btn-disabled{background:var(--card);border-color:var(--border);color:var(--meta)}
.stores{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 0;padding:0;list-style:none}
.stores li{flex:1 1 140px}
.stores a{background:var(--bg);color:var(--blue)}
.login{margin:12px 0 0;text-align:center;font-size:14px;color:var(--blue)}
.login a{color:var(--blue);font-weight:700}
.note{margin:6px 0 0;color:var(--meta);font-size:13px;text-align:center}
.empty{display:flex;flex-direction:column;align-items:center;text-align:center;padding:64px 8px 24px}
.empty-icon{display:flex;align-items:center;justify-content:center;width:56px;height:56px;border-radius:50%;background:var(--card);color:var(--meta);font-size:24px;font-weight:800;margin-bottom:16px}
.empty p{margin:0;color:var(--meta)}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;

const VERIFIED =
  `<svg class="verified" viewBox="0 0 24 24" width="16" height="16" role="img" aria-label="${COPY.verified}" focusable="false"><circle cx="12" cy="12" r="11" fill="#1B4FD8"/><path d="M7.5 12.3l3 3 6-6.3" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const DOWNLOAD =
  '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 4v11"/><path d="M7 10.5l5 5 5-5"/><path d="M5 20h14"/></svg>';

type Head = { description: string; ogTitle?: string; title: string };

function shell(head: Head, body: string): string {
  const meta = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    '<meta name="color-scheme" content="light">',
    '<meta name="format-detection" content="telephone=no">',
    '<meta name="robots" content="noindex, nofollow">',
    '<meta name="referrer" content="no-referrer">',
    `<title>${e(head.title)}</title>`,
    `<meta name="description" content="${e(head.description)}">`,
    ...(head.ogTitle
      ? [
          '<meta property="og:type" content="article">',
          `<meta property="og:site_name" content="${COPY.brand}">`,
          `<meta property="og:title" content="${e(head.ogTitle)}">`,
          `<meta property="og:description" content="${e(head.description)}">`,
          '<meta name="twitter:card" content="summary">',
          `<meta name="twitter:title" content="${e(head.ogTitle)}">`,
        ]
      : []),
  ];

  return [
    "<!doctype html>",
    '<html lang="it">',
    `<head>\n${meta.join("\n")}\n<style>${STYLE}</style>\n</head>`,
    "<body>",
    `<main>\n<p class="wordmark">${COPY.brand}</p>\n${body}\n</main>`,
    "</body>",
    "</html>",
  ].join("\n");
}

function cta(label: string, target: CtaTarget): string {
  if (target.kind === "link") {
    return `<a class="btn" href="${e(target.href)}" rel="noopener noreferrer">${e(label)}</a>`;
  }

  if (target.kind === "stores") {
    const items = target.links
      .map((link) => `<li><a class="btn" href="${e(link.href)}" rel="noopener noreferrer">${e(link.label)}</a></li>`)
      .join("");
    return `<a class="btn" href="#prolink-stores">${e(label)}</a><ul class="stores" id="prolink-stores">${items}</ul>`;
  }

  return `<span class="btn btn-disabled" role="link" aria-disabled="true">${e(label)}</span><p class="note">${e(target.reason)}</p>`;
}

export type CommunicationLandingView = {
  communication: PublicCommunication;
  discover: CtaTarget;
  loginHref: string;
  now: Date;
  token: string;
};

function attachmentsBlock(view: CommunicationLandingView): string {
  const files = view.communication.attachments;
  if (!files.length) return "";

  const rows = files
    .map((file) => {
      const kind = e(file.meta.split(" · ")[0] ?? "");

      if (!file.isAvailable) {
        return `<li><div class="file" aria-label="${e(file.fileName)}, ${COPY.attachmentUnavailable}"><span class="file-kind off" aria-hidden="true">${kind}</span><span class="file-text"><span class="file-name">${e(file.fileName)}</span><span class="file-meta">${COPY.attachmentUnavailable}</span></span></div></li>`;
      }

      return `<li><a class="file" href="${e(attachmentHref(view.token, file.attachmentId))}" rel="nofollow noopener" aria-label="Apri ${e(file.fileName)}, ${e(file.meta)}"><span class="file-kind" aria-hidden="true">${kind}</span><span class="file-text"><span class="file-name">${e(file.fileName)}</span><span class="file-meta">${e(file.meta)}</span></span><span class="file-action">${DOWNLOAD}</span></a></li>`;
    })
    .join("");

  return `<h2>${COPY.attachments}</h2><ul class="files">${rows}</ul>`;
}

export function renderCommunicationLanding(view: CommunicationLandingView): string {
  const { communication: c } = view;
  const initial = e(c.society.name.trim().charAt(0).toUpperCase());
  const logo = c.society.logoUrl
    ? `<img class="club-logo" src="${e(c.society.logoUrl)}" alt="" width="40" height="40" decoding="async" referrerpolicy="no-referrer">`
    : `<span class="club-initial" aria-hidden="true">${initial}</span>`;

  const body = [
    `<div class="club">${logo}<div><span class="club-name">${e(c.society.name)}${c.society.isVerified ? VERIFIED : ""}</span><span class="club-kind">${COPY.society}</span></div></div>`,
    `<h1>${e(c.title)}</h1>`,
    `<p class="sent">${e(publicSentLabel(c.publishedAt, view.now))}</p>`,
    `<p class="body">${e(c.body)}</p>`,
    attachmentsBlock(view),
    "<hr>",
    `<section class="pitch"><h2>${COPY.pitchTitle}</h2><p>${COPY.pitchBody}</p>${cta(COPY.discover, view.discover)}<p class="login">${COPY.haveAccount} <a href="${e(view.loginHref)}" rel="noopener noreferrer">${COPY.login}</a></p></section>`,
  ]
    .filter(Boolean)
    .join("\n");

  return shell(
    {
      description: c.society.name,
      ogTitle: `${c.society.name} — ${c.title}`,
      title: `${c.title} – ${c.society.name}`,
    },
    body,
  );
}

/** §21, QA-083: identica per token inesistente, revocato o non più condivisibile. */
export function renderCommunicationUnavailable(discover: CtaTarget): string {
  return shell(
    { description: COPY.unavailable, title: `${COPY.unavailable} – ${COPY.brand}` },
    `<div class="empty"><span class="empty-icon" aria-hidden="true">!</span><p>${COPY.unavailable}</p></div>${cta(COPY.discover, discover)}`,
  );
}

/** Errore temporaneo (rete, 5xx): distinto dall'indisponibilità, con Riprova (§21). */
export function renderCommunicationLoadError(retryHref: string): string {
  return shell(
    { description: COPY.loadError, title: COPY.brand },
    `<div class="empty" role="alert"><span class="empty-icon" aria-hidden="true">!</span><p>${COPY.loadError}</p></div><a class="btn" href="${e(retryHref)}">${COPY.retry}</a>`,
  );
}
