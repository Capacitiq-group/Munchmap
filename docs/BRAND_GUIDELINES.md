# NUMO Brand Guidelines

## Colors
- Coquelicot #FF4000 — primary accent, CTAs, links
- Penn Blue #0A1045 — navy surfaces, dark backgrounds, header/footer
- Off-White #F5F5F0 — body background, cards on dark

- Red #C8102E — errors
- Green #137A4B — success
- Yellow #F5B700 — pending and loading

## Fonts
- Bebas Neue — display headings, wordmark
- Montserrat — body, UI, prices (tabular numerals)

## Logo rules
- ALWAYS on Penn Blue background (BrandMark component handles this)
- NEVER on white/off-white without the navy wrapper
- NEVER recolor, stretch, or crop
- Logo clickable → numo.co.za

## Powered-by rule
Every public restaurant page renders "Powered by" + NUMO logo + numo.co.za on a navy strip at the bottom.

## Email
Header: navy bg + Cloudinary logo + "NUMO" wordmark. Body: white with orange CTA. Footer: navy with powered-by logo + social icons.

## Single source
packages/ui/src/brand.ts — change colors/fonts/assets there; all apps inherit.
