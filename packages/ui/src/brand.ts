const CDN = "https://res.cloudinary.com/dewvhnks3/image/upload";

export const BRAND = {
  colors: { coquelicot: "#FF4000", pennBlue: "#0A1045", offWhite: "#F5F5F0" },
  fonts: { display: "'Bebas Neue', sans-serif", body: "'Montserrat', sans-serif" },
  assets: {
    logo: `${CDN}/v1798801317/1000141650_hqmves.png`,
    linkedin: `${CDN}/v1798802278/1000141658_cltswf.png`,
    tiktok: `${CDN}/v1798802288/1000141654_wwvexp.png`,
    instagram: `${CDN}/v1798802288/1000141655_jjz7vy.png`,
    whatsapp: `${CDN}/v1798802288/1000141656_q0ohto.png`,
    email: `${CDN}/v1798802288/1000141657_p6d2f8.png`,
  },
  websiteUrl: "https://numo.co.za",
} as const;

export const SOCIAL_LINKS: Array<{ name: string; icon: keyof typeof BRAND.assets; href: string }> = [
  { name: "LinkedIn", icon: "linkedin", href: "#" },
  { name: "TikTok", icon: "tiktok", href: "#" },
  { name: "Instagram", icon: "instagram", href: "#" },
  { name: "WhatsApp", icon: "whatsapp", href: "#" },
  { name: "Email", icon: "email", href: "mailto:hello@numo.co.za" },
];
