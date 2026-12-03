/**
 * Server-only helper that emails a new enquiry to the company through Resend.
 * Reads RESEND_API_KEY, FROM_EMAIL (on a domain verified in Resend) and ADMIN_EMAIL from the environment.
 */
import { siteConfig } from "@/lib/site";

export type Enquiry = {
  submitted: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  service: string;
  message: string;
};

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function sendEnquiryEmail(enquiry: Enquiry) {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.FROM_EMAIL?.trim();
  const to = process.env.ADMIN_EMAIL?.trim();
  if (!apiKey || !from || !to) {
    throw new Error("Email settings are missing. Check RESEND_API_KEY, FROM_EMAIL and ADMIN_EMAIL.");
  }

  const rows: [string, string][] = [
    ["Name", enquiry.name],
    ["Company", enquiry.company || "-"],
    ["Email", enquiry.email],
    ["Phone", enquiry.phone || "-"],
    ["Service", enquiry.service || "-"],
    ["Submitted", `${enquiry.submitted} IST`],
  ];

  const html = `
<div style="font-family:Arial,Helvetica,sans-serif;color:#1a1b1f;max-width:600px">
  <h2 style="margin:0 0 4px">New website enquiry</h2>
  <p style="margin:0 0 20px;color:#5c5f66">${escapeHtml(siteConfig.name)}</p>
  <table cellpadding="8" style="border-collapse:collapse;width:100%">
    ${rows
      .map(
        ([label, value]) =>
          `<tr><td style="border-bottom:1px solid #e5e5e5;color:#5c5f66;width:120px;vertical-align:top">${label}</td><td style="border-bottom:1px solid #e5e5e5">${escapeHtml(value)}</td></tr>`,
      )
      .join("")}
  </table>
  <h3 style="margin:24px 0 8px">Message</h3>
  <p style="margin:0;white-space:pre-wrap">${escapeHtml(enquiry.message)}</p>
  <p style="margin:24px 0 0;color:#5c5f66;font-size:13px">Reply to this email to answer ${escapeHtml(enquiry.name)} directly.</p>
</div>`;

  const text = [
    `New website enquiry - ${siteConfig.name}`,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    "Message:",
    enquiry.message,
  ].join("\n");

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `${siteConfig.name} <${from}>`,
      to: [to],
      reply_to: enquiry.email,
      subject: `New enquiry from ${enquiry.name} - ${siteConfig.name}`,
      html,
      text,
    }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Resend request failed (${response.status}): ${await response.text()}`);
}
