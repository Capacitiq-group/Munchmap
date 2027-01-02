/**
 * NUMO PocketBase schema — SOURCE definitions.
 *
 * This file is the readable source of truth. `scripts/build-schema.mjs`
 * compiles it into:
 *   - schema/collections.json          (PocketBase import format, IDs resolved)
 *   - pb_migrations/1700000000_init_collections.js (JS migration)
 * `scripts/validate-schema.mjs` enforces the non-negotiables:
 *   - all money fields are integer-cents number fields named *_cents
 *   - no sensitive field (bank/KYC/documents/secrets/fingerprints) is on a
 *     collection with a public read rule
 *   - every relation reference resolves
 *
 * Rule-building conventions (PocketBase filter syntax):
 *   - `null` rules  => only PocketBase superusers (and server hooks) may act.
 *     All financial records (orders, fee_ledger, payments, credits, …) are
 *     written exclusively through services/api with a superuser client after
 *     the domain layer has authorised and validated the request. Clients
 *     NEVER write financial records directly.
 *   - `""` (empty)  => public read. Only non-sensitive catalog data uses this.
 *   - OWNER_GUARD(alias) => authenticated member of the record's restaurant
 *     with role owner, matched against a single joined row.
 *   - MEMBER_GUARD(alias) => any active member (owner/manager/staff).
 *   - `@request.body.x:isset = false` locks a field from client writes.
 *     Superusers bypass rules, so platform operations can still change it.
 */

// ---------------------------------------------------------------------------
// Rule fragments
// ---------------------------------------------------------------------------

/** Authenticated member of the record's restaurant (any role), single joined row. */
const MEMBER_GUARD = (restaurantField = "restaurant") =>
  `@request.auth.id != "" && ` +
  `@collection.restaurant_members:m.restaurant ?= ${restaurantField} && ` +
  `@collection.restaurant_members:m.user ?= @request.auth.id && ` +
  `@collection.restaurant_members:m.status ?= "active"`;

/** Owner of the record's restaurant (single joined row). */
const OWNER_GUARD = (restaurantField = "restaurant") =>
  `@request.auth.id != "" && ` +
  `@collection.restaurant_members:o.restaurant ?= ${restaurantField} && ` +
  `@collection.restaurant_members:o.user ?= @request.auth.id && ` +
  `@collection.restaurant_members:o.role ?= "owner" && ` +
  `@collection.restaurant_members:o.status ?= "active"`;

/**
 * Scoped read for financial/operational records that carry a denormalized
 * `restaurant` relation (PocketBase @collection joins cannot cross-reference
 * two aliases, so dependent collections denormalize restaurant for rules).
 */
const MEMBER_GUARD_VIA_ORDERS = MEMBER_GUARD();

/** Lock fields from client writes (superusers bypass rules). */
const LOCK = (...fields) => fields.map((f) => `@request.body.${f}:isset = false`).join(" && ");

/** Authenticated user only. */
const AUTHED = `@request.auth.id != ""`;

// ---------------------------------------------------------------------------
// Field helpers
// ---------------------------------------------------------------------------

const text = (name, opts = {}) => ({ type: "text", name, ...opts });
const num = (name, opts = {}) => ({ type: "number", name, ...opts });
const cents = (name, opts = {}) => ({
  type: "number",
  name,
  onlyInt: true,
  min: 0,
  ...opts,
});
const bool = (name, opts = {}) => ({ type: "bool", name, ...opts });
const date = (name, opts = {}) => ({ type: "date", name, ...opts });
const email = (name, opts = {}) => ({ type: "email", name, ...opts });
const url = (name, opts = {}) => ({ type: "url", name, ...opts });
const json = (name, opts = {}) => ({ type: "json", name, ...opts });
const editor = (name, opts = {}) => ({ type: "editor", name, ...opts });
const select = (name, values, opts = {}) => ({
  type: "select",
  name,
  maxSelect: 1,
  values,
  ...opts,
});
const selectMulti = (name, values, opts = {}) => ({
  type: "select",
  name,
  maxSelect: opts.maxSelect ?? values.length,
  values,
  ...opts,
});
const file = (name, opts = {}) => ({
  type: "file",
  name,
  maxSelect: opts.maxSelect ?? 1,
  maxSize: opts.maxSize ?? 5 * 1024 * 1024,
  ...(opts.mimeTypes ? { mimeTypes: opts.mimeTypes } : {}),
  ...(opts.thumbs ? { thumbs: opts.thumbs } : {}),
  ...(opts.protected ? { protected: true } : {}),
  ...(opts.hidden ? { hidden: true } : {}),
});
const rel = (name, target, opts = {}) => ({
  type: "relation",
  name,
  collectionId: `@ref:${target}`,
  maxSelect: opts.maxSelect ?? 1,
  cascadeDelete: opts.cascadeDelete ?? false,
  ...(opts.required ? { required: true } : {}),
  ...(opts.minSelect ? { minSelect: opts.minSelect } : {}),
});
/** Hidden text field — excluded from public API responses entirely. */
const secretText = (name, opts = {}) => ({ type: "text", name, hidden: true, ...opts });

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

export const collections = [
  // ============================== IDENTITY ===============================

  {
    name: "users",
    type: "auth",
    // Clients never create users directly: registration flows through
    // services/api server functions (validation, rate limits, referral and
    // welcome-credit checks). Superusers bypass rules.
    listRule: "id = @request.auth.id",
    viewRule: "id = @request.auth.id",
    createRule: null,
    updateRule:
      "id = @request.auth.id && " +
      LOCK("verified", "account_type", "referral_code", "referred_by"),
    deleteRule: null,
    fields: [
      text("name", { max: 120 }),
      select("account_type", ["customer", "restaurant", "staff"], { required: true }),
      text("phone", { max: 32 }),
      file("avatar", { maxSize: 5 * 1024 * 1024 }),
      bool("marketing_opt_in"),
      // Email notification preferences (iteration-6 §3): defaults set at
      // registration — order updates ON, promotions OFF.
      bool("email_order_updates"),
      bool("email_promotions"),
      // Suspension (iteration-7 §4): enforced at login/order/review; admin
      // actions write this field AND the audit log.
      bool("suspended"),
      // Permanent personal referral code (no monthly reset). Server-assigned.
      text("referral_code", { max: 16, pattern: "^[a-z0-9]{6,16}$" }),
      rel("referred_by", "users"),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_users_referral_code ON users (referral_code) WHERE referral_code != ''",
    ],
  },

  {
    name: "organisations",
    type: "base",
    // Org/brand/location/franchise hierarchy is scaffolded now for enterprise
    // pricing later; managed by the platform (superuser) until org billing ships.
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text("name", { required: true, max: 160 }),
      text("legal_name", { max: 200 }),
      select("registration_type", ["sole_trader", "registered_business", "franchise_group"]),
      text("tax_reference", { hidden: true, max: 64 }),
      text("vat_number", { hidden: true, max: 32 }),
      select("status", ["active", "suspended"]),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_organisations_name ON organisations (name)"],
  },

  {
    name: "brands",
    type: "base",
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("organisation", "organisations", { required: true, cascadeDelete: true }),
      text("name", { required: true, max: 160 }),
      text("slug", { required: true, max: 160, pattern: "^[a-z0-9-]+$" }),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_brands_slug ON brands (slug)"],
  },

  {
    name: "locations",
    type: "base",
    // One public mini-website per location; restaurants are per-location
    // trading records and always reference exactly one location.
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("brand", "brands", { required: true, cascadeDelete: true }),
      rel("organisation", "organisations", { required: true }),
      text("name", { required: true, max: 160 }),
      text("slug", { required: true, max: 160, pattern: "^[a-z0-9-]+$" }),
      text("address_line1", { max: 200 }),
      text("suburb", { max: 100 }),
      text("city", { required: true, max: 100 }),
      text("province", { max: 100 }),
      text("postal_code", { max: 12 }),
      text("country", { max: 2 }),
      num("latitude", {}),
      num("longitude", {}),
      text("timezone", { max: 64 }),
      text("phone", { max: 32 }),
      editor("hours_note"),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_locations_slug ON locations (slug)"],
  },

  {
    name: "franchise_agreements",
    type: "base",
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("organisation", "organisations", { required: true }),
      rel("brand", "brands"),
      rel("franchisee_user", "users"),
      select("agreement_type", ["area", "master", "single_store"]),
      select("status", ["draft", "active", "terminated"]),
      date("starts_on"),
      date("ends_on"),
      editor("commercial_terms"),
    ],
  },

  // ========================= RESTAURANT ACCESS ===========================

  {
    name: "restaurant_members",
    type: "base",
    // Scoped memberships. Roles never live on users or restaurants directly.
    listRule: "@request.auth.id != \"\" && user = @request.auth.id",
    viewRule: "@request.auth.id != \"\" && user = @request.auth.id",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      rel("user", "users", { required: true, cascadeDelete: true }),
      select("role", ["owner", "manager", "staff"], { required: true }),
      select("status", ["active", "revoked"], { required: true }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_restaurant_members_unique ON restaurant_members (restaurant, user)",
    ],
  },

  {
    name: "restaurant_mfa",
    type: "base",
    // TOTP enrolment; secret is AES-256-GCM encrypted server-side.
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("user", "users", { required: true, cascadeDelete: true }),
      secretText("secret_encrypted", { required: true, max: 500 }),
      bool("active"),
      text("confirmed_at", { max: 40 }),
      text("last_used_at", { max: 40 }),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_restaurant_mfa_user ON restaurant_mfa (user)"],
  },

  {
    name: "auth_login_events",
    type: "base",
    // Security audit trail incl. unfamiliar-login detection. Read back only
    // through the server. Salted hashes only — never raw IPs, never secrets.
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("user", "users", { required: true, cascadeDelete: true }),
      select(
        "event",
        [
          "sign_in",
          "sign_out",
          "mfa_challenge",
          "mfa_enabled",
          "mfa_replaced",
          "mfa_failed",
          "password_reset",
          "failed_sign_in",
        ],
        { required: true },
      ),
      text("device_hash", { max: 80 }),
      text("ip_hash", { max: 80 }),
      text("device_summary", { max: 120 }),
      text("approximate_location", { max: 120 }),
      bool("unfamiliar"),
    ],
    indexes: [
      "CREATE INDEX idx_auth_login_events_user ON auth_login_events (user)",
      "CREATE INDEX idx_auth_login_events_device ON auth_login_events (user, device_hash)",
    ],
  },

  // ============================ RESTAURANTS ==============================

  {
    name: "restaurants",
    type: "base",
    // The per-location trading record and public listing. Sensitive payment
    // and KYC data deliberately live in separate collections so public reads
    // cannot leak them (fixes the official repo's full-record leak).
    // `status` and `slug` are locked from client writes: owners cannot
    // self-activate; slug is permanent for SEO. Superusers bypass rules.
    listRule:
      "(status = \"active\") || " +
      `(@request.auth.id != "" && ` +
      `@collection.restaurant_members:r.restaurant ?= id && ` +
      `@collection.restaurant_members:r.user ?= @request.auth.id)`,
    viewRule:
      "(status = \"active\") || " +
      `(@request.auth.id != "" && ` +
      `@collection.restaurant_members:r.restaurant ?= id && ` +
      `@collection.restaurant_members:r.user ?= @request.auth.id)`,
    createRule: null,
    updateRule:
      OWNER_GUARD("id") + " && " +
      LOCK(
        "status",
        "slug",
        "location",
        "organisation",
        "paystack_subaccount_code",
        "verification_status",
      ),
    deleteRule: null,
    fields: [
      rel("location", "locations", { required: true }),
      rel("organisation", "organisations"),
      text("name", { required: true, max: 160 }),
      text("slug", { required: true, max: 160, pattern: "^[a-z0-9-]+$" }),
      select("status", ["draft", "pending_review", "active", "suspended"], { required: true }),
      text("description", { max: 500 }),
      file("logo", { maxSize: 5 * 1024 * 1024, mimeTypes: ["image/jpeg", "image/png", "image/webp"] }),
      file("cover_image", { maxSize: 10 * 1024 * 1024, mimeTypes: ["image/jpeg", "image/png", "image/webp"] }),
      // Delivery/collection are NOT mutually exclusive (pre-start #2):
      // flags say what is offered; delivery_mode is the ROUTE used when
      // delivery is on (empty when delivery_enabled = false).
      bool("delivery_enabled"),
      bool("collection_enabled"),
      select("delivery_mode", ["uber_direct", "restaurant_courier", "both"]),
      cents("delivery_price_cents"),
      num("estimated_preparation_minutes", { onlyInt: true, min: 0, max: 240 }),
      // In-restaurant flags (locked commercial rules)
      bool("dine_in_enabled"),
      bool("pay_at_till_enabled"),
      bool("cash_at_till_enabled"),
      bool("group_order_enabled"),
      // Busy Mode (iteration-9 §5): advisory — orders allowed with an ETA
      // warning; auto-off after 2h unless re-toggled.
      bool("busy_mode"),
      date("busy_mode_set_at"),
      // Founding Restaurant badge (iteration-9 §5): admin-set cohort flag.
      bool("is_founding"),
      date("founding_cohort_at"),
      num("founding_slot_number", { onlyInt: true, min: 1, max: 30 }),
      select("founding_status", ["applied", "approved", "onboarding", "live", "graduated", "churned"]),
      date("founding_applied_at"),
      date("founding_approved_at"),
      date("founding_live_at"),
      date("founding_graduated_at"),
      date("founding_ends_at"),
      num("founding_phase", { onlyInt: true, min: 1, max: 4 }),
      date("founding_phase_updated_at"),
      date("founding_marketing_toolkit_sent_at"),
      date("founding_social_featured_at"),
      bool("founding_converted_to_paid"),
      date("founding_price_locked_until"),
      // Busy mode (self-expiring, read-time check)
      bool("is_busy"),
      date("busy_until"),
      text("busy_message", { max: 200 }),
      // Contact + social (public-safe)
      text("phone", { max: 32 }),
      text("contact_email", { max: 160 }),
      url("website_url"),
      url("instagram_url"),
      url("facebook_url"),
      selectMulti("supported_payment_methods", ["card", "eft", "munch_credits", "apple_pay", "google_pay"], { maxSelect: 5 }),
      // Aggregates (server-maintained)
      num("average_rating", { min: 0, max: 5 }),
      num("review_count", { onlyInt: true, min: 0 }),
      // Server-only fields
      secretText("paystack_subaccount_code", { max: 64 }),
      select("verification_status", ["not_started", "in_progress", "pending_review", "approved", "rejected"]),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_restaurants_slug ON restaurants (slug)",
      "CREATE INDEX idx_restaurants_status_city ON restaurants (status)",
    ],
  },

  {
    name: "restaurant_payout_accounts",
    type: "base",
    // Bank details live HERE, never on restaurants. Superuser-only; the app
    // layer writes through a superuser client after validating ownership.
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      text("bank_name", { max: 120 }),
      text("bank_code", { max: 16 }),
      secretText("account_number", { max: 32 }),
      text("account_name", { max: 160 }),
      secretText("paystack_recipient_code", { max: 64 }),
      date("verified_at"),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_restaurant_payout_accounts_restaurant ON restaurant_payout_accounts (restaurant)",
    ],
  },

  {
    name: "kyc_verifications",
    type: "base",
    // KYC/KYB via Didit + food-safety documents. Raw Didit decisions and
    // document files are hidden and superuser-readable only.
    listRule: MEMBER_GUARD("restaurant"),
    viewRule: MEMBER_GUARD("restaurant"),
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      select("trader_type", ["sole_trader", "registered_business"], { required: true }),
      select("overall_status", ["not_started", "in_progress", "pending_review", "approved", "rejected"], { required: true }),
      select("didit_status", ["Not Started", "In Progress", "In Review", "Approved", "Declined", "Abandoned", "Expired", "Resubmitted", "Kyc Expired"]),
      secretText("didit_session_id", { max: 64 }),
      json("didit_decision", { hidden: true }),
      file("certificate_of_acceptability", { hidden: true, maxSize: 8 * 1024 * 1024, mimeTypes: ["image/jpeg", "image/png", "application/pdf"] }),
      file("premises_photo", { hidden: true, maxSize: 8 * 1024 * 1024, mimeTypes: ["image/jpeg", "image/png"] }),
      select("coa_status", ["pending", "approved", "rejected"]),
      select("premises_status", ["pending", "approved", "rejected"]),
      text("rejection_reason", { max: 500 }),
      bool("is_live"),
      date("submitted_at"),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_kyc_verifications_restaurant ON kyc_verifications (restaurant)",
    ],
  },

  // ============================== CATALOG ================================

  {
    name: "cuisines",
    type: "base",
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text("name", { required: true, max: 80 }),
      text("slug", { required: true, max: 80, pattern: "^[a-z0-9-]+$" }),
      bool("is_active"),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_cuisines_slug ON cuisines (slug)"],
  },

  {
    name: "restaurant_cuisines",
    type: "base",
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      rel("cuisine", "cuisines", { required: true, cascadeDelete: true }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_restaurant_cuisines_unique ON restaurant_cuisines (restaurant, cuisine)",
    ],
  },

  {
    name: "menu_categories",
    type: "base",
    listRule: "",
    viewRule: "",
    createRule: OWNER_GUARD(),
    updateRule: OWNER_GUARD(),
    deleteRule: OWNER_GUARD(),
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      text("name", { required: true, max: 120 }),
      num("display_order", { onlyInt: true, min: 0 }),
      bool("is_active"),
    ],
    indexes: [
      "CREATE INDEX idx_menu_categories_restaurant ON menu_categories (restaurant, display_order)",
    ],
  },

  {
    name: "menu_items",
    type: "base",
    // Public menu data. Prices are integer cents, server-authoritative —
    // orders must resolve item prices from HERE, never from the client
    // (fixes the official repo's R0-for-unknown-item bug).
    listRule: "",
    viewRule: "",
    createRule: OWNER_GUARD(),
    updateRule: OWNER_GUARD(),
    deleteRule: OWNER_GUARD(),
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      rel("category", "menu_categories", { cascadeDelete: true }),
      text("name", { required: true, max: 160 }),
      text("description", { max: 500 }),
      cents("price_cents", { required: true }),
      bool("is_available"),
      bool("is_featured"),
      selectMulti("dietary_tags", ["vegetarian", "vegan", "gluten_free", "halal", "dairy_free", "nut_free"], { maxSelect: 6 }),
      // Structured allergens (standard SA/EU list, iteration-4 Gap 3). Empty
      // array + allergen_confirmed_none=false = "not disclosed" (worse than
      // "confirmed none" — the editor requires one or the other).
      selectMulti("allergens", ["gluten", "dairy", "eggs", "nuts", "peanuts", "soy", "fish", "shellfish", "sesame", "mustard", "sulphites", "lupin", "molluscs"], { maxSelect: 13 }),
      bool("allergen_confirmed_none"),
      file("images", { maxSelect: 4, maxSize: 10 * 1024 * 1024, mimeTypes: ["image/jpeg", "image/png", "image/webp"] }),
    ],
    indexes: [
      "CREATE INDEX idx_menu_items_restaurant ON menu_items (restaurant)",
      "CREATE INDEX idx_menu_items_category ON menu_items (category)",
    ],
  },

  // ========================= RECIPES / COSTING ===========================

  {
    name: "ingredients",
    type: "base",
    listRule: OWNER_GUARD(),
    viewRule: OWNER_GUARD(),
    createRule: OWNER_GUARD(),
    updateRule: OWNER_GUARD(),
    deleteRule: OWNER_GUARD(),
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      text("name", { required: true, max: 160 }),
      text("unit", { max: 24 }),
      cents("current_cost_cents"),
      text("supplier", { max: 160 }),
    ],
    indexes: ["CREATE INDEX idx_ingredients_restaurant ON ingredients (restaurant)"],
  },

  {
    name: "ingredient_cost_history",
    type: "base",
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("ingredient", "ingredients", { required: true, cascadeDelete: true }),
      rel("restaurant", "restaurants", { required: true }),
      cents("cost_cents"),
      date("effective_from"),
    ],
    indexes: [
      "CREATE INDEX idx_ingredient_cost_history_ingredient ON ingredient_cost_history (ingredient)",
    ],
  },

  {
    name: "recipes",
    type: "base",
    listRule: OWNER_GUARD(),
    viewRule: OWNER_GUARD(),
    createRule: OWNER_GUARD(),
    updateRule: OWNER_GUARD(),
    deleteRule: OWNER_GUARD(),
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      rel("menu_item", "menu_items", { cascadeDelete: true }),
      text("name", { required: true, max: 160 }),
      num("output_yield", { onlyInt: true, min: 1 }),
      editor("instructions"),
    ],
  },

  {
    name: "recipe_versions",
    type: "base",
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("recipe", "recipes", { required: true, cascadeDelete: true }),
      // Denormalized from recipe for rule scoping.
      rel("restaurant", "restaurants", { required: true }),
      num("version", { onlyInt: true, min: 1 }),
      json("snapshot"),
      rel("created_by", "users"),
    ],
  },

  {
    name: "recipe_ingredients",
    type: "base",
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: OWNER_GUARD(),
    updateRule: OWNER_GUARD(),
    deleteRule: OWNER_GUARD(),
    fields: [
      rel("recipe", "recipes", { required: true, cascadeDelete: true }),
      // Denormalized from recipe for rule scoping.
      rel("restaurant", "restaurants", { required: true }),
      rel("ingredient", "ingredients", { required: true, cascadeDelete: true }),
      num("quantity", { min: 0 }),
      text("unit", { max: 24 }),
    ],
  },

  // ======================= IN-RESTAURANT SERVICE =========================

  {
    name: "tables",
    type: "base",
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: OWNER_GUARD(),
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      text("label", { required: true, max: 40 }),
      num("seats", { onlyInt: true, min: 1, max: 99 }),
      rel("qr_code", "qr_codes"),
      bool("is_active"),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_tables_restaurant_label ON tables (restaurant, label)"],
  },

  {
    name: "table_sessions",
    type: "base",
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      rel("table", "tables", { required: true, cascadeDelete: true }),
      select("status", ["open", "closed", "expired"], { required: true }),
      date("opened_at"),
      date("closed_at"),
    ],
    indexes: ["CREATE INDEX idx_table_sessions_table ON table_sessions (table, status)"],
  },

  {
    name: "table_session_participants",
    type: "base",
    listRule:
      `(@request.auth.id != "" && user = @request.auth.id) || ` +
      `(` + MEMBER_GUARD() + `)`,
    viewRule:
      `(@request.auth.id != "" && user = @request.auth.id) || ` +
      `(` + MEMBER_GUARD() + `)`,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("table_session", "table_sessions", { required: true, cascadeDelete: true }),
      // Denormalized from table_session for rule scoping (set by services/api).
      rel("restaurant", "restaurants", { required: true }),
      rel("user", "users"),
      text("display_name", { max: 120 }),
      date("joined_at"),
    ],
  },

  {
    name: "kitchen_tickets",
    type: "base",
    // KDS board. Members read/update ticket status; creation is server-side.
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: MEMBER_GUARD() + " && " + LOCK("order", "items_snapshot"),
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      rel("order", "orders", { required: true, cascadeDelete: true }),
      select("status", ["queued", "preparing", "ready", "served", "voided"], { required: true }),
      json("items_snapshot"),
      date("printed_at"),
    ],
    indexes: ["CREATE INDEX idx_kitchen_tickets_restaurant ON kitchen_tickets (restaurant, status)"],
  },

  // =============================== ORDERS ================================

  {
    name: "orders",
    type: "base",
    // Immutable financial record. Written ONLY by services/api (superuser);
    // clients read their own orders (champion/participant) and restaurant
    // members read their restaurant's orders. All amounts integer cents.
    // Later changes create order_adjustments records instead of edits.
    listRule:
      `(@request.auth.id != "" && champion_user = @request.auth.id) || ` +
      `(@request.auth.id != "" && @collection.order_participants:op.order ?= id && @collection.order_participants:op.user ?= @request.auth.id) || ` +
      `(@request.auth.id != "" && @collection.restaurant_members:r.restaurant ?= restaurant && @collection.restaurant_members:r.user ?= @request.auth.id)`,
    viewRule:
      `(@request.auth.id != "" && champion_user = @request.auth.id) || ` +
      `(@request.auth.id != "" && @collection.order_participants:op.order ?= id && @collection.order_participants:op.user ?= @request.auth.id) || ` +
      `(@request.auth.id != "" && @collection.restaurant_members:r.restaurant ?= restaurant && @collection.restaurant_members:r.user ?= @request.auth.id)`,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: false }),
      rel("champion_user", "users"),
      text("order_reference", { required: true, max: 20 }),
      select(
        "channel",
        ["MARKETPLACE_DELIVERY", "MARKETPLACE_COLLECTION", "QR_TABLE", "DINE_IN", "COUNTER", "WAITER", "CATERING"],
        { required: true },
      ),
      select(
        "status",
        // Iteration-14 canonical reconciliation (locked register §2):
        //   delivery terminal = delivered; collection terminal = collected;
        //   in-restaurant (QR/dine-in/waiter/counter) terminal = served.
        // `completed` is a legacy/reporting alias for collected+delivered —
        // kept so historical records never need rewriting.
        ["draft", "submitted", "confirmed", "preparing", "ready_for_delivery", "out_for_delivery", "ready_for_collection", "awaiting_payment_at_till", "paid_at_till", "collected", "delivered", "served", "completed", "cancelled", "refunded", "disputed"],
        { required: true },
      ),
      select("payment_status", ["unpaid", "paid", "partially_refunded", "refunded", "not_required"], { required: true }),
      select("payment_collected_by", ["numo_paystack", "restaurant_counter"], { required: true }),
      select(
        "payment_method",
        ["none", "card", "eft", "munch_credits", "credits_plus_card", "till_cash", "till_card", "till_wallet", "till_other"],
        { required: true },
      ),
      select("delivery_mode", ["uber_direct", "restaurant_courier", "collection", "none"], { required: true }),
      rel("table_session", "table_sessions"),
      rel("delivery_job", "delivery_jobs"),
      rel("promotion", "promotions"),
      bool("is_group_order"),
      // Amounts (integer cents, server-computed via packages/fees)
      cents("food_subtotal_pre_discount_cents"),
      cents("discount_total_cents"),
      cents("food_subtotal_post_discount_cents"),
      cents("delivery_cents"),
      cents("low_order_fee_cents"),
      cents("coordination_fee_total_cents"),
      cents("fees_total_cents"),
      cents("credits_applied_cents"),
      // Separate checkout line "Payment processing fee (delivery)" — NUMO
      // share, NOT fee_ledger revenue; zero unless Uber Direct + card/EFT.
      cents("delivery_processing_fee_cents"),
      text("delivery_quote_id", { max: 100 }),
      cents("order_total_cents"),
      text("currency", { max: 3 }),
      num("market_config_version", { onlyInt: true, min: 1 }),
      // Delivery details (public-safe snapshot)
      text("delivery_contact_name", { max: 120 }),
      text("delivery_contact_phone", { max: 32 }),
      text("delivery_address_line1", { max: 200 }),
      text("delivery_suburb", { max: 100 }),
      text("delivery_city", { max: 100 }),
      text("delivery_notes", { max: 300 }),
      // Collection code (10 chars, counter verification)
      text("collection_reference", { max: 12 }),
      // "I'm Heading to Collect" signal (iteration-9 §2 Decision 3): advisory
      // only — never changes status. Settable in preparing/ready.
      date("customer_en_route_at"),
      date("submitted_at"),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_orders_reference ON orders (order_reference)",
      "CREATE INDEX idx_orders_restaurant_status ON orders (restaurant, status)",
      "CREATE INDEX idx_orders_champion ON orders (champion_user)",
    ],
  },

  {
    name: "order_items",
    type: "base",
    // Price/name snapshots from the server menu at submission.
    listRule: MEMBER_GUARD_VIA_ORDERS,
    viewRule: MEMBER_GUARD_VIA_ORDERS,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("order", "orders", { required: true, cascadeDelete: true }),
      // Denormalized from order for rule scoping (set by services/api).
      rel("restaurant", "restaurants", { required: true }),
      rel("menu_item", "menu_items"),
      rel("participant", "order_participants"),
      text("name", { required: true, max: 160 }),
      cents("unit_price_cents", { required: true }),
      num("quantity", { required: true, onlyInt: true, min: 1, max: 99 }),
      cents("line_total_cents", { required: true }),
      text("notes", { max: 300 }),
    ],
    indexes: ["CREATE INDEX idx_order_items_order ON order_items (order)"],
  },

  {
    name: "order_participants",
    type: "base",
    // Participant fee basis + discount allocation stored AT SUBMISSION
    // (submitted group orders are immutable financial records).
    listRule:
      `(@request.auth.id != "" && user = @request.auth.id) || ` +
      `(` + MEMBER_GUARD() + `)`,
    viewRule:
      `(@request.auth.id != "" && user = @request.auth.id) || ` +
      `(` + MEMBER_GUARD() + `)`,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("order", "orders", { required: true, cascadeDelete: true }),
      // Denormalized from order for rule scoping (set by services/api).
      rel("restaurant", "restaurants", { required: true }),
      rel("user", "users"),
      text("display_name", { max: 120 }),
      cents("pre_discount_food_subtotal_cents"),
      cents("discount_allocation_cents"),
      cents("post_discount_food_subtotal_cents"),
      cents("coordination_fee_cents"),
      // R6 low-order fee apportioned by pre-discount food share (remainder to largest share).
      cents("low_order_fee_share_cents"),
      cents("participant_total_cents"),
    ],
    indexes: ["CREATE INDEX idx_order_participants_order ON order_participants (order)"],
  },

  {
    name: "fee_ledger",
    type: "base",
    // Every fee line on an order. Written by the fee engine (server-side
    // only). RESTAURANT_COMMISSION and INDIVIDUAL_SERVICE_FEE appear as
    // explicit zero-amount audit lines: always 0 on every plan.
    listRule: MEMBER_GUARD_VIA_ORDERS,
    viewRule: MEMBER_GUARD_VIA_ORDERS,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("order", "orders", { required: true, cascadeDelete: true }),
      // Denormalized from order for rule scoping (set by services/api).
      rel("restaurant", "restaurants", { required: true }),
      select(
        "fee_identifier",
        ["GROUP_ORDER_COORDINATION_FEE", "LOW_ORDER_FEE", "RESTAURANT_COMMISSION", "INDIVIDUAL_SERVICE_FEE"],
        { required: true },
      ),
      // Signed: order_submission rows are >= 0; refund adjustments are negative.
      num("amount_cents", { onlyInt: true }),
      bool("charged"),
      select("belongs_to", ["numo", "restaurant"], { required: true }),
      text("basis", { max: 300 }),
      rel("participant", "order_participants"),
      bool("refundable"),
      select("source", ["order_submission", "adjustment"], { required: true }),
    ],
    indexes: ["CREATE INDEX idx_fee_ledger_order ON fee_ledger (order)"],
  },

  {
    name: "order_adjustments",
    type: "base",
    // Submitted orders are immutable; every later change is recorded here.
    listRule: MEMBER_GUARD_VIA_ORDERS,
    viewRule: MEMBER_GUARD_VIA_ORDERS,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("order", "orders", { required: true, cascadeDelete: true }),
      // Denormalized from order for rule scoping (set by services/api).
      rel("restaurant", "restaurants", { required: true }),
      select("adjustment_type", ["item_change", "fee_adjustment", "refund", "correction"], { required: true }),
      // Signed: adjustments may be positive or negative.
      num("amount_cents", { onlyInt: true }),
      text("reason", { required: true, max: 300 }),
      json("payload"),
      rel("created_by", "users"),
    ],
    indexes: ["CREATE INDEX idx_order_adjustments_order ON order_adjustments (order)"],
  },

  {
    name: "market_config",
    type: "base",
    // Single-market configuration (iteration-10 §3). ZA seed only; the blob
    // carries the full MarketConfig document (see packages/fees).
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text("code", { required: true, max: 8 }),
      json("config", { required: true }),
      num("version", { required: true, onlyInt: true, min: 1 }),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_market_config_code ON market_config (code)"],
  },

  {
    name: "founding_programme",
    type: "base",
    // Founding 30 singleton (iteration-10 §6.2). slots_used/remaining computed
    // at read from restaurants.founding_slot_number.
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      num("max_slots", { required: true, onlyInt: true, min: 1 }),
      num("free_period_days", { required: true, onlyInt: true, min: 1 }),
      num("price_protection_months", { required: true, onlyInt: true, min: 1 }),
      num("conversion_price_minor", { required: true, onlyInt: true, min: 0 }),
      bool("programme_active"),
      num("customer_early_access_target", { onlyInt: true, min: 0 }),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_founding_programme_singleton ON founding_programme (programme_active)"],
  },

  {
    name: "founding_programme_events",
    type: "base",
    // Append-only founding-partner event log (iteration-10 §6.3).
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      select(
        "event_type",
        ["phase_1_completed", "phase_2_completed", "phase_3_completed", "phase_4_completed", "spotlight_published", "toolkit_sent", "day_30_reminder_sent", "converted_to_paid", "churned"],
        { required: true },
      ),
      text("note", { max: 300 }),
      rel("actor", "users"),
    ],
    indexes: ["CREATE INDEX idx_founding_events_restaurant ON founding_programme_events (restaurant)"],
  },

  {
    name: "reliability_events",
    type: "base",
    // Restaurant reliability signals (iteration-9 §2 Decision 2):
    // auto_cancel_timeout etc. Admin visibility only.
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("order", "orders", { required: true, cascadeDelete: true }),
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      select("event_type", ["auto_cancel_timeout", "manual_reject"], { required: true }),
      text("detail", { max: 300 }),
    ],
    indexes: [
      "CREATE INDEX idx_reliability_events_restaurant ON reliability_events (restaurant, event_type)",
    ],
  },

  {
    name: "push_subscriptions",
    type: "base",
    // Web-push subscriptions (iteration-9 §4): endpoint is the dedupe key.
    listRule: "@request.auth.id != \"\" && user = @request.auth.id",
    viewRule: "@request.auth.id != \"\" && user = @request.auth.id",
    createRule: "@request.auth.id != \"\" && user = @request.auth.id",
    updateRule: "@request.auth.id != \"\" && user = @request.auth.id",
    deleteRule: "@request.auth.id != \"\" && user = @request.auth.id",
    fields: [
      rel("user", "users", { required: true, cascadeDelete: true }),
      text("endpoint", { required: true, max: 500 }),
      secretText("p256dh", { required: true, max: 200 }),
      secretText("auth", { required: true, max: 200 }),
      select("platform", ["web_chrome", "web_firefox", "web_safari", "ios_web_app"], { required: true }),
      text("user_agent", { max: 300 }),
      bool("active"),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_push_subscriptions_endpoint ON push_subscriptions (endpoint)",
      "CREATE INDEX idx_push_subscriptions_user ON push_subscriptions (user, active)",
    ],
  },

  {
    name: "notification_log",
    type: "base",
    // Push send log (iteration-9 §4): debugging + analytics; no client rules.
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("user", "users", { required: true }),
      text("type", { required: true, max: 60 }),
      text("payload_summary", { max: 500 }),
      date("sent_at"),
      text("provider_response", { max: 300 }),
      select("delivery_status", ["sent", "failed", "no_subscription"], { required: true }),
    ],
    indexes: ["CREATE INDEX idx_notification_log_user ON notification_log (user, type)"],
  },

  {
    name: "marketing_templates",
    type: "base",
    // Free Canva templates. Staff write through the admin server (superuser);
    // signed-in users can read the published ones.
    listRule: "@request.auth.id != \"\" && active = true",
    viewRule: "@request.auth.id != \"\" && active = true",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text("title", { required: true, max: 80 }),
      text("description", { required: true, max: 300 }),
      text("category", { required: true, max: 40 }),
      url("canva_url", { required: true }),
      url("thumbnail_url", { required: true }),
      bool("active"),
    ],
    indexes: [],
  },

  {
    name: "meet_to_connect_templates",
    type: "base",
    // Restaurant-configured outreach template (iteration-9 §5).
    listRule: "@request.auth.id != \"\" && @collection.restaurant_members:o.restaurant ?= restaurant && @collection.restaurant_members:o.user ?= @request.auth.id",
    viewRule: "@request.auth.id != \"\" && @collection.restaurant_members:o.restaurant ?= restaurant && @collection.restaurant_members:o.user ?= @request.auth.id",
    createRule: null,
    updateRule: "@request.auth.id != \"\" && @collection.restaurant_members:o.restaurant ?= restaurant && @collection.restaurant_members:o.user ?= @request.auth.id",
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      text("message_body", { required: true, max: 1000 }),
      bool("has_action"),
      text("action_label", { max: 80 }),
      url("action_url"),
      text("action_details", { max: 500 }),
      date("action_deadline"),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_mtc_templates_restaurant ON meet_to_connect_templates (restaurant)",
    ],
  },

  {
    name: "meet_to_connect_queue",
    type: "base",
    // First-time customers surfaced to the restaurant after a completed order.
    listRule: "@request.auth.id != \"\" && @collection.restaurant_members:o.restaurant ?= restaurant && @collection.restaurant_members:o.user ?= @request.auth.id",
    viewRule: "@request.auth.id != \"\" && @collection.restaurant_members:o.restaurant ?= restaurant && @collection.restaurant_members:o.user ?= @request.auth.id",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      rel("customer", "users", { required: true, cascadeDelete: true }),
      rel("first_order", "orders", { required: true, cascadeDelete: true }),
      date("surfaced_at"),
      bool("sent"),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_mtc_queue_unique ON meet_to_connect_queue (restaurant, customer, first_order)",
    ],
  },

  {
    name: "meet_to_connect_messages",
    type: "base",
    // Sent outreach messages. Customer reads their own inbox; restaurants
    // read what they sent.
    listRule: "@request.auth.id != \"\" && (customer = @request.auth.id || @collection.restaurant_members:o.restaurant ?= restaurant && @collection.restaurant_members:o.user ?= @request.auth.id)",
    viewRule: "@request.auth.id != \"\" && (customer = @request.auth.id || @collection.restaurant_members:o.restaurant ?= restaurant && @collection.restaurant_members:o.user ?= @request.auth.id)",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      rel("customer", "users", { required: true, cascadeDelete: true }),
      rel("first_order", "orders"),
      text("message_text", { required: true, max: 1200 }),
      bool("has_action"),
      text("action_label", { max: 80 }),
      url("action_url"),
      text("action_details", { max: 500 }),
      date("action_deadline"),
      bool("action_taken"),
      date("read_at"),
      date("sent_at"),
    ],
    indexes: [
      "CREATE INDEX idx_mtc_messages_customer ON meet_to_connect_messages (customer, sent_at)",
    ],
  },

  // ============================== PAYMENTS ===============================

  {
    name: "payments",
    type: "base",
    // One row per Paystack transaction. The ACTUAL Paystack fee returned per
    // transaction is recorded here (never hardcode 2.9% + R1).
    listRule: MEMBER_GUARD_VIA_ORDERS,
    viewRule: MEMBER_GUARD_VIA_ORDERS,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("order", "orders", { required: true, cascadeDelete: true }),
      // Denormalized from order for rule scoping (set by services/api).
      rel("restaurant", "restaurants", { required: true }),
      text("provider", { max: 24 }),
      text("paystack_reference", { required: true, max: 100 }),
      cents("amount_cents", { required: true }),
      text("currency", { max: 3 }),
      num("market_config_version", { onlyInt: true, min: 1 }),
      select("status", ["initialized", "pending", "success", "failed", "reversed"], { required: true }),
      cents("paystack_fee_cents"),
      cents("fee_restaurant_bearer_cents"),
      cents("fee_numo_bearer_cents"),
      json("split"),
      cents("credits_applied_cents"),
      date("paid_at"),
      text("failure_reason", { max: 300 }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_payments_reference ON payments (paystack_reference)",
      "CREATE INDEX idx_payments_order ON payments (order)",
    ],
  },

  {
    name: "payment_breakdowns",
    type: "base",
    // Settlement legs per order: restaurant food, delivery routing
    // (Uber Direct vs own courier), NUMO fees, credits tender, and any
    // off-Paystack shortfall (no wallet — recorded per transaction).
    listRule: MEMBER_GUARD_VIA_ORDERS,
    viewRule: MEMBER_GUARD_VIA_ORDERS,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("order", "orders", { required: true, cascadeDelete: true }),
      // Denormalized from order for rule scoping (set by services/api).
      rel("restaurant", "restaurants", { required: true }),
      rel("payment", "payments", { cascadeDelete: true }),
      select(
        "leg",
        ["restaurant_food", "restaurant_delivery", "numo_fees", "numo_delivery", "credits_tender", "shortfall", "paystack_fee_restaurant", "paystack_fee_numo", "card_amount", "restaurant_topup_from_credits", "processing_fee_allocated", "delivery_processing_pass_through"],
        { required: true },
      ),
      // 0-value legs are legitimate (e.g. numo_fees = 0) — PB `required`
      // rejects numeric 0, so this field is optional-but-always-written.
      cents("amount_cents"),
      text("settled_via", { max: 60 }),
      text("note", { max: 300 }),
      // Credits offset fees-first + restaurant top-up (iteration-2 decision):
      cents("card_amount_cents"),
      cents("credits_applied_cents"),
      cents("restaurant_topup_from_credits_cents"),
      cents("processing_fee_allocated_cents"),
      // Delivery processing pass-through (locked, NOT fee_ledger revenue):
      select("processing_fee_pass_through_scope", ["none", "delivery_only"]),
      cents("processing_fee_delivery_calculated_cents"),
      cents("processing_fee_delivery_actual_cents"),
      cents("processing_fee_delivery_variance_cents"),
      cents("delivery_processing_fee_customer_cents"),
      text("pass_through_disclosure_version", { max: 16 }),
    ],
    indexes: ["CREATE INDEX idx_payment_breakdowns_order ON payment_breakdowns (order)"],
  },

  {
    name: "refunds",
    type: "base",
    listRule: MEMBER_GUARD_VIA_ORDERS,
    viewRule: MEMBER_GUARD_VIA_ORDERS,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("order", "orders", { required: true, cascadeDelete: true }),
      // Denormalized from order for rule scoping (set by services/api).
      rel("restaurant", "restaurants", { required: true }),
      rel("payment", "payments"),
      text("paystack_refund_id", { max: 64 }),
      cents("amount_cents", { required: true }),
      text("reason", { max: 500 }),
      select("status", ["pending", "processed", "failed", "reversed"], { required: true }),
      rel("initiated_by", "users"),
      date("initiated_at"),
      date("processed_at"),
      // How the money came back: paystack_refund | paystack_reversal | clawback | invoice | settlement_hold
      text("mechanism", { max: 40 }),
    ],
    indexes: ["CREATE INDEX idx_refunds_order ON refunds (order)"],
  },

  {
    name: "chargebacks",
    type: "base",
    listRule: MEMBER_GUARD_VIA_ORDERS,
    viewRule: MEMBER_GUARD_VIA_ORDERS,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("order", "orders", { required: true, cascadeDelete: true }),
      // Denormalized from order for rule scoping (set by services/api).
      rel("restaurant", "restaurants", { required: true }),
      rel("payment", "payments"),
      text("paystack_dispute_id", { max: 64 }),
      cents("amount_cents", { required: true }),
      select("status", ["open", "under_review", "won", "lost", "resolved"], { required: true }),
      select("stage", ["charge_reversed", "awaiting_evidence", "evidence_submitted", "closed"]),
      date("evidence_due_at"),
      text("resolution_note", { max: 500 }),
    ],
    indexes: ["CREATE INDEX idx_chargebacks_order ON chargebacks (order)"],
  },

  // ===================== CREDITS / REFERRAL / ABUSE ======================

  {
    name: "champion_credit_ledger",
    type: "base",
    // Credits earned by group-order champions. User may read own entries;
    // writes are server-only.
    listRule: "@request.auth.id != \"\" && user = @request.auth.id",
    viewRule: "@request.auth.id != \"\" && user = @request.auth.id",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("user", "users", { required: true, cascadeDelete: true }),
      rel("order", "orders"),
      select("entry_type", ["earned", "spent", "expired", "reversed"], { required: true }),
      // Signed: reversals are negative entries.
      num("amount_cents", { onlyInt: true }),
      date("expires_at"),
      text("note", { max: 200 }),
    ],
    indexes: ["CREATE INDEX idx_champion_credit_ledger_user ON champion_credit_ledger (user)"],
  },

  {
    name: "credits_ledger",
    type: "base",
    // Numo Credits movements: welcome credit, referral, champion credits,
    // spend, expiry, refund reversal. Credits are a payment METHOD, not a
    // discount; non-withdrawable; expire 30 days after issue.
    listRule: "@request.auth.id != \"\" && user = @request.auth.id",
    viewRule: "@request.auth.id != \"\" && user = @request.auth.id",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("user", "users", { required: true, cascadeDelete: true }),
      select("source", ["welcome_credit", "referral", "champion_credit", "refund_reversal", "spend", "expiry"], { required: true }),
      // Signed: spend/expiry are negative.
      num("amount_cents", { onlyInt: true }),
      cents("balance_after_cents"),
      rel("order", "orders"),
      rel("referral", "referrals"),
      date("expires_at"),
      text("note", { max: 200 }),
    ],
    indexes: ["CREATE INDEX idx_credits_ledger_user ON credits_ledger (user)"],
  },

  {
    name: "referrals",
    type: "base",
    // Permanent codes; R25 each side; monthly caps and no-double-dipping are
    // enforced by services/api (see docs/pricing-fees.md + subscription docs).
    listRule:
      `(@request.auth.id != "" && referrer = @request.auth.id) || ` +
      `(@request.auth.id != "" && referred = @request.auth.id)`,
    viewRule:
      `(@request.auth.id != "" && referrer = @request.auth.id) || ` +
      `(@request.auth.id != "" && referred = @request.auth.id)`,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("referrer", "users", { required: true, cascadeDelete: true }),
      rel("referred", "users", { required: true, cascadeDelete: true }),
      text("code_snapshot", { max: 16 }),
      select("status", ["pending", "qualified", "paid", "accept_and_void", "ineligible"], { required: true }),
      rel("first_order", "orders"),
      date("referred_signup_at"),
      date("qualifies_at"),
      cents("payout_amount_cents"),
      text("void_reason", { max: 200 }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_referrals_referred ON referrals (referred)",
      "CREATE INDEX idx_referrals_referrer ON referrals (referrer)",
    ],
  },

  {
    name: "welcome_credit_eligibility",
    type: "base",
    // Organic signups only (never if a referral code was applied). One per
    // payment instrument (HMAC fingerprint), not per account.
    listRule: "@request.auth.id != \"\" && user = @request.auth.id",
    viewRule: "@request.auth.id != \"\" && user = @request.auth.id",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("user", "users", { required: true, cascadeDelete: true }),
      select("status", ["pending", "qualified", "paid", "ineligible", "expired"], { required: true }),
      bool("claimed"),
      secretText("claimed_instrument_fingerprint", { max: 128 }),
      json("qualifying_orders"),
      date("computed_at"),
      text("reason_code", { max: 64 }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_welcome_credit_eligibility_user ON welcome_credit_eligibility (user)",
    ],
  },

  {
    name: "abuse_checks",
    type: "base",
    // Keyed HMAC-SHA256 instrument fingerprints with rotatable key version.
    // Never blocks ordinary ordering — only credit eligibility. Appeals
    // recorded here. Privacy notice / legitimate interest applies (PAIA manual).
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("subject_user", "users", { required: true, cascadeDelete: true }),
      select("subject_type", ["welcome_credit", "referral"], { required: true }),
      secretText("payment_method_fingerprint_hmac", { max: 128 }),
      select("payment_method_type", ["card", "bank_account", "none"]),
      select("payment_provider", ["paystack", "none"]),
      num("hmac_key_version", { onlyInt: true, min: 1 }),
      select("decision", ["allow", "block_credits_only", "review"], { required: true }),
      text("reason_code", { max: 64 }),
      select("appeal_status", ["none", "submitted", "under_review", "upheld", "rejected"]),
      text("appeal_note", { max: 500 }),
      rel("reviewed_by", "users"),
    ],
    indexes: [
      "CREATE INDEX idx_abuse_checks_user ON abuse_checks (subject_user)",
      "CREATE INDEX idx_abuse_checks_fingerprint ON abuse_checks (payment_method_fingerprint_hmac)",
    ],
  },

  // ========================= PROMOTIONS / DISCOUNTS ======================

  {
    name: "promotions",
    type: "base",
    // Restaurant-created, restaurant-funded, restaurant-specific. One
    // discount per order (enforced server-side); not redeemable platform-wide.
    listRule: OWNER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: OWNER_GUARD(),
    updateRule: OWNER_GUARD() + " && " + LOCK("restaurant", "redemption_count", "attributed_orders_count", "attributed_revenue_cents"),
    deleteRule: OWNER_GUARD(),
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      text("name", { required: true, max: 120 }),
      text("code", { required: true, max: 32, pattern: "^[A-Z0-9]{4,32}$" }),
      select("discount_type", ["percentage", "fixed"], { required: true }),
      num("percentage_bps", { onlyInt: true, min: 0, max: 10000 }),
      cents("fixed_amount_cents"),
      cents("max_discount_amount_cents"),
      cents("min_food_subtotal_cents"),
      num("usage_limit", { onlyInt: true, min: 0 }),
      num("per_customer_limit", { onlyInt: true, min: 0 }),
      date("starts_at"),
      date("ends_at"),
      select("status", ["active", "paused", "ended"], { required: true }),
      num("redemption_count", { onlyInt: true, min: 0 }),
      num("attributed_orders_count", { onlyInt: true, min: 0 }),
      cents("attributed_revenue_cents"),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_promotions_code_restaurant ON promotions (code, restaurant)",
    ],
  },

  {
    name: "vouchers",
    type: "base",
    // Platform vouchers (iteration-4 Gap 1: redeemable at checkout).
    // Vouchers/welcome/referral credits are NOT restaurant promotions.
    // restaurant is empty for platform-wide vouchers; eligible_items (JSON of
    // menu_item ids) restricts the redemption scope when set.
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text("code", { required: true, max: 32 }),
      select("type", ["welcome_credit", "referral_credit", "manual", "discount"], { required: true }),
      cents("value_cents"),
      select("status", ["active", "disabled", "expired"], { required: true }),
      date("expires_at"),
      cents("min_food_subtotal_cents"),
      num("usage_limit", { onlyInt: true, min: 0 }),
      num("per_customer_limit", { onlyInt: true, min: 0 }),
      num("redemption_count", { onlyInt: true, min: 0 }),
      rel("restaurant", "restaurants"),
      json("eligible_items"),
      select("days_window", ["any", "weekdays", "weekends"]),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_vouchers_code ON vouchers (code)"],
  },

  {
    name: "discounts_applied",
    type: "base",
    // One discount per order; attribution rows for restaurant analytics.
    listRule: MEMBER_GUARD_VIA_ORDERS,
    viewRule: MEMBER_GUARD_VIA_ORDERS,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("order", "orders", { required: true, cascadeDelete: true }),
      // Denormalized from order for rule scoping (set by services/api).
      rel("restaurant", "restaurants", { required: true }),
      rel("promotion", "promotions"),
      text("code_snapshot", { required: true, max: 32 }),
      cents("total_discount_cents"),
      // Item-level vouchers (iteration-8 §4): the discount basis split.
      cents("eligible_subtotal_cents"),
      cents("ineligible_subtotal_cents"),
      json("participant_allocations"),
      bool("restaurant_funded"),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_discounts_applied_order ON discounts_applied (order)",
    ],
  },

  // ==================== MINI-WEBSITE / PROFILES / SEO ====================

  {
    name: "restaurant_profiles",
    type: "base",
    // One public mini-website per location. Four layout presets ONLY; no
    // arbitrary HTML/CSS/JS (bounded section reorder via section_order JSON
    // validated server-side). Publish immediately after validation.
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: MEMBER_GUARD() + " && " + LOCK("restaurant", "published_version", "publish_status"),
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      select("layout_preset", ["editorial", "menu_first", "gallery", "contemporary"], { required: true }),
      json("section_order"),
      json("brand_tokens"),
      select("typography_preset", ["classic", "modern", "warm"]),
      editor("story"),
      bool("ai_disclosure"),
      rel("published_version", "profile_versions"),
      select("publish_status", ["draft", "published"], { required: true }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_restaurant_profiles_restaurant ON restaurant_profiles (restaurant)",
    ],
  },

  {
    name: "profile_versions",
    type: "base",
    // Immutable published snapshots (publish history).
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      num("version", { onlyInt: true, min: 1 }),
      json("snapshot"),
      date("published_at"),
      rel("published_by", "users"),
    ],
    indexes: ["CREATE INDEX idx_profile_versions_restaurant ON profile_versions (restaurant)"],
  },

  {
    name: "media_assets",
    type: "base",
    // Gallery max 20 images / 10MB each; menu items max 4 images (file field
    // maxSelect on menu_items/images). Rights confirmation + alt text are
    // required server-side for gallery/menu imagery.
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: MEMBER_GUARD() + " && " + LOCK("restaurant", "file", "size_bytes"),
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      file("file", { required: true, maxSize: 10 * 1024 * 1024, mimeTypes: ["image/jpeg", "image/png", "image/webp"] }),
      select("kind", ["gallery", "menu_item", "logo", "cover", "story"], { required: true }),
      text("alt_text", { max: 300 }),
      bool("rights_confirmed"),
      bool("is_ai_generated"),
      num("size_bytes", { onlyInt: true, min: 0 }),
      // Moderation (iteration-4 Gap 5): replaces the alt-text marker hack.
      select("moderation_status", ["live", "reported", "hidden", "removed"]),
      num("reported_count", { onlyInt: true, min: 0 }),
    ],
    indexes: ["CREATE INDEX idx_media_assets_restaurant ON media_assets (restaurant, kind)"],
  },

  {
    name: "reviews",
    type: "base",
    // One review per completed order. Public read of published reviews;
    // author edits via the API layer (24h window enforced server-side);
    // unpublish is admin/superuser-side. Aggregate rating on restaurants is
    // COMPUTED FROM published reviews (the field had no source before —
    // pre-start #3).
    listRule: "published = true",
    viewRule: "published = true || (@request.auth.id != \"\" && customer = @request.auth.id)",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      rel("order", "orders", { required: true, cascadeDelete: true }),
      rel("customer", "users", { required: true, cascadeDelete: true }),
      num("rating", { required: true, onlyInt: true, min: 1, max: 5 }),
      text("text", { max: 2000 }),
      bool("published"),
      num("reported_count", { onlyInt: true, min: 0 }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_reviews_order ON reviews (order)",
      "CREATE INDEX idx_reviews_restaurant ON reviews (restaurant, published)",
    ],
  },

  {
    name: "customer_payment_methods",
    type: "base",
    // Card vaulting via Paystack authorization codes (iteration-8 §2).
    // NEVER raw card data — Paystack returns the authorization object from
    // hosted checkout / charge_authorization; we store only its metadata.
    listRule: "@request.auth.id != \"\" && customer = @request.auth.id",
    viewRule: "@request.auth.id != \"\" && customer = @request.auth.id",
    createRule: null,
    updateRule: "@request.auth.id != \"\" && customer = @request.auth.id",
    deleteRule: "@request.auth.id != \"\" && customer = @request.auth.id",
    fields: [
      rel("customer", "users", { required: true, cascadeDelete: true }),
      text("provider", { required: true, max: 24 }),
      secretText("authorization_code", { required: true, max: 64 }),
      text("brand", { max: 40 }),
      text("last4", { max: 4 }),
      num("exp_month", { onlyInt: true, min: 1, max: 12 }),
      num("exp_year", { onlyInt: true, min: 2024, max: 2100 }),
      text("bin", { max: 8 }),
      bool("is_default"),
      secretText("card_fingerprint_hmac", { max: 128 }),
      date("last_used_at"),
      select("status", ["active", "expired", "removed"], { required: true }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_customer_payment_methods_auth ON customer_payment_methods (authorization_code)",
      "CREATE INDEX idx_customer_payment_methods_customer ON customer_payment_methods (customer, status)",
    ],
  },

  {
    name: "webhook_events",
    type: "base",
    // Idempotency for Paystack webhook deliveries (iteration-8 §3): the
    // event id is the dedupe key; duplicate deliveries no-op.
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text("event_id", { required: true, max: 100 }),
      text("event_type", { required: true, max: 60 }),
      text("reference", { max: 100 }),
      json("payload_summary"),
      select("outcome", ["processed", "ignored", "rejected_amount_mismatch", "unknown_subscription"], { required: true }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_webhook_events_event_id ON webhook_events (event_id)",
    ],
  },

  {
    name: "support_tickets",
    type: "base",
    // In-app support requests (iteration-6 §3): customer submissions with an
    // optional order link; staff triage/respond/close in the admin app.
    listRule: "@request.auth.id != \"\" && customer = @request.auth.id",
    viewRule: "@request.auth.id != \"\" && customer = @request.auth.id",
    createRule: "@request.auth.id != \"\"",
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("customer", "users", { required: true, cascadeDelete: true }),
      rel("order", "orders"),
      select("category", ["order_issue", "payment", "refunds", "account", "feedback", "other"], { required: true }),
      text("description", { required: true, max: 2000 }),
      select("status", ["open", "responded", "closed"], { required: true }),
      text("response", { max: 2000 }),
    ],
    indexes: [
      "CREATE INDEX idx_support_tickets_customer ON support_tickets (customer, status)",
    ],
  },

  {
    name: "customer_addresses",
    type: "base",
    // Saved delivery addresses (iteration-6 §3): full CRUD by the owner.
    listRule: "@request.auth.id != \"\" && user = @request.auth.id",
    viewRule: "@request.auth.id != \"\" && user = @request.auth.id",
    createRule: "@request.auth.id != \"\" && user = @request.auth.id",
    updateRule: "@request.auth.id != \"\" && user = @request.auth.id",
    deleteRule: "@request.auth.id != \"\" && user = @request.auth.id",
    fields: [
      rel("user", "users", { required: true, cascadeDelete: true }),
      text("label", { required: true, max: 60 }),
      text("address_line1", { required: true, max: 200 }),
      text("suburb", { max: 100 }),
      text("city", { required: true, max: 100 }),
      text("contact_name", { max: 120 }),
      text("contact_phone", { max: 32 }),
      text("notes", { max: 300 }),
      bool("is_default"),
    ],
    indexes: [
      "CREATE INDEX idx_customer_addresses_user ON customer_addresses (user)",
    ],
  },

  {
    name: "admin_audit_log",
    type: "base",
    // Append-only audit for manual admin overrides (iteration-6 §5): KYC
    // override, subscription actions, user suspension. Never edited.
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("actor", "users", { required: true }),
      select("action", ["kyc_override", "subscription_waiver", "subscription_paid", "trial_extended", "force_renew", "user_suspended", "user_reinstated", "mfa_reset"], { required: true }),
      text("target_collection", { required: true, max: 60 }),
      text("target_id", { required: true, max: 40 }),
      text("reason", { required: true, max: 500 }),
    ],
    indexes: [
      "CREATE INDEX idx_admin_audit_target ON admin_audit_log (target_collection, target_id)",
    ],
  },

  {
    name: "content_reports",
    type: "base",
    // Post-publish report button. Any authenticated user may report;
    // moderation is admin/superuser-side; owners see reports on their own
    // listing.
    listRule:
      `(@request.auth.id != "" && reported_by_user = @request.auth.id) || ` +
      MEMBER_GUARD(),
    viewRule:
      `(@request.auth.id != "" && reported_by_user = @request.auth.id) || ` +
      MEMBER_GUARD(),
    createRule: AUTHED,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      rel("media_asset", "media_assets"),
      rel("profile_version", "profile_versions"),
      rel("menu_item", "menu_items"),
      rel("review", "reviews"),
      select("target_type", ["profile_header", "image_lightbox", "menu_item", "review", "other"], { required: true }),
      select("reason", ["misleading_image", "ai_misrepresentation", "inappropriate_content", "copyright", "wrong_info", "other"], { required: true }),
      select("status", ["open", "reviewing", "actioned", "dismissed"], { required: true }),
      rel("reported_by_user", "users"),
      text("note", { max: 500 }),
    ],
    indexes: ["CREATE INDEX idx_content_reports_restaurant ON content_reports (restaurant, status)"],
  },

  {
    name: "seo_profiles",
    type: "base",
    // Permanent slug, canonical URL, JSON-LD where eligible, completeness
    // gate for indexation. Public pages are SSR'd by the apps — PocketBase
    // public rules are never opened for this data.
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: MEMBER_GUARD() + " && " + LOCK("restaurant", "indexable", "completeness_score", "slug"),
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      text("slug", { required: true, max: 160, pattern: "^[a-z0-9-]+$" }),
      url("canonical_url"),
      text("meta_title", { max: 120 }),
      text("meta_description", { max: 300 }),
      bool("jsonld_enabled"),
      bool("indexable"),
      num("completeness_score", { onlyInt: true, min: 0, max: 100 }),
      bool("sitemap_include"),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_seo_profiles_restaurant ON seo_profiles (restaurant)"],
  },

  // =========================== SUBSCRIPTIONS =============================

  {
    name: "subscriptions",
    type: "base",
    // Plans differ by software features, NOT fees (commission is 0 on every
    // plan and no plan gates order intake, payments, KYC, QR/counter
    // ordering, group orders or delivery). Starter R399 validated; Growth
    // R799 / Business R1499 proposed+configurable. Monthly in advance,
    // 14-day trial, 7-day grace, orders disabled after grace; history
    // stays read-only.
    listRule: OWNER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      // Org-anchored billing (one subscription per organisation, not per location).
      rel("organisation", "organisations", { required: true, cascadeDelete: true }),
      rel("restaurant", "restaurants"),
      select("plan_id", ["starter", "growth", "business", "enterprise"], { required: true }),
      select("status", ["trial", "active", "past_due", "grace", "cancelled", "expired"], { required: true }),
      select("billing_cycle", ["monthly"], { required: true }),
      cents("price_cents"),
      date("trial_ends_at"),
      date("current_period_start"),
      date("current_period_end"),
      date("grace_ends_at"),
      bool("orders_disabled"),
      bool("cancel_at_period_end"),
      secretText("paystack_customer_code", { max: 64 }),
      secretText("paystack_subscription_code", { max: 64 }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_subscriptions_organisation ON subscriptions (organisation)",
    ],
  },

  {
    name: "operating_hours",
    type: "base",
    // Operational trading hours per restaurant + day-of-week (iteration-4
    // Gap 4): the live source for is_currently_open — NEVER a publish snapshot.
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      // NB: not `required` — PocketBase treats numeric 0 (Sunday) as blank.
      num("day_of_week", { onlyInt: true, min: 0, max: 6 }),
      text("open_time", { required: true, max: 5, pattern: "^\\d{2}:\\d{2}$" }),
      text("close_time", { required: true, max: 5, pattern: "^\\d{2}:\\d{2}$" }),
      bool("is_closed"),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_operating_hours_unique ON operating_hours (restaurant, day_of_week)",
    ],
  },

  {
    name: "special_hours",
    type: "base",
    // Date overrides (public holidays, closures): wins over operating_hours.
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      date("date", { required: true }),
      select("status", ["open", "closed"], { required: true }),
      text("open_time", { max: 5 }),
      text("close_time", { max: 5 }),
      text("note", { max: 200 }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_special_hours_unique ON special_hours (restaurant, date)",
    ],
  },

  {
    name: "website_leads",
    type: "base",
    // Marketing-site intake (waitlist, restaurant applications, contact
    // messages). ALL rules are null — including create — so the public
    // website can never write directly: leads are created ONLY through the
    // website app's server functions with the superuser client, which apply
    // validation, a 5/hour per ip_hash rate limit and duplicate-window
    // checks first. Reads/status changes are staff operations (apps/admin).
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      select("type", ["customer_waitlist", "restaurant_application", "contact"], { required: true }),
      text("name", { required: true, max: 120 }),
      email("email", { required: true }),
      text("phone", { max: 32 }),
      text("restaurant_name", { max: 160 }),
      text("area", { max: 100 }),
      json("cuisines"),
      text("message", { max: 2000 }),
      bool("consent", { required: true }),
      text("source", { max: 40 }),
      select("status", ["new", "contacted", "closed"], { required: true }),
      // Abuse-protection metadata (salted hash — never the raw IP).
      text("ip_hash", { max: 80 }),
      text("user_agent", { max: 300 }),
    ],
    indexes: [
      "CREATE INDEX idx_website_leads_ip_created ON website_leads (ip_hash, created)",
      "CREATE INDEX idx_website_leads_type_status ON website_leads (type, status)",
    ],
  },

  // ============================= DELIVERY ================================

  {
    name: "delivery_jobs",
    type: "base",
    // Uber Direct dispatch. NUMO collects delivery in its share and pays
    // Uber separately — Uber is NOT a Paystack subaccount. quote_cents is the
    // internal courier cost and is NEVER deducted from restaurant settlement.
    listRule: MEMBER_GUARD("restaurant_ref"),
    viewRule: MEMBER_GUARD("restaurant_ref"),
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("order", "orders", { required: true, cascadeDelete: true }),
      // Denormalized from order for rule scoping (set by services/api).
      rel("restaurant", "restaurants", { required: true }),
      rel("restaurant_ref", "restaurants"),
      select("provider", ["uber_direct", "restaurant_courier", "mock"], { required: true }),
      text("provider_job_id", { max: 100 }),
      select(
        "status",
        ["quoted", "accepted", "en_route_to_pickup", "picked_up", "en_route_to_dropoff", "delivered", "cancelled", "failed"],
        { required: true },
      ),
      cents("quote_cents"),
      text("provider_quote_id", { max: 100 }),
      date("quote_expires_at"),
      num("quote_eta_minutes", { onlyInt: true, min: 0 }),
      // Actual Uber cost (internal; never deducted from restaurant settlement).
      cents("cost_cents"),
      cents("wait_time_fee_cents"),
      cents("cancellation_fee_cents"),
      cents("return_trip_fee_cents"),
      cents("customer_delivery_cents"),
      json("pickup_address"),
      json("dropoff_address"),
      json("courier"),
      url("tracking_url"),
      text("failure_reason", { max: 300 }),
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_delivery_jobs_order ON delivery_jobs (order)",
    ],
  },

  // ====================== WORKER / LINKS / QR ============================

  {
    name: "short_links",
    type: "base",
    // Created by services/worker only (authenticated endpoints). Redirects
    // go through the worker; no public list access.
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text("code", { required: true, max: 12, pattern: "^[a-hj-np-z2-9]{4,12}$" }),
      url("target_url", { required: true }),
      select("link_type", ["restaurant_ordering", "order_collection", "restaurant_profile"], { required: true }),
      rel("restaurant", "restaurants"),
      rel("order", "orders"),
      num("click_count", { onlyInt: true, min: 0 }),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_short_links_code ON short_links (code)"],
  },

  {
    name: "qr_codes",
    type: "base",
    listRule: MEMBER_GUARD(),
    viewRule: MEMBER_GUARD(),
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      rel("restaurant", "restaurants", { required: true, cascadeDelete: true }),
      text("code", { required: true, max: 12 }),
      select("kind", ["table", "marketing", "profile"], { required: true }),
      url("target_url", { required: true }),
      rel("table", "tables", { cascadeDelete: true }),
    ],
    indexes: ["CREATE UNIQUE INDEX idx_qr_codes_code ON qr_codes (code)"],
  },

  {
    name: "template_links",
    type: "base",
    // Canva template library is LINKS ONLY (no in-app customization).
    listRule: "",
    viewRule: "",
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      text("title", { required: true, max: 160 }),
      select("category", ["social_post", "menu_board", "flyer", "packaging", "announcement", "ordering", "product", "event", "appreciation"], { required: true }),
      url("url", { required: true }),
      url("thumbnail_url"),
      text("language", { max: 8 }),
    ],
  },
];
