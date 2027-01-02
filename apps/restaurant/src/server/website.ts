/**
 * Website & mini-website editor server functions (iteration 3).
 *
 * Auth model:
 *  - every function passes requireMembership() (session cookie → membership);
 *  - "save" paths (service flags, contact) use the user's own token — the
 *    restaurants update rule is the owner guard plus the LOCKED field list
 *    (status/slug/location/organisation/paystack/verification can never be
 *    sent — this code never attempts them);
 *  - publish/rollback write restaurant_profiles (publish_status is locked
 *    from user tokens), profile_versions (no client create rule) and
 *    seo_profiles (indexable/completeness locked) — those run on the
 *    superuser client strictly AFTER the membership check;
 *  - media_assets create/delete have no client rules → superuser; alt-text/
 *    rights/AI edits keep the user token (the update rule allows exactly
 *    those fields).
 *
 * Publish pipeline: load restaurant context → validateProfile(input, ctx)
 * → write restaurant_profiles + profile_versions (nextVersionNumber +
 * snapshot) → computeCompleteness → seo_profiles upsert. Immediate publish,
 * no pre-moderation; content_reports surface as read-only info.
 *
 * Trading hours are OPERATIONAL data (iteration-4 Gap 4): operating_hours +
 * special_hours collections are the live sources, written through the
 * saveHoursFn below (saveOperatingHours from services/api after the
 * membership check — both collections have NO client rules, so the
 * superuser client after requireMembership is the only honest path), and
 * publish snapshots NEVER contain hours (the version bump still happens).
 */

import { createServerFn } from "@tanstack/react-start";
import { PB_COLLECTIONS } from "@numo/types";
import type { LayoutPreset, ProfileSection } from "@numo/types";
import { loadHours, saveOperatingHours } from "@numo/api";
import { hoursHasOpenDay, isValidTime, weeklyFromRows } from "../lib/website-logic.js";
import type {
  FnResult,
  MediaAssetDto,
  PublishProfileResultDto,
  RollbackResultDto,
  SaveHoursDto,
  SaveServiceFlagsDto,
  TodaySpecialDto,
  WebsiteDataDto,
  WebsiteMediaAssetDto,
  ContentReportDto,
  ProfileVersionDto,
  OperatingHoursRowDto,
  SpecialHoursRowDto,
} from "../lib/api-types.js";
import { requireCapability, GuardError,
  bool,
  fnError,
  fnOk,
  num,
  parseJson,
  requireMembership,
  str,
  toFnError, } from "./fn-kit.js";

const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const MEDIA_KINDS = new Set(["gallery", "logo", "cover"]);
const STORY_MAX_LENGTH = 5000;

function mediaUrl(browserUrl: string, collection: string, id: string, fileName: string): string | null {
  return fileName ? `${browserUrl}/api/files/${collection}/${id}/${fileName}` : null;
}

function toMediaAssetDto(
  browserUrl: string,
  row: Record<string, unknown>,
  id: string,
): MediaAssetDto {
  const fileName = str(row, "file");
  return {
    id,
    kind: str(row, "kind"),
    fileName,
    altText: str(row, "alt_text"),
    rightsConfirmed: row.rights_confirmed === true,
    isAiGenerated: row.is_ai_generated === true,
    sizeBytes: num(row, "size_bytes"),
    moderationStatus: str(row, "moderation_status", "live"),
    url: mediaUrl(browserUrl, PB_COLLECTIONS.mediaAssets, id, fileName),
  };
}

// ---------------------------------------------------------------------------
// shared restaurant context loader
// ---------------------------------------------------------------------------

interface RestaurantPublishContext {
  restaurantRecord: Record<string, unknown>;
  cuisinesCount: number;
  hasContact: boolean;
  hasLocation: boolean;
  mediaRows: { id: string; record: Record<string, unknown> }[];
  menuCategoriesWithPricedItems: number;
  hasMenuWithPricedItems: boolean;
  orderingEnabled: boolean;
  /** Live operational hours — the completeness gate's hasHours source. */
  operatingHours: OperatingHoursRowDto[];
}

async function loadPublishContext(
  guard: Awaited<ReturnType<typeof requireMembership>>,
): Promise<RestaurantPublishContext> {
  const restaurant = await guard.suPb
    .collection(PB_COLLECTIONS.restaurants)
    .getOne(guard.restaurantId, { expand: "location", requestKey: null });
  const r = restaurant as unknown as Record<string, unknown>;

  const cuisines = await guard.suPb
    .collection(PB_COLLECTIONS.restaurantCuisines)
    .getFullList({ filter: `restaurant = "${guard.restaurantId}"`, requestKey: null });

  const mediaRows = await guard.suPb
    .collection(PB_COLLECTIONS.mediaAssets)
    .getFullList({ filter: `restaurant = "${guard.restaurantId}"`, requestKey: null });

  // Gap 4: operational hours (live rows, never a publish snapshot).
  const { hours: hourRows } = await loadHours(guard.suPb, guard.restaurantId);
  const operatingHours: OperatingHoursRowDto[] = hourRows.map((h) => ({
    dayOfWeek: h.dayOfWeek,
    openTime: h.openTime,
    closeTime: h.closeTime,
    isClosed: h.isClosed,
  }));

  const categories = await guard.suPb
    .collection(PB_COLLECTIONS.menuCategories)
    .getFullList({
      filter: `restaurant = "${guard.restaurantId}" && is_active = true`,
      requestKey: null,
    });
  const pricedItems = await guard.suPb
    .collection(PB_COLLECTIONS.menuItems)
    .getFullList({
      filter: `restaurant = "${guard.restaurantId}" && price_cents > 0 && is_available = true`,
      requestKey: null,
    });
  const pricedCategoryIds = new Set(
    pricedItems.map((item) => str(item as unknown as Record<string, unknown>, "category")),
  );

  const location = (restaurant.expand?.location ?? null) as Record<string, unknown> | null;
  const flags = {
    deliveryEnabled: bool(r, "delivery_enabled"),
    collectionEnabled: bool(r, "collection_enabled"),
    dineInEnabled: bool(r, "dine_in_enabled"),
    groupOrderEnabled: bool(r, "group_order_enabled"),
  };

  return {
    restaurantRecord: r,
    cuisinesCount: cuisines.length,
    hasContact:
      Boolean(str(r, "phone")) ||
      Boolean(str(r, "contact_email")) ||
      Boolean(str(r, "website_url")) ||
      Boolean(str(r, "instagram_url")) ||
      Boolean(str(r, "facebook_url")),
    hasLocation: Boolean(
      location && (str(location, "address_line1") || str(location, "city")),
    ),
    mediaRows: mediaRows.map((row) => ({ id: row.id, record: row as unknown as Record<string, unknown> })),
    menuCategoriesWithPricedItems: categories.filter((c) => pricedCategoryIds.has(c.id)).length,
    hasMenuWithPricedItems: pricedItems.length > 0,
    orderingEnabled:
      flags.deliveryEnabled || flags.collectionEnabled || flags.dineInEnabled || flags.groupOrderEnabled,
    operatingHours,
  };
}

// ---------------------------------------------------------------------------
// website data (editor bootstrap)
// ---------------------------------------------------------------------------

export const websiteDataFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<FnResult<WebsiteDataDto>> => {
    try {
      const guard = await requireCapability("website");
      const ctx = await loadPublishContext(guard);
      const r = ctx.restaurantRecord;
      const browserUrl = guard.deps.api.getBrowserPocketbaseUrl();

      const profileRows = await guard.suPb
        .collection(PB_COLLECTIONS.restaurantProfiles)
        .getList(1, 1, { filter: `restaurant = "${guard.restaurantId}"`, requestKey: null });
      const profileRecord = profileRows.items[0] as unknown as Record<string, unknown> | undefined;

      const versionRows = await guard.suPb
        .collection(PB_COLLECTIONS.profileVersions)
        .getFullList({
          filter: `restaurant = "${guard.restaurantId}"`,
          sort: "-version",
          requestKey: null,
        });
      const versions: ProfileVersionDto[] = versionRows.map((row) => ({
        id: row.id,
        version: num(row as unknown as Record<string, unknown>, "version"),
        publishedAt: (row as unknown as Record<string, unknown>).published_at
          ? String((row as unknown as Record<string, unknown>).published_at)
          : null,
      }));

      // Gap 4: hours come from the OPERATIONAL collections (live), never a
      // publish snapshot. Special hours ride along for the editor list.
      const { hours: loadedHours, specialDays: loadedSpecialDays } = await loadHours(
        guard.suPb,
        guard.restaurantId,
      );
      const operatingHours: OperatingHoursRowDto[] = loadedHours.map((h) => ({
        dayOfWeek: h.dayOfWeek,
        openTime: h.openTime,
        closeTime: h.closeTime,
        isClosed: h.isClosed,
      }));
      const specialHours: SpecialHoursRowDto[] = loadedSpecialDays.map((s) => ({
        date: s.date,
        status: s.status,
        ...(s.openTime ? { openTime: s.openTime } : {}),
        ...(s.closeTime ? { closeTime: s.closeTime } : {}),
        ...(s.note ? { note: s.note } : {}),
      }));

      const reportRows = await guard.userPb
        .collection(PB_COLLECTIONS.contentReports)
        .getFullList({
          filter: `restaurant = "${guard.restaurantId}"`,
          sort: "-created",
          requestKey: null,
        });
      const contentReports: ContentReportDto[] = reportRows.map((row) => {
        const rep = row as unknown as Record<string, unknown>;
        return {
          id: row.id,
          reason: str(rep, "reason"),
          status: str(rep, "status"),
          note: str(rep, "note"),
          createdAt: row.created,
        };
      });

      const completeness = guard.deps.api.computeCompleteness({
        status: str(r, "status"),
        name: str(r, "name"),
        hasLogo: Boolean(str(r, "logo")) || ctx.mediaRows.some((m) => str(m.record, "kind") === "logo"),
        hasDescription:
          Boolean(str(r, "description")) ||
          (typeof profileRecord?.story === "string" && profileRecord.story.trim().length > 0),
        photoCount: ctx.mediaRows.filter((m) => str(m.record, "kind") === "gallery").length,
        menuCategoriesWithPricedItems: ctx.menuCategoriesWithPricedItems,
        hasHours: hoursHasOpenDay(weeklyFromRows(operatingHours)),
        hasLocation: ctx.hasLocation,
      });

      const brandTokens = (parseJson(profileRecord?.brand_tokens) ?? {}) as Record<string, string>;

      return fnOk({
        restaurant: {
          id: guard.restaurantId,
          name: str(r, "name"),
          slug: str(r, "slug"),
          status: str(r, "status"),
          description: str(r, "description"),
          logoUrl: mediaUrl(browserUrl, PB_COLLECTIONS.restaurants, guard.restaurantId, str(r, "logo")),
          coverImageUrl: mediaUrl(browserUrl, PB_COLLECTIONS.restaurants, guard.restaurantId, str(r, "cover_image")),
          cuisinesCount: ctx.cuisinesCount,
          hasLocation: ctx.hasLocation,
          hasContact: ctx.hasContact,
          hasMenuWithPricedItems: ctx.hasMenuWithPricedItems,
          orderingEnabled: ctx.orderingEnabled,
          flags: {
            deliveryEnabled: bool(r, "delivery_enabled"),
            collectionEnabled: bool(r, "collection_enabled"),
            deliveryMode: str(r, "delivery_mode"),
            dineInEnabled: bool(r, "dine_in_enabled"),
            payAtTillEnabled: bool(r, "pay_at_till_enabled"),
            cashAtTillEnabled: bool(r, "cash_at_till_enabled"),
            groupOrderEnabled: bool(r, "group_order_enabled"),
          },
          contact: {
            phone: str(r, "phone"),
            contactEmail: str(r, "contact_email"),
            websiteUrl: str(r, "website_url"),
            instagramUrl: str(r, "instagram_url"),
            facebookUrl: str(r, "facebook_url"),
          },
        },
        profile: profileRecord
          ? {
              layoutPreset: str(profileRecord, "layout_preset", "editorial"),
              sectionOrder: Array.isArray(profileRecord.section_order)
                ? (profileRecord.section_order as unknown[]).map(String)
                : [],
              brandTokens: {
                primaryToken: brandTokens.primaryToken,
                accentToken: brandTokens.accentToken,
                backgroundToken: brandTokens.backgroundToken,
              },
              typographyPreset: str(profileRecord, "typography_preset", "classic"),
              story: str(profileRecord, "story"),
              aiDisclosure: profileRecord.ai_disclosure === true,
              publishStatus: str(profileRecord, "publish_status", "draft"),
            }
          : null,
        operatingHours,
        specialHours,
        versions,
        media: ctx.mediaRows.map((m) => {
          const dto = toMediaAssetDto(browserUrl, m.record, m.id);
          return {
            id: dto.id,
            kind: dto.kind,
            fileName: dto.fileName,
            altText: dto.altText,
            rightsConfirmed: dto.rightsConfirmed,
            isAiGenerated: dto.isAiGenerated,
            sizeBytes: dto.sizeBytes,
            moderationStatus: dto.moderationStatus,
            url: dto.url,
          } satisfies WebsiteMediaAssetDto;
        }),
        contentReports,
        completeness,
        // Approved tokens / typography presets come from the domain package
        // at runtime — one source of truth, delivered via the DTO.
        brandTokenOptions: guard.deps.api.APPROVED_BRAND_TOKENS,
        typographyPresets: [...guard.deps.api.TYPOGRAPHY_PRESETS],
        galleryLimit: guard.deps.api.GALLERY_MAX_IMAGES,
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  },
);

// ---------------------------------------------------------------------------
// media uploads (rights + alt text REQUIRED; limits enforced server-side)
// ---------------------------------------------------------------------------

export const uploadMediaAssetFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    input as {
      kind: string;
      fileName: string;
      mimeType: string;
      base64: string;
      sizeBytes: number;
      altText: string;
      rightsConfirmed: boolean;
      isAiGenerated: boolean;
    },
  )
  .handler(async ({ data }): Promise<FnResult<MediaAssetDto>> => {
    try {
      const guard = await requireCapability("website");
      const kind = str(data as unknown as Record<string, unknown>, "kind");
      if (!MEDIA_KINDS.has(kind)) {
        return fnError("invalid_input", { kind: "Unsupported asset kind." });
      }
      const altText = str(data as unknown as Record<string, unknown>, "altText").trim();
      if (!altText) {
        return fnError("alt_text_required", { altText: "Alt text is required for every image." });
      }
      if (data.rightsConfirmed !== true) {
        return fnError("rights_not_confirmed", {
          rightsConfirmed: "Confirm you have the rights to use this image.",
        });
      }
      const buffer = Buffer.from(str(data as unknown as Record<string, unknown>, "base64"), "base64");
      if (!buffer.byteLength || buffer.byteLength > IMAGE_MAX_BYTES || Number(data.sizeBytes) > IMAGE_MAX_BYTES) {
        return fnError("image_too_large", { file: "Images are limited to 10MB each." });
      }

      if (kind === "gallery") {
        const existing = await guard.suPb
          .collection(PB_COLLECTIONS.mediaAssets)
          .getFullList({
            filter: `restaurant = "${guard.restaurantId}" && kind = "gallery"`,
            requestKey: null,
          });
        if (existing.length >= guard.deps.api.GALLERY_MAX_IMAGES) {
          return fnError("gallery_limit", {
            gallery: `The gallery is limited to ${guard.deps.api.GALLERY_MAX_IMAGES} images.`,
          });
        }
      }

      const fd = new FormData();
      fd.append("restaurant", guard.restaurantId);
      fd.append("kind", kind);
      fd.append("alt_text", altText.slice(0, 300));
      fd.append("rights_confirmed", data.rightsConfirmed ? "true" : "false");
      fd.append("is_ai_generated", data.isAiGenerated ? "true" : "false");
      fd.append("size_bytes", String(buffer.byteLength));
      const bytes = new Uint8Array(buffer);
      fd.append("file", new Blob([bytes], { type: data.mimeType || "image/jpeg" }), data.fileName || "image");

      const record = await guard.suPb.collection(PB_COLLECTIONS.mediaAssets).create(fd);
      const row = record as unknown as Record<string, unknown>;
      const browserUrl = guard.deps.api.getBrowserPocketbaseUrl();
      return fnOk(toMediaAssetDto(browserUrl, row, record.id));
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

export const updateMediaAssetFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    input as { id: string; altText?: string; rightsConfirmed?: boolean; isAiGenerated?: boolean },
  )
  .handler(async ({ data }): Promise<FnResult<{ updated: true }>> => {
    try {
      const guard = await requireCapability("website");
      const update: Record<string, unknown> = {};
      if (typeof data.altText === "string") {
        const altText = data.altText.trim();
        if (!altText) return fnError("alt_text_required", { altText: "Alt text cannot be empty." });
        update.alt_text = altText.slice(0, 300);
      }
      if (typeof data.rightsConfirmed === "boolean") update.rights_confirmed = data.rightsConfirmed;
      if (typeof data.isAiGenerated === "boolean") update.is_ai_generated = data.isAiGenerated;
      if (Object.keys(update).length === 0) return fnOk({ updated: true });
      // User token — the media_assets update rule allows exactly these fields.
      await guard.userPb.collection(PB_COLLECTIONS.mediaAssets).update(data.id, update);
      return fnOk({ updated: true });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

export const deleteMediaAssetFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { id: string })
  .handler(async ({ data }): Promise<FnResult<{ deleted: true }>> => {
    try {
      const guard = await requireCapability("website");
      await guard.suPb.collection(PB_COLLECTIONS.mediaAssets).delete(data.id);
      return fnOk({ deleted: true });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

// ---------------------------------------------------------------------------
// service flags + contact (user token — owner-guarded restaurants rule)
// ---------------------------------------------------------------------------

export const saveServiceFlagsFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    input as {
      deliveryEnabled: boolean;
      collectionEnabled: boolean;
      deliveryMode: string;
      dineInEnabled: boolean;
      payAtTillEnabled: boolean;
      cashAtTillEnabled: boolean;
      groupOrderEnabled: boolean;
    },
  )
  .handler(async ({ data }): Promise<FnResult<SaveServiceFlagsDto>> => {
    try {
      const guard = await requireCapability("website");
      const deliveryMode = ["uber_direct", "restaurant_courier", "both"].includes(data.deliveryMode)
        ? data.deliveryMode
        : "";
      // delivery_mode is "" while delivery is off (schema select, non-required).
      const update = {
        delivery_enabled: data.deliveryEnabled === true,
        collection_enabled: data.collectionEnabled === true,
        delivery_mode: data.deliveryEnabled ? deliveryMode : "",
        dine_in_enabled: data.dineInEnabled === true,
        pay_at_till_enabled: data.payAtTillEnabled === true,
        cash_at_till_enabled: data.cashAtTillEnabled === true,
        group_order_enabled: data.groupOrderEnabled === true,
      };
      // Locked fields (status/slug/location/organisation/paystack/verification)
      // are structurally absent from this payload — the update rule rejects
      // them outright.
      await guard.userPb.collection(PB_COLLECTIONS.restaurants).update(guard.restaurantId, update);
      return fnOk({ saved: true });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

export const saveContactFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    input as { phone: string; contactEmail: string; websiteUrl: string; instagramUrl: string; facebookUrl: string },
  )
  .handler(async ({ data }): Promise<FnResult<{ saved: true }>> => {
    try {
      const guard = await requireCapability("website");
      const cleanUrl = (value: string): string => {
        const trimmed = value.trim().slice(0, 400);
        return trimmed && /^https?:\/\//i.test(trimmed) ? trimmed : trimmed;
      };
      await guard.userPb.collection(PB_COLLECTIONS.restaurants).update(guard.restaurantId, {
        phone: str(data as unknown as Record<string, unknown>, "phone").trim().slice(0, 50),
        contact_email: str(data as unknown as Record<string, unknown>, "contactEmail").trim().slice(0, 200),
        website_url: cleanUrl(str(data as unknown as Record<string, unknown>, "websiteUrl")),
        instagram_url: cleanUrl(str(data as unknown as Record<string, unknown>, "instagramUrl")),
        facebook_url: cleanUrl(str(data as unknown as Record<string, unknown>, "facebookUrl")),
      });
      return fnOk({ saved: true });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

// ---------------------------------------------------------------------------
// trading hours (iteration-4 Gap 4) — OPERATIONAL data, written live
// ---------------------------------------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Dashboard "today" strip (iteration 6): the special_hours override for ONE
 * date, read live from the special_hours collection. The date comes from the
 * caller (the dashboard uses the browser's local date) so the strip matches
 * what the owner sees on their wall calendar — special_hours rows have NO
 * client rules, so the read runs on the superuser client after the
 * membership guard. Verifies the saveHoursFn path writes these rows
 * correctly by reading the exact rows that path creates.
 */
export const todaySpecialHoursFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => input as { date?: string })
  .handler(async ({ data }): Promise<FnResult<TodaySpecialDto>> => {
    try {
      const guard = await requireMembership();
      const date = str(data as unknown as Record<string, unknown>, "date").trim();
      if (!DATE_RE.test(date)) {
        return fnError("invalid_input", { date: "The date must be YYYY-MM-DD." });
      }
      const row = await guard.suPb
        .collection(PB_COLLECTIONS.specialHours)
        .getFirstListItem(
          `restaurant = "${guard.restaurantId}" && date = "${date}"`,
          { requestKey: null },
        )
        .catch(() => null);
      if (!row) {
        return fnOk({ date, special: null });
      }
      const r = row as unknown as Record<string, unknown>;
      return fnOk({
        date,
        special: {
          date: String(r.date ?? date).slice(0, 10),
          status: str(r, "status") === "closed" ? "closed" : "open",
          ...(r.open_time ? { openTime: str(r, "open_time") } : {}),
          ...(r.close_time ? { closeTime: str(r, "close_time") } : {}),
          ...(r.note ? { note: str(r, "note") } : {}),
        },
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

/**
 * Saves the 7-day trading week (services/api saveOperatingHours upsert) and
 * the special-hours overrides. operating_hours / special_hours have NO
 * client rules, so the writes run on the superuser client strictly after the
 * membership check. The incoming list is authoritative (the editor sends the
 * whole week + whole special list each save).
 */
export const saveHoursFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    input as {
      days: Array<{ dayOfWeek: number; openTime: string; closeTime: string; isClosed: boolean }>;
      specialDays: Array<{ date: string; status: string; openTime?: string; closeTime?: string; note?: string }>;
    },
  )
  .handler(async ({ data }): Promise<FnResult<SaveHoursDto>> => {
    try {
      const guard = await requireCapability("website");

      // --- validate the week ---
      if (!Array.isArray(data.days)) {
        return fnError("invalid_input", { days: "The 7-day week is required." });
      }
      const seenDow = new Set<number>();
      const days = data.days.map((day, index) => {
        const dow = Number(day.dayOfWeek);
        if (!Number.isInteger(dow) || dow < 0 || dow > 6) {
          throw new GuardError("invalid_input", { [`days.${index}`]: "Day of week must be 0 (Sunday) to 6 (Saturday)." });
        }
        if (seenDow.has(dow)) {
          throw new GuardError("invalid_input", { [`days.${index}`]: "Each day of the week may appear once." });
        }
        seenDow.add(dow);
        if (!day.isClosed) {
          if (!isValidTime(String(day.openTime ?? "")) || !isValidTime(String(day.closeTime ?? ""))) {
            throw new GuardError("invalid_input", {
              [`days.${index}`]: "Open days need HH:MM open and close times.",
            });
          }
        }
        return {
          dayOfWeek: dow,
          openTime: String(day.openTime ?? "09:00"),
          closeTime: String(day.closeTime ?? "17:00"),
          isClosed: day.isClosed === true,
        };
      });

      // --- validate the special overrides ---
      if (!Array.isArray(data.specialDays)) {
        return fnError("invalid_input", { specialDays: "The special-hours list is required." });
      }
      const specials = data.specialDays.map((entry, index) => {
        const date = String(entry.date ?? "");
        if (!DATE_RE.test(date)) {
          throw new GuardError("invalid_input", { [`specialDays.${index}`]: "Special hours need a date (YYYY-MM-DD)." });
        }
        const status = entry.status === "closed" ? "closed" : "open";
        const openTime = entry.openTime ? String(entry.openTime) : undefined;
        const closeTime = entry.closeTime ? String(entry.closeTime) : undefined;
        if (status === "open" && openTime && !isValidTime(openTime)) {
          throw new GuardError("invalid_input", { [`specialDays.${index}`]: "Open time must be HH:MM." });
        }
        if (status === "open" && closeTime && !isValidTime(closeTime)) {
          throw new GuardError("invalid_input", { [`specialDays.${index}`]: "Close time must be HH:MM." });
        }
        return {
          date,
          status: status as "open" | "closed",
          ...(openTime ? { openTime } : {}),
          ...(closeTime ? { closeTime } : {}),
          ...(entry.note ? { note: String(entry.note).slice(0, 200) } : {}),
        };
      });

      // --- persist: 7-day week upsert via services/api ---
      await saveOperatingHours(guard.suPb, guard.restaurantId, days);

      // --- persist: special hours (dates are authoritative) ---
      const existing = await guard.suPb
        .collection(PB_COLLECTIONS.specialHours)
        .getFullList({ filter: `restaurant = "${guard.restaurantId}"`, requestKey: null });
      const incomingDates = new Set(specials.map((s) => s.date));
      for (const row of existing) {
        if (!incomingDates.has(String(row.date).slice(0, 10))) {
          await guard.suPb.collection(PB_COLLECTIONS.specialHours).delete(row.id);
        }
      }
      const existingByDate = new Map(existing.map((row) => [String(row.date).slice(0, 10), row]));
      for (const special of specials) {
        const payload = {
          restaurant: guard.restaurantId,
          date: special.date,
          status: special.status,
          ...(special.openTime ? { open_time: special.openTime } : {}),
          ...(special.closeTime ? { close_time: special.closeTime } : {}),
          ...(special.note ? { note: special.note } : {}),
        };
        const match = existingByDate.get(special.date);
        if (match) {
          await guard.suPb.collection(PB_COLLECTIONS.specialHours).update(match.id, payload);
        } else {
          await guard.suPb.collection(PB_COLLECTIONS.specialHours).create(payload);
        }
      }

      return fnOk({ saved: true, operatingDays: days.length, specialDays: specials.length });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

// ---------------------------------------------------------------------------
// publish + rollback
// ---------------------------------------------------------------------------

interface PublishPayload {
  layoutPreset: LayoutPreset;
  sectionOrder: ProfileSection[];
  brandTokens?: { primaryToken?: string; accentToken?: string; backgroundToken?: string };
  typographyPreset?: "classic" | "modern" | "warm";
  story?: string;
  aiDisclosure: boolean;
  // NO hours field — hours are operational data and never ride a publish
  // (iteration-4 Gap 4). Legacy clients that still send one are ignored.
  contact?: {
    phone: string;
    contactEmail: string;
    websiteUrl: string;
    instagramUrl: string;
    facebookUrl: string;
  };
}

interface ProfileSnapshot {
  layoutPreset: LayoutPreset;
  sectionOrder: ProfileSection[];
  brandTokens: Record<string, string>;
  typographyPreset: string;
  story: string;
  aiDisclosure: boolean;
  mediaIds: string[];
}

function coerceSnapshot(value: unknown): ProfileSnapshot | null {
  if (typeof value !== "object" || value === null) return null;
  const s = value as Record<string, unknown>;
  if (!Array.isArray(s.sectionOrder)) return null;
  // Legacy snapshots carry a `hours` block — ignored now; hours are read
  // from operating_hours, not from the version being rolled back.
  return {
    layoutPreset: str(s, "layoutPreset", "editorial") as LayoutPreset,
    sectionOrder: (s.sectionOrder as unknown[]).map(String) as ProfileSection[],
    brandTokens: (typeof s.brandTokens === "object" && s.brandTokens !== null
      ? (s.brandTokens as Record<string, string>)
      : {}) as Record<string, string>,
    typographyPreset: str(s, "typographyPreset", "classic"),
    story: str(s, "story"),
    aiDisclosure: s.aiDisclosure === true,
    mediaIds: Array.isArray(s.mediaIds) ? (s.mediaIds as unknown[]).map(String) : [],
  };
}

async function writeProfileAndSeo(
  guard: Awaited<ReturnType<typeof requireMembership>>,
  ctx: RestaurantPublishContext,
  snapshot: ProfileSnapshot,
  versionNumber: number,
): Promise<{ indexable: boolean; score: number }> {
  const r = ctx.restaurantRecord;
  const versionRow = await guard.suPb.collection(PB_COLLECTIONS.profileVersions).create({
    restaurant: guard.restaurantId,
    version: versionNumber,
    snapshot,
    published_at: new Date().toISOString(),
    published_by: guard.userId,
  });

  const profileData = {
    layout_preset: snapshot.layoutPreset,
    section_order: snapshot.sectionOrder,
    brand_tokens: snapshot.brandTokens,
    typography_preset: snapshot.typographyPreset,
    story: snapshot.story.slice(0, STORY_MAX_LENGTH),
    ai_disclosure: snapshot.aiDisclosure,
    published_version: versionRow.id,
    publish_status: "published",
  };
  const profileRows = await guard.suPb
    .collection(PB_COLLECTIONS.restaurantProfiles)
    .getList(1, 1, { filter: `restaurant = "${guard.restaurantId}"`, requestKey: null });
  if (profileRows.items[0]) {
    await guard.suPb
      .collection(PB_COLLECTIONS.restaurantProfiles)
      .update(profileRows.items[0].id, profileData);
  } else {
    await guard.suPb
      .collection(PB_COLLECTIONS.restaurantProfiles)
      .create({ restaurant: guard.restaurantId, ...profileData });
  }

  const completeness = guard.deps.api.computeCompleteness({
    status: str(r, "status"),
    name: str(r, "name"),
    hasLogo: Boolean(str(r, "logo")) || ctx.mediaRows.some((m) => str(m.record, "kind") === "logo"),
    hasDescription:
      Boolean(str(r, "description")) || snapshot.story.trim().length > 0,
    photoCount: ctx.mediaRows.filter(
      (m) =>
        str(m.record, "kind") === "gallery" &&
        (snapshot.mediaIds.length === 0 || snapshot.mediaIds.includes(m.id)),
    ).length,
    menuCategoriesWithPricedItems: ctx.menuCategoriesWithPricedItems,
    // Gap 4: the completeness gate is unchanged — its hasHours source is the
    // live operating_hours, not the snapshot.
    hasHours: hoursHasOpenDay(weeklyFromRows(ctx.operatingHours)),
    hasLocation: ctx.hasLocation,
  });

  const seoData = {
    slug: str(r, "slug"),
    canonical_url: `${guard.deps.api.getAppOrigin()}/r/${str(r, "slug")}`,
    meta_title: str(r, "name").slice(0, 60),
    meta_description: (str(r, "description") || snapshot.story || `${str(r, "name")} on NUMO`)
      .trim()
      .slice(0, 160),
    jsonld_enabled: true,
    indexable: completeness.indexable,
    completeness_score: completeness.score,
    sitemap_include: completeness.indexable,
  };
  const seoRows = await guard.suPb
    .collection(PB_COLLECTIONS.seoProfiles)
    .getList(1, 1, { filter: `restaurant = "${guard.restaurantId}"`, requestKey: null });
  if (seoRows.items[0]) {
    await guard.suPb.collection(PB_COLLECTIONS.seoProfiles).update(seoRows.items[0].id, seoData);
  } else {
    await guard.suPb
      .collection(PB_COLLECTIONS.seoProfiles)
      .create({ restaurant: guard.restaurantId, ...seoData });
  }

  return { indexable: completeness.indexable, score: completeness.score };
}

export const publishProfileFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as PublishPayload)
  .handler(async ({ data }): Promise<FnResult<PublishProfileResultDto>> => {
    try {
      const guard = await requireCapability("website");
      const ctx = await loadPublishContext(guard);
      const r = ctx.restaurantRecord;

      // Optional contact save rides with publish (owner-scoped fields only).
      if (data.contact) {
        await guard.userPb.collection(PB_COLLECTIONS.restaurants).update(guard.restaurantId, {
          phone: str(data.contact as unknown as Record<string, unknown>, "phone").trim().slice(0, 50),
          contact_email: str(data.contact as unknown as Record<string, unknown>, "contactEmail").trim().slice(0, 200),
          website_url: str(data.contact as unknown as Record<string, unknown>, "websiteUrl").trim().slice(0, 400),
          instagram_url: str(data.contact as unknown as Record<string, unknown>, "instagramUrl").trim().slice(0, 400),
          facebook_url: str(data.contact as unknown as Record<string, unknown>, "facebookUrl").trim().slice(0, 400),
        });
        // Refresh the context so validation sees the saved contact.
        ctx.restaurantRecord.phone = str(data.contact as unknown as Record<string, unknown>, "phone");
        ctx.restaurantRecord.contact_email = str(data.contact as unknown as Record<string, unknown>, "contactEmail");
        ctx.restaurantRecord.website_url = str(data.contact as unknown as Record<string, unknown>, "websiteUrl");
        ctx.restaurantRecord.instagram_url = str(data.contact as unknown as Record<string, unknown>, "instagramUrl");
        ctx.restaurantRecord.facebook_url = str(data.contact as unknown as Record<string, unknown>, "facebookUrl");
        ctx.hasContact =
          Boolean(ctx.restaurantRecord.phone) ||
          Boolean(ctx.restaurantRecord.contact_email) ||
          Boolean(ctx.restaurantRecord.website_url) ||
          Boolean(ctx.restaurantRecord.instagram_url) ||
          Boolean(ctx.restaurantRecord.facebook_url);
      }

      const input = {
        layoutPreset: data.layoutPreset,
        sectionOrder: data.sectionOrder,
        brandTokens: data.brandTokens ?? {},
        typographyPreset: data.typographyPreset,
        story: (data.story ?? "").slice(0, STORY_MAX_LENGTH),
        aiDisclosure: data.aiDisclosure === true,
        mediaAssets: ctx.mediaRows.map((m) => ({
          id: m.id,
          kind: str(m.record, "kind") as "gallery" | "menu_item" | "logo" | "cover" | "story",
          sizeBytes: num(m.record, "size_bytes"),
          altText: str(m.record, "alt_text"),
          rightsConfirmed: m.record.rights_confirmed === true,
          isAiGenerated: m.record.is_ai_generated === true,
        })),
      };
      const validation = guard.deps.api.validateProfile(input, {
        name: str(r, "name"),
        status: str(r, "status"),
        cuisinesCount: ctx.cuisinesCount,
        hasLocation: ctx.hasLocation,
        hasHours: hoursHasOpenDay(weeklyFromRows(ctx.operatingHours)),
        hasContact: ctx.hasContact,
        hasMenuWithPricedItems: ctx.hasMenuWithPricedItems,
        orderingEnabled: ctx.orderingEnabled,
      });
      if (!validation.ok) {
        const details: Record<string, string> = {};
        for (const issue of validation.errors) {
          details[issue.field] = issue.message;
        }
        return fnError("profile_validation_failed", details);
      }

      const versionRows = await guard.suPb
        .collection(PB_COLLECTIONS.profileVersions)
        .getFullList({ filter: `restaurant = "${guard.restaurantId}"`, requestKey: null });
      const versionNumber = guard.deps.api.nextVersionNumber(
        versionRows.map((row) => ({
          id: row.id,
          version: num(row as unknown as Record<string, unknown>, "version"),
          snapshot: parseJson((row as unknown as Record<string, unknown>).snapshot),
        })),
      );

      const snapshot: ProfileSnapshot = {
        layoutPreset: data.layoutPreset,
        sectionOrder: data.sectionOrder,
        brandTokens: (data.brandTokens ?? {}) as Record<string, string>,
        typographyPreset: data.typographyPreset ?? "classic",
        story: (data.story ?? "").slice(0, STORY_MAX_LENGTH),
        aiDisclosure: data.aiDisclosure === true,
        // NO hours in the snapshot (iteration-4 Gap 4) — the version bump
        // still happens; hours stay in operating_hours / special_hours.
        mediaIds: ctx.mediaRows.map((m) => m.id),
      };
      const seo = await writeProfileAndSeo(guard, ctx, snapshot, versionNumber);

      return fnOk({
        version: versionNumber,
        publishStatus: "published",
        indexable: seo.indexable,
        completenessScore: seo.score,
        warnings: validation.warnings.map((w) => w.message),
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

export const rollbackProfileFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { version: number })
  .handler(async ({ data }): Promise<FnResult<RollbackResultDto>> => {
    try {
      const guard = await requireCapability("website");
      const ctx = await loadPublishContext(guard);

      const versionRows = await guard.suPb
        .collection(PB_COLLECTIONS.profileVersions)
        .getFullList({
          filter: `restaurant = "${guard.restaurantId}"`,
          sort: "-version",
          requestKey: null,
        });
      const rows = versionRows.map((row) => ({
        id: row.id,
        version: num(row as unknown as Record<string, unknown>, "version"),
        snapshot: parseJson((row as unknown as Record<string, unknown>).snapshot),
      }));
      const target = guard.deps.api.selectRollbackVersion(rows, data.version);
      const snapshot = coerceSnapshot(target.snapshot);
      if (!snapshot) {
        return fnError("invalid_input", { version: "That version has no readable snapshot." });
      }

      // Validation runs against the media set captured in the snapshot
      // (assets deleted since then are simply absent).
      const mediaFilter = new Set(snapshot.mediaIds);
      const validation = guard.deps.api.validateProfile(
        {
          layoutPreset: snapshot.layoutPreset,
          sectionOrder: snapshot.sectionOrder,
          brandTokens: snapshot.brandTokens,
          typographyPreset: snapshot.typographyPreset as "classic" | "modern" | "warm",
          story: snapshot.story,
          aiDisclosure: snapshot.aiDisclosure,
          mediaAssets: ctx.mediaRows
            .filter((m) => mediaFilter.size === 0 || mediaFilter.has(m.id))
            .map((m) => ({
              id: m.id,
              kind: str(m.record, "kind") as "gallery" | "menu_item" | "logo" | "cover" | "story",
              sizeBytes: num(m.record, "size_bytes"),
              altText: str(m.record, "alt_text"),
              rightsConfirmed: m.record.rights_confirmed === true,
              isAiGenerated: m.record.is_ai_generated === true,
            })),
        },
        {
          name: str(ctx.restaurantRecord, "name"),
          status: str(ctx.restaurantRecord, "status"),
          cuisinesCount: ctx.cuisinesCount,
          hasLocation: ctx.hasLocation,
          hasHours: hoursHasOpenDay(weeklyFromRows(ctx.operatingHours)),
          hasContact: ctx.hasContact,
          hasMenuWithPricedItems: ctx.hasMenuWithPricedItems,
          orderingEnabled: ctx.orderingEnabled,
        },
      );
      if (!validation.ok) {
        const details: Record<string, string> = {};
        for (const issue of validation.errors) {
          details[issue.field] = issue.message;
        }
        return fnError("profile_validation_failed", details);
      }

      const newVersion = guard.deps.api.nextVersionNumber(rows);
      const seo = await writeProfileAndSeo(guard, ctx, snapshot, newVersion);

      return fnOk({
        rolledBackTo: data.version,
        newVersion,
        indexable: seo.indexable,
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });
