/**
 * Site-wide env accessors for the marketing site. All values carry the
 * agreed defaults, so a bare `vite dev` renders the correct brand everywhere.
 * Server functions read these at CALL TIME (never module scope) so secrets
 * and overrides are never baked into a build.
 */

/** Canonical base of the marketing site (SEO tags, sitemap, JSON-LD). */
export function siteOrigin(): string {
  return (process.env.PUBLIC_SITE_URL ?? "https://numo.co.za").replace(/\/$/, "");
}

/** Customer app origin — landing CTAs deep-link here. */
export function customerAppUrl(): string {
  return (process.env.PUBLIC_APP_URL ?? "https://app.numo.co.za").replace(/\/$/, "");
}

export function contactEmail(): string {
  return process.env.PUBLIC_CONTACT_EMAIL || "hello@numo.co.za";
}

export function privacyEmail(): string {
  return process.env.PUBLIC_PRIVACY_EMAIL || "privacy@numo.co.za";
}

export function supportEmail(): string {
  return process.env.PUBLIC_SUPPORT_EMAIL || "support@numo.co.za";
}

export function adminNotificationEmail(): string {
  return process.env.ADMIN_NOTIFICATION_EMAIL || "hello@numo.co.za";
}

/** Resend sender (notification emails). Falls back to the brand address. */
export function resendFromEmail(): string {
  return process.env.RESEND_FROM_EMAIL || "hello@numo.co.za";
}

/** Salt for the lead ip_hash abuse counter. */
export function ipHashSalt(): string {
  return process.env.SESSION_SECRET || "numo-website-ip-salt";
}
