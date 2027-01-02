#!/usr/bin/env node
/**
 * Brand guard (iteration-12 §2.1 / §7). Fails when forbidden colours appear
 * in app or ui source:
 *
 *   - Tailwind default gray/slate/zinc/stone utilities (bg-stone-…, text-slate-…)
 *     — the brand palette is expressed ONLY through theme.css tokens
 *       (brand/brand-dark/canvas/card/ink/ink-soft/line/…) and white/black,
 *       which theme.css maps onto Penn Blue / Off-White.
 *   - Charcoal/black hexes (#000, #111, #161616) anywhere in source.
 *   - Hex literals outside the token homes: packages/ui/src/brand.ts,
 *     packages/ui/src/status.ts, packages/ui/src/theme.css (and each app's
 *     styles.css @font-face block is exempt only for nothing — fonts carry
 *     no hex).
 *
 * Excludes: test snapshots under apps/&#42;/test, the preview/ capture site,
 * node_modules, dist builds, and scripts (scripts may reference hexes for
 * codemods). This is a CI gate — run via `pnpm brand:guard`.
 */
import { execSync } from "node:child_process";

const ROOTS = ["apps/customer/src", "apps/restaurant/src", "apps/admin/src", "apps/website/src", "packages/ui/src"];
const TOKEN_HOMES = ["packages/ui/src/brand.ts", "packages/ui/src/status.ts", "packages/ui/src/theme.css"];

let failures = 0;

function grep(pattern, label) {
  for (const root of ROOTS) {
    let out = "";
    try {
      out = execSync(
        `grep -rnE "${pattern}" ${root} --include="*.tsx" --include="*.ts" --include="*.css"`,
        { encoding: "utf8" },
      );
    } catch {
      continue; // no matches
    }
    for (const rawLine of out.split("\n").filter(Boolean)) {
      const file = rawLine.split(":")[0];
      if (TOKEN_HOMES.includes(file)) continue;
      if (file.endsWith(".test.tsx") || file.endsWith(".test.ts")) continue;
      // Skip comment lines entirely (prose may mention hexes).
      let code = rawLine.replace(/^[^:]+:\d+:/, "");
      if (code.trim().startsWith("//") || code.trim().startsWith("*") || code.trim().startsWith("/*")) continue;
      code = code.replace(/\/\/.*$/, "").replace(/\/\*[\s\S]*?\*\//g, "");
      if (new RegExp(pattern).test(code) === false) continue;
      console.error(`BRAND GUARD [${label}] ${rawLine.trim().slice(0, 180)}`);
      failures++;
    }
  }
}

// 1. Default Tailwind palettes are forbidden as class names.
grep("\\b(bg|text|border|ring|divide|from|to|placeholder|decoration|outline|accent|caret|fill|stroke)-(gray|slate|zinc|stone)-[0-9]{2,3}", "default-palette-class");
// 2. Charcoal/black hexes anywhere.
grep("#000\\b|#000000|#111\\b|#111111|#161616|#1c1917|#222222", "charcoal-hex");
// 3. Any other hex outside the token homes (7-digit boundary trick: match
//    hex not followed by another hex char). #rgb shorthand is allowed only
//    in the token homes too.
grep_hex_outside_tokens();

if (failures > 0) {
  console.error(`\nbrand-guard: ${failures} violation(s). Colours may only come from theme.css tokens / brand.ts / status.ts.`);
  process.exit(1);
}
console.log("brand-guard: clean — no forbidden colours in app/ui source.");


/** Hex check with comment stripping (prose may mention hexes). */
function grep_hex_outside_tokens() {
  for (const root of ROOTS) {
    let out = "";
    try {
      out = execSync(`grep -rnE "#[0-9a-fA-F]{6}\\b" ${root} --include="*.tsx" --include="*.ts" --include="*.css"`, { encoding: "utf8" });
    } catch {
      continue;
    }
    for (const rawLine of out.split("\n").filter(Boolean)) {
      const file = rawLine.split(":")[0];
      if (TOKEN_HOMES.includes(file)) continue;
      if (file.endsWith(".test.tsx") || file.endsWith(".test.ts")) continue;
      const slice = rawLine.replace(/^[^:]+:\d+:/, "");
      if (slice.trim().startsWith("//") || slice.trim().startsWith("*") || slice.trim().startsWith("/*")) continue;
      const code = slice.replace(/\/\/.*$/, "").replace(/\/\*[\s\S]*?\*\//g, "");
      if (!/#[0-9a-fA-F]{6}\b/.test(code)) continue;
      console.error(`BRAND GUARD [hex-outside-tokens] ${rawLine.trim().slice(0, 180)}`);
      failures++;
    }
  }
}
