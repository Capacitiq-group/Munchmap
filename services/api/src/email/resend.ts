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

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;background:#f4f6f5;padding:24px;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;">
    <h1 style="color:#0C453C;font-size:18px;margin:0 0 16px;">MunchMap</h1>
    <h2 style="font-size:16px;margin:0 0 12px;">${title}</h2>
    ${bodyHtml}
    <p style="color:#777;font-size:12px;margin-top:24px;">You received this because someone used this address for a MunchMap account.</p>
  </div></body></html>`;
}

function button(url: string, label: string): string {
  return `<p><a href="${url}" style="display:inline-block;background:#0C453C;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;">${label}</a></p>`;
}

export function verificationEmail(name: string, link: string): SendEmailInput {
  return {
    subject: "Confirm your email address",
    html: layout(
      "Confirm your email address",
      `<p>Hi ${name},</p><p>Confirm your email address to finish setting up your MunchMap restaurant account. The link works for 24 hours.</p>${button(link, "Confirm email address")}`,
    ),
    text: `Confirm your email address: ${link} (valid 24 hours)`,
  };
}

export function passwordResetEmail(link: string): SendEmailInput {
  return {
    subject: "Reset your MunchMap password",
    html: layout(
      "Reset your password",
      `<p>Someone requested a password reset for your MunchMap account. The link works for 1 hour and can be used once.</p>${button(link, "Reset password")}<p>If this wasn't you, ignore this email.</p>`,
    ),
    text: `Reset your password: ${link} (valid 1 hour, single use)`,
  };
}

export function unfamiliarLoginEmail(device: string, location: string, occurredAt: string, securityLink: string): SendEmailInput {
  return {
    subject: "New sign in to your MunchMap account",
    html: layout(
      "New sign in to your account",
      `<p>We noticed a sign in from a device we haven't seen before.</p>
       <ul><li>Time: ${occurredAt}</li><li>Device: ${device}</li><li>Approximate location: ${location}</li></ul>
       <p>If this was you, no action is needed. If not, change your password and enable an authenticator app.</p>${button(securityLink, "Review security")}`,
    ),
    text: `New sign in at ${occurredAt} from ${device} (${location}). Review: ${securityLink}`,
  };
}

export function creditEarnedEmail(kind: "welcome" | "referral", amountRands: number): SendEmailInput {
  const subject =
    kind === "welcome" ? `Your R${amountRands} Munch Credits have landed` : `You earned R${amountRands} Munch Credits`;
  return {
    subject,
    html: layout(
      subject,
      `<p>Your Munch Credits are ready in the app. Use them on your next order — they combine with card payment.</p>`,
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
  try {
    const res = await fetch(`${base}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${config.fromName} <${config.fromEmail}>`,
        to: [input.to],
        subject: input.subject,
        html: input.html,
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
