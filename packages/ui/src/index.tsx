/**
 * @munchmap/ui — small shared component set + formatting helpers.
 * Deliberately dependency-light (no component framework) so all three apps
 * can share it without pulling shadcn into the workspace core.
 */

/**
 * Design tokens (iteration-6 §7): consolidated so all three apps + the four
 * templates render from one source. Serif display for editorial/menu
 * headings, sans for UI/body, tabular numerals for prices/reports.
 */
export const TOKENS = {
  brand: "#0C453C",
  brandDark: "#08302a",
  lime: "#B8E62E",
  cream: "#F6F1E7",
  charcoal: "#222222",
  surfaceDark: "#161616",
  textPrimary: "#1c1917",
  textSecondary: "#78716c",
  success: "#16a34a",
  warn: "#d97706",
  error: "#dc2626",
  border: "#e7e5e4",
  radius: { sm: "6px", md: "10px", lg: "16px" },
  shadow: { card: "0 1px 3px rgba(0,0,0,0.08)" },
  font: {
    display: "'Playfair Display', Georgia, 'Times New Roman', serif",
    body: "Inter, system-ui, -apple-system, sans-serif",
    numeric: "Inter, system-ui, sans-serif; font-variant-numeric: tabular-nums",
  },
} as const;

/** Button hierarchy: primary / secondary / tertiary / ghost / danger. */
export const BUTTON_STYLES = {
  primary: "bg-[#0C453C] text-white hover:bg-[#08302a] disabled:bg-stone-300 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-[#B8E62E] focus-visible:ring-offset-2",
  secondary: "bg-white text-stone-800 border border-stone-300 hover:bg-stone-50 disabled:text-stone-400 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-[#0C453C]/40",
  tertiary: "bg-[#F6F1E7] text-[#0C453C] hover:bg-[#efe7d6] disabled:text-stone-400 focus-visible:ring-2 focus-visible:ring-[#0C453C]/40",
  ghost: "text-stone-600 hover:bg-stone-100 disabled:text-stone-300 focus-visible:ring-2 focus-visible:ring-stone-300",
  danger: "bg-red-600 text-white hover:bg-red-700 disabled:bg-red-300 focus-visible:ring-2 focus-visible:ring-red-400",
} as const;

export function formatZar(cents: number): string {
  if (!Number.isFinite(cents) || !Number.isInteger(cents)) {
    return "—";
  }
  const negative = cents < 0;
  const abs = Math.abs(cents);
  return `${negative ? "-" : ""}R${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function formatZarShort(cents: number): string {
  if (!Number.isFinite(cents) || !Number.isInteger(cents)) return "—";
  const rands = cents / 100;
  return Number.isInteger(rands) ? `R${rands}` : `R${rands.toFixed(2)}`;
}

const STATUS_STYLES: Record<string, string> = {
  active: "bg-green-100 text-green-800",
  submitted: "bg-blue-100 text-blue-800",
  confirmed: "bg-blue-100 text-blue-800",
  preparing: "bg-amber-100 text-amber-800",
  ready: "bg-amber-100 text-amber-800",
  completed: "bg-green-100 text-green-800",
  collected: "bg-green-100 text-green-800",
  delivered: "bg-green-100 text-green-800",
  cancelled: "bg-red-100 text-red-800",
  disputed: "bg-red-100 text-red-800",
  suspended: "bg-red-100 text-red-800",
  pending: "bg-stone-100 text-stone-700",
  draft: "bg-stone-100 text-stone-700",
};

export function StatusBadge({ status }: { status: string }) {
  const style = STATUS_STYLES[status.toLowerCase()] ?? "bg-stone-100 text-stone-700";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${style}`}>
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-stone-200 bg-white p-5 shadow-sm ${className}`}>{children}</div>;
}

export function Button({
  children,
  variant = "primary",
  type = "button",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "tertiary" | "ghost" | "danger" }) {
  return (
    <button type={type} className={`inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition ${BUTTON_STYLES[variant]}`} {...rest}>
      {children}
    </button>
  );
}

export function Field({
  label,
  error,
  helper,
  children,
}: {
  label: string;
  error?: string;
  helper?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-stone-700">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-red-600">{error}</span> : helper ? <span className="mt-1 block text-xs text-stone-500">{helper}</span> : null}
    </label>
  );
}



export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-[#0C453C] focus:ring-1 focus:ring-[#0C453C]"
      {...props}
    />
  );
}

export function Money({ cents, className = "" }: { cents: number; className?: string }) {
  return <span className={`font-mono ${className}`}>{formatZar(cents)}</span>;
}

export function FeeLine({ label, cents, muted = false }: { label: string; cents: number; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between py-0.5 text-sm">
      <span className={muted ? "text-stone-500" : "text-stone-700"}>{label}</span>
      <Money cents={cents} className={muted ? "text-stone-500" : "text-stone-800"} />
    </div>
  );
}
