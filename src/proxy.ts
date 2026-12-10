import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/core/auth/constants";
import { THEME_SCRIPT } from "@/core/theme/theme-script";
import { matchProtectedPrefix } from "@/core/types/auth";
import { PRINT_FRAME_HEADER } from "@/core/lib/print-papers";
import {
  rememberedFilterAction,
  rememberedFilterCookie,
  type RememberedFilterPage,
} from "@/core/lib/remembered-filters";

/**
 * Coarse auth gate + CSP (Next.js 16 "proxy" convention). Runs in the EDGE runtime,
 * so it must stay free of Node-only code (no pg, no bcrypt, no DB). It:
 *   1. bounces obviously-anonymous visitors away from the panels (a fast UX guard —
 *      the REAL authorization is `requireRole()` server-side, never this proxy), and
 *   2. attaches an **enforced** Content-Security-Policy, in one of two strengths.
 *
 * Two policies, because a nonce and a prerendered page are mutually exclusive — see
 * `scriptSrc` below. Everything OUTSIDE `script-src` is identical and enforced on
 * every response.
 */

/** A 128-bit base64 nonce (Web Crypto — available in the Edge runtime). */
function makeNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

const isDev = process.env.NODE_ENV !== "production";

/**
 * The root layout's inline theme script is allowed by HASH, not by the per-request
 * nonce. It has to be: the root layout is static (so the marketing pages can be
 * prerendered), and a prerendered page cannot carry a per-request value. The script
 * is a constant, so its hash is too — computed once, then cached for the process.
 */
let themeScriptHash: string | null = null;

async function getThemeScriptHash(): Promise<string> {
  if (themeScriptHash) return themeScriptHash;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(THEME_SCRIPT),
  );
  themeScriptHash = `'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`;
  return themeScriptHash;
}

/**
 * Everything except `script-src`. Identical for both policies and enforced on every
 * response — these are the directives that cost nothing and were previously advisory:
 * `connect-src` bounds where a script could ship patient data, `form-action` where a
 * form could post it, `frame-ancestors` stops clickjacking and `base-uri` stops a
 * `<base>` tag re-pointing every relative script URL.
 *
 * Styles keep 'unsafe-inline' — Tailwind and the print `<style>` blocks need it, and
 * an injected STYLE is a far smaller prize than an injected script.
 * media/blob covers MediaRecorder audio; img data/blob covers avatars and previews.
 */
const COMMON_DIRECTIVES = [
  `default-src 'self'`,
  `style-src 'self' 'unsafe-inline'`,
  `img-src 'self' data: blob:`,
  `font-src 'self' data:`,
  `connect-src 'self'`,
  `media-src 'self' blob:`,
  `object-src 'none'`,
  // A PDF the browser built (the 54 mm token, 2026-12-11) is printed from a hidden
  // frame holding it as a blob: — a PDF keeps its own page size when printed, which a
  // web page cannot. Frames otherwise stay our own origin, as default-src had them.
  `frame-src 'self' blob:`,
  `base-uri 'self'`,
  `form-action 'self'`,
  `frame-ancestors 'none'`,
  // Kept on the ENFORCED policy deliberately: a directive with teeth still has to say
  // when it bit something, or a broken page is a mystery instead of a log line.
  `report-uri /api/csp-report`,
];

/**
 * `script-src`, in the only two shapes that actually work here.
 *
 * **A nonce and a PRERENDERED page are mutually exclusive.** Next applies nonces
 * during server rendering, from the request; a page generated at build time has no
 * request, so its ~13 chunk tags and ~36 inline flight scripts carry none. Under
 * 'strict-dynamic' the host-source 'self' is ignored, so all of them are refused —
 * measured, not assumed: enforcing the strict policy blanked every script on
 * `/privacy` AND on any 404, since `/_not-found` is prerendered too and any path can
 * reach it. Next's own docs say the same thing: nonces require that EVERY page be
 * dynamically rendered.
 *
 * So the strength is chosen by `matchProtectedPrefix` — the predicate that already
 * defines "this is a panel", which is why this needs no second list to drift:
 *
 * - **Panels** (`/admin`, `/clinic`) are dynamic by construction — every page reads
 *   the session — so they get the strict, nonce + 'strict-dynamic' policy. That is
 *   the whole patient-data surface, and it is where a strict script-src is worth
 *   most. Verified clean across the workspace.
 * - **Everything else** is public and may be prerendered, so it gets 'unsafe-inline'.
 *   Those pages render no user input at all, so the XSS surface they trade away is
 *   close to nil, while 'self' still refuses any third-party script.
 *
 * The public policy must carry NEITHER the nonce NOR the theme hash: under CSP3 the
 * presence of either DISABLES 'unsafe-inline', which would put us straight back to a
 * blank page. Adding the hash "for good measure" is the tempting mistake here.
 */
function scriptSrc(strict: false): string;
function scriptSrc(strict: true, nonce: string, scriptHash: string): string;
function scriptSrc(strict: boolean, nonce?: string, scriptHash?: string): string {
  // DEV also needs 'unsafe-eval' (HMR / React refresh) — excluded in prod so a real
  // eval is refused there.
  const dev = isDev ? " 'unsafe-eval'" : "";
  return strict
    ? `script-src 'self' 'nonce-${nonce}' ${scriptHash} 'strict-dynamic'${dev}`
    : `script-src 'self' 'unsafe-inline'${dev}`;
}

/**
 * The only responses our own pages may frame (see the end of `proxy`): a clinical file
 * in the viewer dialog, the letterhead preview on the admin clinic page, and the print
 * pages below.
 */
/**
 * The print pages, which a "Download" link loads in a hidden frame to make their PDF
 * (core/ui/download-link.tsx, 2026-10-15). Same-origin only, like the two above.
 * Keep in step with PRINT_PAGES in next.config.ts — the browser obeys the stricter.
 */
const PRINT_PAGES = [
  /^\/clinic\/patients\/[^/]+\/(statement|chart-print|estimate\/[^/]+)$/,
  /^\/clinic\/appointments\/[^/]+\/(invoice|token)$/,
  /^\/clinic\/invoices\/[^/]+\/print$/,
  /^\/clinic\/shares\/statement$/,
  /^\/clinic\/appointments\/print$/,
  /^\/admin\/finance\/invoices\/[^/]+\/print$/,
];

/**
 * List pages that open on Today and then remember the period the person picks, until
 * they sign out (owner's call, 2026-11-06; mechanism in core/lib/remembered-filters.ts).
 * Only the DATE filter is remembered — a search or a status narrowing is a question of
 * the moment, and coming back to a list silently still filtered by it would hide rows.
 */
const REMEMBERED_FILTER_PAGES: readonly RememberedFilterPage[] = [
  // The dashboard's period (Today / This month / 3 / 6 months / Year).
  { key: "dashboard", path: "/clinic", params: ["period"] },
  { key: "invoices", path: "/clinic/invoices", params: ["period", "from", "to"] },
  { key: "sales", path: "/clinic/sales", params: ["period", "from", "to"] },
  // `period` + `dir` name a relative window ("next 7 days") so it stays right on later
  // days; `from`/`to` alone are the dates the person picked. A queue view (`session`)
  // pins its own day and is neither saved nor restored.
  {
    key: "appointments",
    path: "/clinic/appointments",
    params: ["period", "dir", "from", "to"],
    ignoreWhen: ["session"],
  },
];

const isFrameableByUs = (path: string) =>
  path.startsWith("/api/clinical/attachment/") ||
  /^\/api\/admin\/clinics\/[^/]+\/letterhead-preview$/.test(path) ||
  PRINT_PAGES.some((re) => re.test(path));

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSessionCookie = request.cookies.has(SESSION_COOKIE_NAME);

  const protectedMatch = matchProtectedPrefix(pathname);
  if (protectedMatch && !hasSessionCookie) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("redirectTo", pathname);
    return NextResponse.redirect(url);
  }

  // Remembered list filters: put back the period the person last chose on this page,
  // or remember the one they just chose. A PREFETCH is never saved — Next loads links
  // before they are clicked (a calendar day, a dashboard tile), and remembering one of
  // those would change someone's filter without them doing anything.
  const rememberPage = hasSessionCookie
    ? REMEMBERED_FILTER_PAGES.find((p) => p.path === pathname)
    : undefined;
  let rememberValue: { name: string; value: string } | null = null;
  if (rememberPage) {
    const name = rememberedFilterCookie(rememberPage);
    const action = rememberedFilterAction(
      rememberPage,
      request.nextUrl.searchParams,
      request.cookies.get(name)?.value,
    );
    if (action?.kind === "restore") {
      const url = request.nextUrl.clone();
      url.search = action.params.toString();
      return NextResponse.redirect(url);
    }
    const isPrefetch =
      request.headers.has("next-router-prefetch") || request.headers.get("purpose") === "prefetch";
    if (action?.kind === "save" && !isPrefetch && action.value !== request.cookies.get(name)?.value) {
      rememberValue = { name, value: action.value };
    }
  }

  const requestHeaders = new Headers(request.headers);
  // Correlation id for observability: minted here so ONE id spans the proxy and
  // everything the Node runtime does for this request. Node-side entry points pick it
  // up via `withRequestContext` (core/observability/context.ts) — ALS can't cross the
  // Edge→Node boundary, so a header is the only thing that can. An id supplied by an
  // upstream proxy/load balancer is honoured so traces join up end to end.
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  requestHeaders.set("x-request-id", requestId);

  // Only a panel response gets a nonce, because only a panel response is guaranteed
  // to be server-rendered. Setting it elsewhere would just decorate tags that no
  // policy references — and on a prerendered page it cannot be applied at all.
  let policy: string;
  if (protectedMatch) {
    const nonce = makeNonce();
    // Next reads this to nonce its own framework scripts, chunks and inline styles.
    requestHeaders.set("x-nonce", nonce);
    policy = [scriptSrc(true, nonce, await getThemeScriptHash()), ...COMMON_DIRECTIVES].join("; ");
  } else {
    policy = [scriptSrc(false), ...COMMON_DIRECTIVES].join("; ");
  }

  // A clinical file (an x-ray, a PDF letter) is shown in a dialog on the patient page,
  // which needs it to be framed — by OUR pages only. Every other response stays
  // unframeable (clickjacking); next.config.ts relaxes X-Frame-Options for the same
  // path, and the two must agree or the browser obeys the stricter one.
  if (isFrameableByUs(pathname)) {
    policy = policy.replace("frame-ancestors 'none'", "frame-ancestors 'self'");
  }

  // A print page loaded only to print or make a PDF (a Print / Download / Save & print
  // button's hidden frame — `?print=<size>` or `?pdf=1`) is rendered WITHOUT the
  // workspace around it (src/app/clinic/layout.tsx). Booting the sidebar, search, tabs
  // and notices just to print one sheet cost ~2s of the frame's start-up, on the same
  // thread as the page that asked for the print (owner's report, 2026-10-18). Only the
  // proxy may say so: a value the browser sent is dropped, never trusted.
  requestHeaders.delete(PRINT_FRAME_HEADER);
  const search = request.nextUrl.searchParams;
  if (PRINT_PAGES.some((re) => re.test(pathname)) && (search.has("print") || search.get("pdf") === "1")) {
    requestHeaders.set(PRINT_FRAME_HEADER, "1");
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  if (rememberValue) {
    // No expiry: it is cleared at sign-in and sign-out (core/auth/session.ts), and a
    // browser-session cookie also goes when the browser closes, which is no loss.
    response.cookies.set(rememberValue.name, rememberValue.value, {
      httpOnly: true,
      sameSite: "lax",
      secure: !isDev,
      path: "/clinic",
    });
  }
  return response;
}

export const config = {
  // Run on everything except Next internals and static assets.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
