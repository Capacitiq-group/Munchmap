import { BRAND, SOCIAL_LINKS } from "./brand";
export { BRAND, SOCIAL_LINKS };

const NAVY = BRAND.colors.pennBlue;

export const TOKENS = {
  brand: NAVY,
  brandDark: NAVY,
  lime: BRAND.colors.coquelicot,
  cream: BRAND.colors.offWhite,
  charcoal: NAVY,
  surfaceDark: NAVY,
  textPrimary: NAVY,
  textSecondary: NAVY,
  success: "#137A4B",
  pending: "#F5B700",
  warn: "#F5B700",
  error: "#C8102E",
  border: "color-mix(in srgb, #0A1045 14%, #F5F5F0)",
  radius: { sm: "6px", md: "10px", lg: "16px" },
  shadow: { card: "0 1px 3px color-mix(in srgb, #0A1045 12%, transparent)" },
  font: { display: BRAND.fonts.display, body: BRAND.fonts.body, numeric: BRAND.fonts.body },
} as const;

export function BrandMark({
  icon, size = 40, asLink = true, linkUrl = "/", alt = "NUMO", className = "",
}: {
  icon?: keyof typeof BRAND.assets; size?: number; asLink?: boolean;
  linkUrl?: string; alt?: string; className?: string;
}) {
  return (
    <a href={asLink ? linkUrl : undefined} aria-label={alt}
      className={`inline-flex items-center justify-center rounded-lg ${className}`}
      style={{ backgroundColor: NAVY, padding: Math.round(size / 8) }}>
      <img src={icon ? BRAND.assets[icon] : BRAND.assets.logo} alt={alt}
        width={size} height={size} className="object-contain" style={{ width: size, height: size }} />
    </a>
  );
}

export function PoweredBy({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center gap-2 py-3 ${className}`} style={{ backgroundColor: NAVY }}>
      <span className="text-xs font-medium" style={{ color: BRAND.colors.offWhite }}>Powered by</span>
      <BrandMark size={32} linkUrl={BRAND.websiteUrl} />
    </div>
  );
}

export function SocialIcons({ className = "" }: { className?: string }) {
  return (
    <div className={`flex gap-2 ${className}`}>
      {SOCIAL_LINKS.map((s) => (
        <BrandMark key={s.name} icon={s.icon} size={20} linkUrl={s.href} alt={s.name} />
      ))}
    </div>
  );
}

export const BUTTON_STYLES = {
  primary: "bg-ink text-ink-contrast hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2",
  secondary: "bg-white text-stone-800 border border-stone-300 hover:bg-stone-100 disabled:text-stone-400 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-ink",
  tertiary: "bg-stone-100 text-brand-dark hover:bg-stone-200 disabled:text-stone-400 focus-visible:ring-2 focus-visible:ring-ink",
  ghost: "text-stone-700 hover:bg-stone-100 disabled:text-stone-300 focus-visible:ring-2 focus-visible:ring-stone-300",
  onDark: "text-white hover:bg-white/10 disabled:text-white/40 focus-visible:ring-2 focus-visible:ring-ink",
  danger: "bg-red-600 text-white hover:bg-red-800 disabled:bg-stone-300 focus-visible:ring-2 focus-visible:ring-ink",
} as const;

export function formatZar(cents: number): string {
  if (!Number.isFinite(cents) || !Number.isInteger(cents)) return "—";
  const abs = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}R${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function formatZarShort(cents: number): string {
  if (!Number.isFinite(cents) || !Number.isInteger(cents)) return "—";
  const rands = cents / 100;
  return Number.isInteger(rands) ? `R${rands}` : `R${rands.toFixed(2)}`;
}

const GOOD = "bg-green-100 text-green-800";
const WAIT = "bg-amber-100 text-amber-800";
const BAD = "bg-red-100 text-red-800";
const NEUTRAL = "bg-stone-100 text-stone-800";
const STATUS_STYLES: Record<string, string> = {
  active: GOOD, confirmed: GOOD, completed: GOOD, collected: GOOD, delivered: GOOD, ready: GOOD,
  submitted: WAIT, pending: WAIT, preparing: WAIT,
  cancelled: BAD, disputed: BAD, suspended: BAD, failed: BAD, rejected: BAD,
  draft: NEUTRAL,
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[status.toLowerCase()] ?? NEUTRAL}`}>
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6 ${className}`}>{children}</div>;
}

export function Button({
  children, variant = "primary", type = "button", className = "", ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON_STYLES }) {
  return (
    <button type={type} className={`inline-flex items-center justify-center min-h-11 rounded-xl px-5 py-2.5 text-sm font-semibold transition ${BUTTON_STYLES[variant]} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Field({ label, error, helper, children }: {
  label: string; error?: string; helper?: string; children: React.ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-2 block font-medium text-stone-700">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-red-700">{error}</span>
        : helper ? <span className="mt-1 block text-xs text-stone-500">{helper}</span> : null}
    </label>
  );
}

export function Input({ className = "", ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`min-h-12 w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-base text-stone-800 outline-none placeholder:text-stone-400 focus:border-ink focus:ring-2 focus:ring-ink sm:text-sm ${className}`} {...props} />;
}

export function Money({ cents, className = "" }: { cents: number; className?: string }) {
  return <span className={`tabular-nums ${className}`}>{formatZar(cents)}</span>;
}

export function FeeLine({ label, cents, muted = false }: { label: string; cents: number; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between py-0.5 text-sm">
      <span className={muted ? "text-stone-500" : "text-stone-700"}>{label}</span>
      <Money cents={cents} className={muted ? "text-stone-500" : "text-stone-800"} />
    </div>
  );
}

export function BrandFooter({ note }: { note: string }) {
  return (
    <footer className="flex flex-col items-center gap-3 px-4 py-8 text-center text-xs" style={{ backgroundColor: NAVY, color: BRAND.colors.offWhite }}>
      <BrandMark size={48} linkUrl={BRAND.websiteUrl} />
      <p>{note}</p>
      <SocialIcons />
    </footer>
  );
}
