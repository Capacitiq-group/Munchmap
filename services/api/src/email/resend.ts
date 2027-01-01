/**
 * Resend transactional email — plain fetch, no SDK dependency.
 * Provider errors are logged server-side only and mapped to neutral results.
 */

export interface SendEmailInput {
  to?: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

export type EmailResult = { ok: true; id: string } | { ok: false; reason: "not_configured" | "rejected" | "unreachable" };

const CDN = "https://res.cloudinary.com/dewvhnks3/image/upload";
const LOGO = `${CDN}/v1798801317/1000141650_hqmves.png`;
const SITE = "https://numo.co.za";
const BODY = "font-family:Montserrat,sans-serif;color:#0A1045;";
const HEAD = "font-family:'Bebas Neue',sans-serif;font-weight:400;";

const ICONS: Array<[name: string, path: string, href: string]> = [
  ["LinkedIn", "v1798802278/1000141658_cltswf.png", "#"], // TODO: set when live
  ["TikTok", "v1798802288/1000141654_wwvexp.png", "#"], // TODO: set when live
  ["Instagram", "v1798802288/1000141655_jjz7vy.png", "#"], // TODO: set when live
  ["WhatsApp", "v1798802288/1000141656_q0ohto.png", "#"], // TODO: set when live
  ["Email", "v1798802288/1000141657_p6d2f8.png", "mailto:hello@numo.co.za"],
];

/** Escapes values that come from users or requests before they go into HTML. */
function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function logo(size: number): string {
  return `<a href="${SITE}"><img src="${LOGO}" alt="NUMO" width="${size}" style="vertical-align:middle;border:0;"></a>`;
}

type Tone = "success" | "pending" | "error";
const TONES: Record<Tone, string> = { success: "#137A4B", pending: "#F5B700", error: "#C8102E" };

function layout(title: string, bodyHtml: string, tone?: Tone): string {
  const icons = ICONS.map(
    ([name, path, href]) =>
      `<a href="${href}" style="display:inline-block;margin:0 6px;"><img src="${CDN}/${path}" alt="${name}" width="24" style="border:0;"></a>`,
  ).join("");

  return `<!doctype html><html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Montserrat:wght@400;700&display=swap" rel="stylesheet"></head>
<body style="${BODY}background:#F5F5F0;margin:0;padding:24px;">
<div style="max-width:520px;margin:0 auto;background:#F5F5F0;">
  <div style="background:#0A1045;padding:20px;text-align:center;">${logo(96)}</div>
  <div style="height:6px;background:${tone ? TONES[tone] : "#FF4000"};"></div>
  <div style="${BODY}padding:32px;">
    <h1 style="${HEAD}font-size:28px;margin:0 0 16px;">${esc(title)}</h1>
    ${bodyHtml}
    <p style="font-size:12px;margin-top:24px;">This email was sent by NUMO.</p>
  </div>
  <div style="${BODY}background:#0A1045;color:#F5F5F0;padding:20px;text-align:center;font-size:12px;">
    <div>Powered by ${logo(40)}</div>
    <div style="margin-top:12px;">${icons}</div>
  </div>
</div></body></html>`;
}

function button(url: string, label: string): string {
  return `<p><a href="${url}" style="display:inline-block;background:#FF4000;color:#0A1045;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700;">${label}</a></p>`;
}

export function verificationEmail(name: string, link: string): SendEmailInput {
  return {
    subject: "Confirm your email address",
    html: layout(
      "Confirm your email address",
      `<p>Hi ${esc(name)},</p><p>Confirm your email address to finish setting up your NUMO restaurant account. The link works for 24 hours.</p>${button(link, "Confirm email address")}`,
      "pending",
    ),
    text: `Confirm your email address: ${link} (valid 24 hours)`,
  };
}

export function passwordResetEmail(link: string): SendEmailInput {
  return {
    subject: "Reset your NUMO password",
    html: layout(
      "Reset your password",
      `<p>Someone requested a password reset for your NUMO account. The link works for 1 hour and can be used once.</p>${button(link, "Reset password")}<p>If this wasn't you, ignore this email.</p>`,
    ),
    text: `Reset your password: ${link} (valid 1 hour, single use)`,
  };
}

export function unfamiliarLoginEmail(device: string, location: string, occurredAt: string, securityLink: string): SendEmailInput {
  return {
    subject: "New sign in to your NUMO account",
    html: layout(
      "New sign in to your account",
      `<p>We noticed a sign in from a device we haven't seen before.</p>
       <ul><li>Time: ${esc(occurredAt)}</li><li>Device: ${esc(device)}</li><li>Approximate location: ${esc(location)}</li></ul>
       <p>If this was you, no action is needed. If not, change your password and enable an authenticator app.</p>${button(securityLink, "Review security")}`,
      "error",
    ),
    text: `New sign in at ${occurredAt} from ${device} (${location}). Review: ${securityLink}`,
  };
}

export function creditEarnedEmail(kind: "welcome" | "referral", amountRands: number): SendEmailInput {
  const subject =
    kind === "welcome" ? `Your R${amountRands} Numo Credits have landed` : `You earned R${amountRands} Numo Credits`;
  return {
    subject,
    html: layout(
      subject,
      `<p>Your Numo Credits are ready in the app. Use them on your next order — they combine with card payment.</p>`,
      "success",
    ),
    text: subject,
  };
}

export async function sendEmail(
  config: { apiKey: string; fromEmail: string; fromName: string; baseUrl?: string },
  input: SendEmailInput,
): Promise<EmailResult> {
  if (!config.apiKey || !config.fromEmail) {
    return { ok: false, reason: "not_configured" };
  }
  const base = (config.baseUrl ?? "https://api.resend.com").replace(/\/$/, "");
  // Bare HTML fragments from elsewhere get the branded header and footer.
  const html = input.html.startsWith("<!doctype") ? input.html : layout(input.subject, input.html);
  try {
    const res = await fetch(`${base}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${config.fromName} <${config.fromEmail}>`,
        to: [input.to],
        subject: input.subject,
        html,
        ...(input.text ? { text: input.text } : {}),
        ...(input.replyTo ? { reply_to: input.replyTo } : {}),
      }),
    });
    if (res.status >= 400) {
      console.error(`[email] Resend rejected send: ${res.status} ${await res.text()}`);
      return { ok: false, reason: "rejected" };
    }
    const body = (await res.json()) as { id?: string };
    return { ok: true, id: body.id ?? "" };
  } catch (error) {
    console.error("[email] Resend unreachable", error);
    return { ok: false, reason: "unreachable" };
  }
}
