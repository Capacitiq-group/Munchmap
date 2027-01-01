/**
 * Order status timeline strip (iteration 3 §7): renders the step list from
 * lib/order-timeline.ts, including the pay-at-till states.
 */
import { orderTimeline } from "../lib/order-timeline";

export function StatusTimeline({ status, deliveryMode }: { status: string; deliveryMode: string }) {
  const { steps, terminal } = orderTimeline(status, deliveryMode);
  if (terminal) {
    return (
      <p className="rounded-lg bg-stone-100 px-3 py-2 text-sm font-medium text-stone-700">
        {terminal} — no further tracking.
      </p>
    );
  }
  if (steps.length === 0) return null;
  return (
    <ol className="mt-2 flex flex-col gap-1.5" aria-label="Order status timeline">
      {steps.map((step) => (
        <li key={step.key} className="flex items-center gap-2 text-sm">
          <span
            aria-hidden={true}
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
              step.current
                ? "bg-brand text-white"
                : step.done
                  ? "bg-brand-soft text-[#FF4000]"
                  : "border border-stone-300 bg-white text-stone-300"
            }`}
          >
            {step.done ? "✓" : step.current ? "•" : ""}
          </span>
          <span className={step.current ? "font-semibold text-stone-800" : step.done ? "text-stone-600" : "text-stone-400"}>
            {step.label}
            {step.current ? " (now)" : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}
