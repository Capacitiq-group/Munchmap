import { BRAND } from "@numo/ui";
import { Link } from "@tanstack/react-router";
import { contactEmail, privacyEmail, supportEmail } from "../lib/site";

export function SiteFooter() {
  return (
    <footer className="bg-brand-dark text-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3">
        <div>
          <img src={BRAND.assets.logo} alt="NUMO" width={64} height={64} className="h-16 w-16 object-contain" />
          <p className="mt-2 max-w-xs text-sm text-white/80">
            Local food, fair to restaurants. A subscription, not a commission.
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-white/60">Explore</p>
          <ul className="mt-2 space-y-1 text-sm text-white/80">
            <li><Link to="/for-restaurants" className="hover:text-[#FF4000] hover:underline">For restaurants</Link></li>
            <li><Link to="/pricing" className="hover:text-[#FF4000] hover:underline">Pricing</Link></li>
            <li><Link to="/how-it-works" className="hover:text-[#FF4000] hover:underline">How it works</Link></li>
            <li><Link to="/waitlist" className="hover:text-[#FF4000] hover:underline">Join the waitlist</Link></li>
            <li><Link to="/contact" className="hover:text-[#FF4000] hover:underline">Contact</Link></li>
          </ul>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-white/60">Legal &amp; contact</p>
          <ul className="mt-2 space-y-1 text-sm text-white/80">
            <li><Link to="/legal/terms" className="hover:text-[#FF4000] hover:underline">Terms</Link></li>
            <li><Link to="/legal/privacy" className="hover:text-[#FF4000] hover:underline">Privacy</Link></li>
            <li><Link to="/legal/paia" className="hover:text-[#FF4000] hover:underline">PAIA</Link></li>
            <li><Link to="/legal/refund" className="hover:text-[#FF4000] hover:underline">Refund policy</Link></li>
            <li><a href={`mailto:${contactEmail()}`} className="hover:text-[#FF4000] hover:underline">{contactEmail()}</a></li>
            <li><a href={`mailto:${supportEmail()}`} className="hover:text-[#FF4000] hover:underline">{supportEmail()}</a></li>
            <li><a href={`mailto:${privacyEmail()}`} className="hover:text-[#FF4000] hover:underline">{privacyEmail()}</a></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/15 py-4 text-center text-xs text-white/60">
        © {new Date().getFullYear()} NUMO · South Africa · Restaurants keep 100% of food revenue. We charge a subscription, not commission.
      </div>
    </footer>
  );
}
