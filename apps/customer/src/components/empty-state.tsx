/**
 * Friendly empty states (iteration 6 §B9): one illustration-lite block used
 * by favourites, orders, credits, discover/search results and support
 * requests. Illustration-lite = a big soft glyph tile, a title, a line of
 * copy and an optional call to action — no external images.
 */
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";

export function EmptyState({
  glyph,
  title,
  message,
  action,
  className = "",
}: {
  /** One emoji-free glyph — a plain unicode shape rendered large + soft. */
  glyph: string;
  title: string;
  message: string;
  /** Optional CTA; `{ label, to }` renders a router Link. */
  action?: { label: string; to: string };
  className?: string;
}) {
  return (
    <div
      data-empty-state={title}
      className={`flex flex-col items-center rounded-2xl border border-dashed border-stone-300 bg-white px-6 py-10 text-center ${className}`}
    >
      <span
        aria-hidden={true}
        className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-soft text-3xl text-[#FF4000]"
      >
        {glyph}
      </span>
      <h3 className="mt-4 text-base font-semibold text-stone-800">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-stone-500">{message}</p>
      {action ? (
        <Link
          to={action.to}
          className="mt-4 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
        >
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}

/** Convenience wrappers so each surface keeps consistent copy. */
export function EmptyFavourites(): ReactNode {
  return (
    <EmptyState
      glyph="♡"
      title="No favourites yet"
      message="Tap the heart on any restaurant or dish to save it here for quick ordering."
      action={{ label: "Browse Discover", to: "/discover" }}
    />
  );
}

export function EmptyOrders(): ReactNode {
  return (
    <EmptyState
      glyph="◎"
      title="No orders yet"
      message="Your order tracking, receipts and reviews will appear here after your first checkout."
      action={{ label: "Find a kitchen", to: "/discover" }}
    />
  );
}

export function EmptyCredits(): ReactNode {
  return (
    <EmptyState
      glyph="◆"
      title="No credits earned yet"
      message="Munch Credits arrive from referrals and champion activity — they apply to fees, delivery and food at checkout."
      action={{ label: "See how referrals work", to: "/account" }}
    />
  );
}

export function EmptyResults(): ReactNode {
  return (
    <EmptyState
      glyph="⌕"
      title="Nothing here yet"
      message="No kitchens match these filters — try widening your area, cuisine or price band."
      action={{ label: "Reset to all kitchens", to: "/discover" }}
    />
  );
}

export function EmptySupportRequests(): ReactNode {
  return (
    <EmptyState
      glyph="✉"
      title="No support requests yet"
      message="When something goes wrong with an order or payment, raise it here and track the response."
      action={{ label: "Check my orders", to: "/order-status" }}
    />
  );
}
