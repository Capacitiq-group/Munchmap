/**
 * NUMO Brand System (iteration-11 §2) — single source of truth for colors,
 * fonts, assets. Exported as CSS variables + JS constants. All apps import
 * from here; no hardcoded hex in app code.
 *
 * Rules: logo and social icons ALWAYS sit on Penn Blue (#0A1045) background
 * (BrandMark). Never on white/off-white without the navy wrapper.
 */

export const BRAND = {
  colors: {
    coquelicot: "#FF4000",
    pennBlue: "#0A1045",
    offWhite: "#F5F5F0",
    white: "#FFFFFF",
    textPrimary: "#1c1917",
    textSecondary: "#78716c",
    success: "#16a34a",
    warn: "#d97706",
    error: "#dc2626",
    border: "#e7e5e4",
  },
  fonts: {
    display: "'Bebas Neue', 'Oswald', 'Impact', sans-serif",
    body: "'Montserrat', 'Helvetica Neue', Arial, sans-serif",
    numeric: "'Montserrat', sans-serif; font-variant-numeric: tabular-nums",
  },
  assets: {
    logo: "https://res.cloudinary.com/dewvhnks3/image/upload/v1798801317/1000141650_hqmves.png",
    linkedin: "https://res.cloudinary.com/dewvhnks3/image/upload/v1798802278/1000141658_cltswf.png",
    tiktok: "https://res.cloudinary.com/dewvhnks3/image/upload/v1798802288/1000141654_wwvexp.png",
    instagram: "https://res.cloudinary.com/dewvhnks3/image/upload/v1798802288/1000141655_jjz7vy.png",
    whatsapp: "https://res.cloudinary.com/dewvhnks3/image/upload/v1798802288/1000141656_q0ohto.png",
    email: "https://res.cloudinary.com/dewvhnks3/image/upload/v1798802288/1000141657_p6d2f8.png",
  },
  websiteUrl: "https://numo.co.za",
} as const;

/** CSS custom properties injected by apps via a <style> block or Tailwind @theme. */
export const BRAND_CSS_VARS = `
:root {
  --numo-coquelicot: ${BRAND.colors.coquelicot};
  --numo-penn-blue: ${BRAND.colors.pennBlue};
  --numo-off-white: ${BRAND.colors.offWhite};
  --numo-font-display: ${BRAND.fonts.display};
  --numo-font-body: ${BRAND.fonts.body};
}
`;

/** Social icon links (placeholder # for not-yet-live platforms). */
export const SOCIAL_LINKS: Array<{ name: string; icon: keyof typeof BRAND.assets; href: string }> = [
  { name: "LinkedIn", icon: "linkedin", href: "#" /* TODO: set when live */ },
  { name: "TikTok", icon: "tiktok", href: "#" /* TODO: set when live */ },
  { name: "Instagram", icon: "instagram", href: "#" /* TODO: set when live */ },
  { name: "WhatsApp", icon: "whatsapp", href: "#" /* TODO: set when live */ },
  { name: "Email", icon: "email", href: "mailto:hello@numo.co.za" },
];
