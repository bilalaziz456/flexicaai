/**
 * Transactional email templates — CORE, specialty-agnostic. Each returns
 * `{ subject, html, text }`; the HTML uses inline styles (email clients ignore <style>)
 * and every message ships a plain-text fallback. Pure (no DB / no server-only) so it's
 * trivially testable.
 */

const BRAND = "#0FB4BB"; // --brand-teal

const AUTOMATED_FOOTER = "This is an automated message from FlexicaAI. Please don't reply.";

function shell(bodyHtml: string, footer: string = AUTOMATED_FOOTER): string {
  return `<div style="margin:0;padding:24px;background:#f4f6f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0">
    <div style="background:${BRAND};padding:16px 24px"><span style="color:#ffffff;font-weight:700;font-size:18px;letter-spacing:.2px">FlexicaAI</span></div>
    <div style="padding:24px">${bodyHtml}</div>
    <div style="padding:16px 24px;border-top:1px solid #eef2f6;color:#94a3b8;font-size:12px">${footer}</div>
  </div>
</div>`;
}

export type BuiltEmail = { subject: string; html: string; text: string };

/**
 * A website contact-form enquiry, delivered to OUR inbox. Every field is typed by an
 * anonymous visitor, so all of it is escaped — a message is untrusted HTML otherwise.
 *
 * The footer says "reply to answer" rather than the automated "don't reply": the send
 * carries the visitor's address as Reply-To, so replying is exactly the right action.
 */
export function contactEnquiryEmail(args: {
  name: string;
  email: string;
  phone?: string;
  subject: string;
  message: string;
}): BuiltEmail {
  const { name, email, phone, subject: topic, message } = args;
  const subject = `Website enquiry: ${topic}`;
  const rows: [string, string | undefined][] = [
    ["Name", name],
    ["Email", email],
    ["Phone", phone],
    ["Subject", topic],
  ];
  const table = rows
    .filter(([, v]) => v)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 12px 4px 0;color:#64748b;font-size:13px;vertical-align:top">${k}</td><td style="padding:4px 0;font-size:14px">${escapeHtml(v!)}</td></tr>`,
    )
    .join("");
  const html = shell(
    `<p style="margin:0 0 16px;font-weight:600">New enquiry from the website contact form</p>
     <table style="border-collapse:collapse;margin:0 0 16px">${table}</table>
     <div style="white-space:pre-wrap;font-size:14px;line-height:1.5;padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #eef2f6">${escapeHtml(message)}</div>`,
    "Sent from the contact form on the FlexicaAI website. Reply to this email to answer the sender.",
  );
  const text = `New enquiry from the website contact form

${rows
  .filter(([, v]) => v)
  .map(([k, v]) => `${k}: ${v}`)
  .join("\n")}

${message}`;
  return { subject, html, text };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
