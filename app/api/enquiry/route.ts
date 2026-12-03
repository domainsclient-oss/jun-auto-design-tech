import { sendEnquiryEmail } from "@/lib/enquiry-email";
import { appendEnquiryRow } from "@/lib/google-sheets";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[+\d][\d\s()-]{6,19}$/;

// Same limits as the form fields.
const LIMITS = { name: 100, company: 120, email: 254, phone: 20, service: 60, message: 2000 } as const;
type Field = keyof typeof LIMITS;

/** Receives the contact form, saves it as a row in the enquiries Google Sheet and emails it to the team. */
export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  // Honeypot filled in: a bot. Pretend it worked and save nothing.
  if (typeof body.website === "string" && body.website) return Response.json({ ok: true });

  const field = (name: Field) => (typeof body[name] === "string" ? (body[name] as string).trim().slice(0, LIMITS[name]) : "");
  const enquiry = {
    name: field("name"),
    company: field("company"),
    email: field("email"),
    phone: field("phone"),
    service: field("service"),
    message: field("message"),
  };

  // Check again on the server; the browser's checks can be skipped.
  if (!enquiry.name || !EMAIL_PATTERN.test(enquiry.email) || enquiry.message.length < 10 ||
      (enquiry.phone && !PHONE_PATTERN.test(enquiry.phone))) {
    return Response.json({ error: "Please check the form and try again." }, { status: 400 });
  }

  const submitted = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });

  // Save to the Sheet and email the team at the same time.
  const [saved, emailed] = await Promise.allSettled([
    appendEnquiryRow([
      submitted,
      enquiry.name,
      enquiry.company,
      enquiry.email,
      enquiry.phone,
      enquiry.service,
      enquiry.message,
    ]),
    sendEnquiryEmail({ submitted, ...enquiry }),
  ]);
  if (saved.status === "rejected") console.error("Could not save enquiry to Google Sheets:", saved.reason);
  if (emailed.status === "rejected") console.error("Could not email enquiry:", emailed.reason);

  // The enquiry has reached the team if either worked; only report an error when both failed.
  if (saved.status === "rejected" && emailed.status === "rejected") {
    return Response.json({ error: "We could not send your enquiry right now." }, { status: 502 });
  }
  return Response.json({ ok: true });
}
