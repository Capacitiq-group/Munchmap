# Restaurant Mini-Websites

Status: validation implemented in `services/api/src/profiles/profile-service.ts`
(plus tests); SSR rendering lands with the customer app's public pages.

## Scope

- **One public mini-website per location.** Restaurants are per-location records, so
  each restaurant gets exactly one public page at its permanent slug.
- Public pages must **never require login**; checkout/account remain protected.
- Public pages are SSR/SSG via TanStack Start (or a read-only projection of
  PocketBase data). **PocketBase public rules are never opened** for profile data —
  the schema keeps `restaurant_profiles`, `profile_versions`, `media_assets` and
  `seo_profiles` member-scoped.

## Layout presets

Exactly **four** presets, enforced by validation:

| Preset | Section order (bounded reorder allowed) |
|---|---|
| Editorial | hero → story → menu → gallery → hours → contact |
| Menu-first | menu → hero → gallery → story → hours → contact |
| Gallery | gallery → hero → menu → story → hours → contact |
| Contemporary | hero → gallery → story → menu → hours → contact |

- Reordering is **bounded**: the section set per preset is fixed; restaurants may
  order sections within that set only. Removing a required section fails validation.
- **No arbitrary HTML/CSS/JS.** Content is structured (text fields, images, menu
  data, hours). There is no custom-HTML section and no CSS injection surface.

## What restaurants control

- Brand assets (logo, cover)
- Colours: **approved tokens only** (munch-green, munch-cream, munch-charcoal,
  munch-sun, munch-tomato, munch-sky) — raw hex/CSS is rejected by validation
- Typography presets: classic / modern / warm
- Story, images, cuisines (multiple allowed), menus, hours, contact details,
  service toggles (dine-in, pay-at-till, cash-at-till, group orders)

## Publishing and moderation

- **Publish immediately after validation** — no pre-moderation queue.
- Every publish writes an immutable `profile_versions` snapshot (publish history).
- **Post-publish report button** on the profile header, image lightbox and menu item
  detail → `content_reports` (reasons: misleading imagery, undisclosed AI imagery,
  copyright, other). Moderation is admin-side (`actioned`/`dismissed`).

## Media rules

- Gallery: **max 20 images**, **max 10MB each**.
- Menu items: **max 4 images** (`menu_items.images` maxSelect 4).
- **Rights confirmation required** for gallery/menu imagery.
- **Alt text required** for gallery/menu imagery.
- **AI-generated imagery discouraged but not auto-blocked**; an **AI disclosure
  toggle** exists, and a public **AI badge** is shown when disclosed. Validation
  emits a warning (not a block) for undisclosed AI imagery.
- No misleading imagery (handled via content reports).

## SEO

- **Permanent slug** (locked from owner writes; `restaurants.slug` +
  `seo_profiles.slug`, unique-indexed).
- Canonical URL per restaurant.
- JSON-LD `Restaurant` / `LocalBusiness` / `Menu` / `Product` where eligible
  (`jsonld_enabled`).
- Sitemap inclusion flag + **completeness gate for indexation** (`indexable` is
  server-controlled, driven by `completeness_score`).
- Meta title/description editable within length limits.
