#!/usr/bin/env node
/**
 * Brand codemod (iteration-12 §2.1). One-shot mechanical rewrite:
 *
 *   stone-N classes  -> semantic brand tokens (identical computed values —
 *                       theme.css maps stone-N to navy mixes, and the new
 *                       tokens carry exactly those mixes)
 *   bg-[#0A1045] etc -> brand token classes
 *
 * Processes app + ui sources AND their tests (tests may assert classes).
 * theme.css / brand.ts / status.ts are untouched (they ARE the tokens).
 * Run once: node scripts/brand-codemod.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const FILES = execSync(
  `find apps/customer/src apps/restaurant/src apps/admin/src apps/website/src apps/*/test packages/ui/src -type f \\( -name "*.tsx" -o -name "*.ts" \\) 2>/dev/null | grep -vE "/(brand|status)\.ts$|/theme\.css$"`,
  { encoding: "utf8" },
)
  .split("\n")
  .filter(Boolean);

const STONE = {
  50: "wash",
  100: "wash-2",
  200: "line",
  300: "line-strong",
  400: "ink-mute",
  500: "ink-soft",
  600: "ink-soft-2",
  700: "ink-deep",
  800: "ink",
  900: "ink",
  950: "ink",
};

// arbitrary brand hexes -> token classes
const HEX_CLASS = [
  [/-\[#FF4000\]|-\[#ff4000\]/g, "-brand"],
  [/-\[#0A1045\]|-\[#0a1045\]/g, "-brand-dark"],
  [/-\[#F5F5F0\]|-\[#f5f5f0\]/g, "-cream"],
  [/-\[#08302a\]/g, "-brand-dark"],
  [/-\[#ffffff\]|-\[#FFFFFF\]/g, "-white"],
  [/-\[#000000\]/g, "-black"],
];

let changed = 0;
for (const f of FILES) {
  let src = readFileSync(f, "utf8");
  const before = src;
  // stone-N classes (any utility prefix, with optional dark:/hover: variants
  // and opacity modifiers) -> semantic token
  src = src.replace(
    /((?:[a-z]+:)?(?:bg|text|border|ring|divide|from|to|placeholder|decoration|outline|accent|caret|fill|stroke))-stone-(\d{2,3})(\/\d{1,3})?\b/g,
    (m, prefix, shade, mod) => `${prefix}-${STONE[shade] ?? m}${mod ?? ""}`,
  );
  for (const [re, to] of HEX_CLASS) src = src.replace(re, to);
  if (src !== before) {
    writeFileSync(f, src);
    changed++;
  }
}
console.log(`brand-codemod: rewrote ${changed} of ${FILES.length} files`);
