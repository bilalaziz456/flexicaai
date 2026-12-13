/** The reset token travels in this HTTP-only cookie (path /reset-password, ten
 *  minutes), never the address bar, where proxies and browser history would keep it.
 *  Kept out of `reset-actions.ts`: a "use server" file may export only actions, and a
 *  reader of this cookie must never be callable from the browser. */
export const RESET_COOKIE = "flx_reset";
