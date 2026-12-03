/**
 * Server-only helper that appends a row to the enquiries Google Sheet with a service account.
 * Reads GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY, GOOGLE_SHEET_ID and (optional)
 * GOOGLE_SHEET_TAB_NAME from the environment.
 * Uses Node's crypto to sign the Google login, so no extra packages are needed.
 */
import { createSign } from "node:crypto";

const SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

type Credentials = { email: string; privateKey: string; sheetId: string };

function readCredentials(): Credentials {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  // Keys pasted on one line carry literal "\n"; turn them back into line breaks. Surrounding
  // quotes pasted into a dashboard (e.g. Vercel) are dropped.
  const privateKey = process.env.GOOGLE_PRIVATE_KEY?.trim()
    .replace(/^"|"$/g, "")
    .replace(/\\n/g, "\n")
    .trim();
  const sheetId = process.env.GOOGLE_SHEET_ID?.trim();
  if (!email || !privateKey || !sheetId) {
    throw new Error("Google Sheets settings are missing. Check GOOGLE_SERVICE_ACCOUNT_EMAIL, GOOGLE_PRIVATE_KEY and GOOGLE_SHEET_ID.");
  }
  return { email, privateKey, sheetId };
}

const base64url = (input: string | Buffer) => Buffer.from(input).toString("base64url");

// Access tokens last an hour; reuse one until shortly before it expires.
let cachedToken: { value: string; expiresAt: number } | null = null;

async function getAccessToken({ email, privateKey }: Credentials): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt - 60 > now) return cachedToken.value;

  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({ iss: email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const signature = createSign("RSA-SHA256").update(`${header}.${claims}`).sign(privateKey);
  const assertion = `${header}.${claims}.${base64url(signature)}`;

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Google login failed (${response.status}): ${await response.text()}`);
  const { access_token, expires_in } = (await response.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: access_token, expiresAt: now + expires_in };
  return access_token;
}

async function sheetsRequest(path: string, init: RequestInit = {}) {
  const credentials = readCredentials();
  const token = await getAccessToken(credentials);
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${credentials.sheetId}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Google Sheets request failed (${response.status}): ${await response.text()}`);
  return response.json();
}

export const ENQUIRY_HEADERS = ["Submitted (IST)", "Name", "Company", "Email", "Phone", "Service", "Message"];

/** A range on the tab named in GOOGLE_SHEET_TAB_NAME, or on the first tab when it is not set. */
function tabRange(cells: string) {
  const tab = process.env.GOOGLE_SHEET_TAB_NAME?.trim();
  // Tab names are quoted, with any ' inside doubled, so names with spaces work.
  return encodeURIComponent(tab ? `'${tab.replace(/'/g, "''")}'!${cells}` : cells);
}

/**
 * Adds one row to the enquiries tab. Values are stored as plain text (RAW), so nothing a
 * visitor types is ever run as a spreadsheet formula. A header row is written first if the
 * tab is empty.
 */
export async function appendEnquiryRow(values: string[]) {
  const firstRow = (await sheetsRequest(`/values/${tabRange("A1:G1")}`)) as { values?: string[][] };
  const rows = firstRow.values?.length ? [values] : [ENQUIRY_HEADERS, values];
  await sheetsRequest(`/values/${tabRange("A1")}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: "POST",
    body: JSON.stringify({ values: rows }),
  });
}
