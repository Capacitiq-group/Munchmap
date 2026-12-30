/**
 * @munchmap/ui — small shared component set + formatting helpers.
 * Deliberately dependency-light (no component framework) so all three apps
 * can share it without pulling shadcn into the workspace core.
 */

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
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  const styles = {
    primary: "bg-[#0C453C] text-white hover:bg-[#0a3a31]",
    secondary: "bg-white text-stone-800 border border-stone-300 hover:bg-stone-50",
    ghost: "text-stone-600 hover:bg-stone-100",
    danger: "bg-red-600 text-white hover:bg-red-700",
  } as const;
  return (
    <button type={type} className={`inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition ${styles[variant]}`} {...rest}>
      {children}
    </button>
  );
}

export function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-stone-700">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-red-600">{error}</span> : null}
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
