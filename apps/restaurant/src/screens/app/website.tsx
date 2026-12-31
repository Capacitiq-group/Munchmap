/**
 * Website & mini-website editor (iteration 3 + iteration-4 Gap 4).
 *
 * - 4 layout presets with mini previews;
 * - bounded section reorder (up/down; the preset's section set is preserved —
 *   removal is impossible by construction);
 * - section content editors: story, trading hours (OPERATIONAL data — a
 *   7-day editor + special-hours overrides saved LIVE through saveHoursFn,
 *   publish never embeds hours), contact + socials, service toggles;
 * - gallery (max 20 × 10MB) + logo/cover uploads with REQUIRED rights
 *   confirmation, REQUIRED alt text and per-image AI-generated toggle —
 *   client pre-checks here, server limits enforced in the upload function;
 *   moderation status ("Hidden by admin") is shown read-only on each asset;
 * - AI disclosure master toggle (restaurant_profiles.ai_disclosure → public
 *   AI badge);
 * - theme tokens (approved brand tokens + typography presets);
 * - desktop/mobile preview from the bounded section renderer;
 * - PUBLISH: client pre-check → publishProfileFn (validateProfile server-side
 *   → restaurant_profiles + profile_versions + seo_profiles, no hours in the
 *   snapshot);
 * - version history with rollback (republish as a new version);
 * - read-only content-report status banner.
 */

import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { LAYOUT_PRESETS, SECTION_ORDER_BY_PRESET, type LayoutPreset, type ProfileSection } from "@munchmap/types";
import { Button, Card, StatusBadge } from "@munchmap/ui";
import {
  deleteMediaAssetFn,
  publishProfileFn,
  rollbackProfileFn,
  saveContactFn,
  saveHoursFn,
  saveServiceFlagsFn,
  updateMediaAssetFn,
  uploadMediaAssetFn,
  websiteDataFn,
} from "../../server/website.js";
function describeError(error: { code: string; details?: Record<string, string>; message?: string }): string {
  if (error.message) return error.message;
  if (error.details) return Object.values(error.details).join(" ");
  return `Something went wrong (${error.code}).`;
}
import { WebsitePreview, type SectionRendererData } from "./website-sections.js";
import {
  buildPublishPayload,
  DAY_KEYS,
  DAY_LABELS,
  defaultWeeklyHours,
  GALLERY_MAX_IMAGES,
  isValidTime,
  moveSectionDown,
  moveSectionUp,
  weeklyFromRows,
  weeklyToRows,
  type PublishPrecheckErrors,
} from "../../lib/website-logic.js";
import type {
  BrandTokenOptionDto,
  MediaAssetDto,
  ProfileVersionDto,
  SpecialHoursRowDto,
  WebsiteDataDto,
  WeeklyHours,
} from "../../lib/api-types.js";

const PRESET_META: Record<LayoutPreset, { title: string; blurb: string; blocks: string[] }> = {
  editorial: {
    title: "Editorial",
    blurb: "Magazine feel — story leads.",
    blocks: ["hero", "story", "menu", "gallery"],
  },
  menu_first: {
    title: "Menu-first",
    blurb: "Dishes up top for regulars.",
    blocks: ["menu", "featured", "hero", "gallery"],
  },
  gallery: {
    title: "Gallery",
    blurb: "Photos front and centre.",
    blocks: ["gallery", "hero", "menu", "story"],
  },
  contemporary: {
    title: "Contemporary",
    blurb: "Balanced, image-led layout.",
    blocks: ["hero", "gallery", "menu", "story"],
  },
};

interface EditorDraft {
  layoutPreset: LayoutPreset;
  sectionOrder: ProfileSection[];
  brandTokens: { primaryToken?: string; accentToken?: string; backgroundToken?: string };
  typographyPreset: string;
  story: string;
  aiDisclosure: boolean;
  /** Editor draft of the 7-day week — saved LIVE, never published. */
  hours: WeeklyHours;
  contact: { phone: string; contactEmail: string; websiteUrl: string; instagramUrl: string; facebookUrl: string };
  flags: {
    deliveryEnabled: boolean;
    collectionEnabled: boolean;
    deliveryMode: string;
    dineInEnabled: boolean;
    payAtTillEnabled: boolean;
    cashAtTillEnabled: boolean;
    groupOrderEnabled: boolean;
  };
}

function initDraft(data: WebsiteDataDto): EditorDraft {
  const preset = (LAYOUT_PRESETS as readonly string[]).includes(data.profile?.layoutPreset ?? "")
    ? (data.profile!.layoutPreset as LayoutPreset)
    : "editorial";
  const presetOrder = SECTION_ORDER_BY_PRESET[preset] ?? [];
  const profileOrder = (data.profile?.sectionOrder ?? []).filter((section) =>
    (presetOrder as string[]).includes(section),
  );
  const sectionOrder: ProfileSection[] =
    profileOrder.length === presetOrder.length ? (profileOrder as ProfileSection[]) : [...presetOrder];
  // Gap 4: seed the editor from the live operating_hours rows (empty rows
  // → closed defaults the owner can flip on).
  const hours = data.operatingHours.length > 0 ? weeklyFromRows(data.operatingHours) : defaultWeeklyHours();
  return {
    layoutPreset: preset,
    sectionOrder,
    brandTokens: data.profile?.brandTokens ?? { primaryToken: "munch-green", accentToken: "munch-sun", backgroundToken: "munch-cream" },
    typographyPreset: data.profile?.typographyPreset ?? "classic",
    story: data.profile?.story ?? "",
    aiDisclosure: data.profile?.aiDisclosure ?? false,
    hours,
    contact: { ...data.restaurant.contact },
    flags: { ...data.restaurant.flags },
  };
}

async function fileToBase64(file: File): Promise<{ base64: string; sizeBytes: number }> {
  const buffer = await file.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return { base64: btoa(binary), sizeBytes: file.size };
}

function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-center gap-2 text-sm ${disabled ? "opacity-60" : ""}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="text-stone-700 dark:text-stone-200">{label}</span>
    </label>
  );
}

export function WebsiteScreen({ data }: { data: WebsiteDataDto | null }) {
  const router = useRouter();

  const [draft, setDraft] = useState<EditorDraft | null>(() => (data ? initDraft(data) : null));
  const [specialHours, setSpecialHours] = useState<SpecialHoursRowDto[]>(data?.specialHours ?? []);
  const [media, setMedia] = useState<MediaAssetDto[]>(data?.media ?? []);
  const [versions, setVersions] = useState<ProfileVersionDto[]>(data?.versions ?? []);
  const [publishStatus, setPublishStatus] = useState<string>(data?.profile?.publishStatus ?? "draft");
  const [completeness, setCompleteness] = useState(data?.completeness ?? null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [publishErrors, setPublishErrors] = useState<PublishPrecheckErrors | null>(null);
  const [publishWarnings, setPublishWarnings] = useState<string[]>([]);

  const [uploadKind, setUploadKind] = useState<"gallery" | "logo" | "cover">("gallery");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadAlt, setUploadAlt] = useState("");
  const [uploadRights, setUploadRights] = useState(false);
  const [uploadAi, setUploadAi] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");

  if (!data || !draft) {
    return (
      <section>
        <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Website</h1>
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          The website editor could not be loaded — refresh the page.
        </p>
      </section>
    );
  }

  const gallery = media.filter((asset) => asset.kind === "gallery");
  const ctx = {
    name: data.restaurant.name,
    cuisinesCount: data.restaurant.cuisinesCount,
    hasLocation: data.restaurant.hasLocation,
    hasContact: draft.contact.phone.trim() !== "" || draft.contact.contactEmail.trim() !== "" || draft.contact.websiteUrl.trim() !== "" || draft.contact.instagramUrl.trim() !== "" || draft.contact.facebookUrl.trim() !== "",
    hasMenuWithPricedItems: data.restaurant.hasMenuWithPricedItems,
    orderingEnabled:
      draft.flags.deliveryEnabled || draft.flags.collectionEnabled || draft.flags.dineInEnabled || draft.flags.groupOrderEnabled,
    // Gap 4: hours completeness reads the SAVED operating hours (the loader
    // rows), not the editor draft — hours are live data, not publish data.
    hasOpenHours: data.operatingHours.some((row) => !row.isClosed && isValidTime(row.openTime) && isValidTime(row.closeTime)),
  };

  function patchDraft(patch: Partial<EditorDraft>) {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  function switchPreset(preset: LayoutPreset) {
    setDraft((current) =>
      current
        ? {
            ...current,
            layoutPreset: preset,
            sectionOrder: [...(SECTION_ORDER_BY_PRESET[preset] ?? [])],
          }
        : current,
    );
  }

  async function reload() {
    const result = await websiteDataFn();
    if (!result.ok) return;
    setVersions(result.data.versions);
    setMedia(result.data.media);
    setSpecialHours(result.data.specialHours);
    setPublishStatus(result.data.profile?.publishStatus ?? "draft");
    setCompleteness(result.data.completeness);
    void router.invalidate();
  }

  // Arrow consts (not hoisted) so the `draft` narrowing from the early
  // return above is preserved inside the closures.
  const saveFlags = async (): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const result = await saveServiceFlagsFn({ data: draft.flags });
    setBusy(false);
    if (!result.ok) {
      setError(describeError(result.error));
      return false;
    }
    return true;
  };

  const saveContact = async (): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const result = await saveContactFn({ data: draft.contact });
    setBusy(false);
    if (!result.ok) {
      setError(describeError(result.error));
      return false;
    }
    return true;
  };

  // Gap 4: hours save LIVE to operating_hours + special_hours — publishing
  // is never required (and never involved) for a hours change.
  const saveHours = async (): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const result = await saveHoursFn({
      data: { days: weeklyToRows(draft.hours), specialDays: specialHours },
    });
    setBusy(false);
    if (!result.ok) {
      setError(describeError(result.error));
      return false;
    }
    setNotice("Trading hours saved — they are live immediately (no publish needed).");
    return true;
  };

  function addSpecialDay() {
    setSpecialHours((current) => [
      ...current,
      { date: new Date().toISOString().slice(0, 10), status: "closed" },
    ]);
  }

  function patchSpecialDay(index: number, patch: Partial<SpecialHoursRowDto>) {
    setSpecialHours((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function removeSpecialDay(index: number) {
    setSpecialHours((current) => current.filter((_, i) => i !== index));
  }

  async function handlePublish() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setPublishWarnings([]);

    // 1. client pre-check (mandatory fields + bounded section set; hours are
    //    NOT part of the payload — they are saved live and checked from the
    //    loaded operating_hours).
    const precheck = buildPublishPayload(
      {
        layoutPreset: draft.layoutPreset,
        sectionOrder: draft.sectionOrder,
        brandTokens: draft.brandTokens,
        typographyPreset: draft.typographyPreset,
        story: draft.story,
        aiDisclosure: draft.aiDisclosure,
      },
      ctx,
    );
    if (Object.keys(precheck.errors).length > 0) {
      setPublishErrors(precheck.errors);
      setBusy(false);
      return;
    }

    // 2. persist contact + service toggles first (publish validates against
    //    the saved state), 3. then publish.
    const contactSaved = await saveContactFn({ data: draft.contact });
    if (!contactSaved.ok) {
      setError(describeError(contactSaved.error));
      setBusy(false);
      return;
    }
    const flagsSaved = await saveServiceFlagsFn({ data: draft.flags });
    if (!flagsSaved.ok) {
      setError(describeError(flagsSaved.error));
      setBusy(false);
      return;
    }

    const result = await publishProfileFn({
      data: {
        ...precheck.payload,
        contact: draft.contact,
      },
    });
    setBusy(false);
    if (!result.ok) {
      const fieldErrors = result.error.details ?? {};
      if (Object.keys(fieldErrors).length > 0) {
        setPublishErrors(fieldErrors);
        setError(result.error.message ?? "The server rejected this publish — fix the fields below.");
      } else {
        setError(describeError(result.error));
      }
      return;
    }
    setPublishErrors(null);
    setPublishWarnings(result.data.warnings);
    setNotice(`Published as version ${result.data.version} — ${result.data.indexable ? "indexable" : "not yet indexable (see completeness below)"}.`);
    await reload();
  }

  async function handleRollback(version: number) {
    if (!window.confirm(`Restore version ${version} as a new published version?`)) return;
    setBusy(true);
    setError(null);
    const result = await rollbackProfileFn({ data: { version } });
    setBusy(false);
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    setNotice(`Rolled back to version ${result.data.rolledBackTo} — republished as version ${result.data.newVersion}.`);
    await reload();
  }

  async function handleUpload() {
    if (!uploadFile) {
      setUploadError("Choose an image file.");
      return;
    }
    if (!uploadRights) {
      setUploadError("Confirm you have the rights to use this image.");
      return;
    }
    if (!uploadAlt.trim()) {
      setUploadError("Alt text is required.");
      return;
    }
    if (uploadFile.size > 10 * 1024 * 1024) {
      setUploadError("Images are limited to 10MB each.");
      return;
    }
    if (uploadKind === "gallery" && gallery.length >= GALLERY_MAX_IMAGES) {
      setUploadError(`The gallery is limited to ${GALLERY_MAX_IMAGES} images.`);
      return;
    }
    setBusy(true);
    setUploadError(null);
    const payload = await fileToBase64(uploadFile);
    const result = await uploadMediaAssetFn({
      data: {
        kind: uploadKind,
        fileName: uploadFile.name,
        mimeType: uploadFile.type || "image/jpeg",
        base64: payload.base64,
        sizeBytes: payload.sizeBytes,
        altText: uploadAlt.trim(),
        rightsConfirmed: uploadRights,
        isAiGenerated: uploadAi,
      },
    });
    setBusy(false);
    if (!result.ok) {
      setUploadError(describeError(result.error));
      return;
    }
    setMedia((current) => [result.data, ...current]);
    setUploadFile(null);
    setUploadAlt("");
    setUploadRights(false);
    setUploadAi(false);
    setNotice("Image uploaded.");
  }

  async function handleDeleteAsset(asset: MediaAssetDto) {
    if (!window.confirm("Remove this image?")) return;
    setBusy(true);
    const result = await deleteMediaAssetFn({ data: { id: asset.id } });
    setBusy(false);
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    setMedia((current) => current.filter((entry) => entry.id !== asset.id));
  }

  async function toggleAssetAi(asset: MediaAssetDto) {
    setBusy(true);
    const result = await updateMediaAssetFn({ data: { id: asset.id, isAiGenerated: !asset.isAiGenerated } });
    setBusy(false);
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    setMedia((current) =>
      current.map((entry) => (entry.id === asset.id ? { ...entry, isAiGenerated: !asset.isAiGenerated } : entry)),
    );
  }

  const previewData: SectionRendererData = {
    name: data.restaurant.name,
    slug: data.restaurant.slug,
    description: data.restaurant.description,
    story: draft.story,
    cuisinesCount: data.restaurant.cuisinesCount,
    hasMenuWithPricedItems: data.restaurant.hasMenuWithPricedItems,
    galleryCount: gallery.length,
    logoUrl: data.restaurant.logoUrl,
    hours: draft.hours,
    contact: draft.contact,
    aiDisclosure: draft.aiDisclosure,
    brandTokens: draft.brandTokens,
  };
  const brandTokenOptions = data.brandTokenOptions;

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Website</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Your mini-website — one bounded page per location, published immediately after validation.
      </p>

      {/* content reports banner */}
      {data.contentReports.length > 0 ? (
        <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-200">
          <p className="font-medium">Content reports on this listing ({data.contentReports.length})</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {data.contentReports.map((report) => (
              <li key={report.id}>
                {report.reason.replace(/_/g, " ")} — <StatusBadge status={report.status} />
                {report.note ? <span className="text-xs"> · “{report.note}”</span> : null}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs">Reports are handled by MunchMap admins; shown here for information only.</p>
        </div>
      ) : null}

      {error ? (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">
          {notice}
        </p>
      ) : null}

      {/* layout presets */}
      <Card className="mt-6 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Layout preset</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {LAYOUT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => switchPreset(preset)}
              className={
                "rounded-xl border-2 p-3 text-left transition " +
                (draft.layoutPreset === preset
                  ? "border-brand bg-emerald-50 dark:bg-stone-800"
                  : "border-stone-200 hover:border-stone-400 dark:border-stone-700")
              }
            >
              <div className="flex flex-col gap-1" aria-hidden>
                {PRESET_META[preset].blocks.map((block, index) => (
                  <div
                    key={block}
                    className={"rounded bg-stone-200 dark:bg-stone-700 " + (index === 0 ? "h-6" : "h-3")}
                  />
                ))}
              </div>
              <p className="mt-2 text-sm font-semibold text-stone-900 dark:text-stone-100">{PRESET_META[preset].title}</p>
              <p className="text-xs text-stone-500 dark:text-stone-400">{PRESET_META[preset].blurb}</p>
            </button>
          ))}
        </div>
      </Card>

      {/* section order */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Sections</h2>
        <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
          Reorder with the arrows — sections can be moved but never removed.
        </p>
        <ol className="mt-3 flex flex-col gap-1">
          {draft.sectionOrder.map((section, index) => (
            <li key={section} className="flex items-center justify-between rounded-lg bg-stone-50 px-3 py-1.5 dark:bg-stone-800">
              <span className="text-sm text-stone-700 dark:text-stone-200">
                {index + 1}. {section.replace(/_/g, " ")}
              </span>
              <span className="flex gap-1">
                <button
                  type="button"
                  aria-label={`Move ${section} up`}
                  disabled={index === 0 || busy}
                  className="rounded px-2 py-0.5 text-xs text-stone-400 hover:text-stone-700 disabled:opacity-30 dark:hover:text-stone-200"
                  onClick={() => patchDraft({ sectionOrder: moveSectionUp(draft.layoutPreset, draft.sectionOrder, index) })}
                >
                  ▲
                </button>
                <button
                  type="button"
                  aria-label={`Move ${section} down`}
                  disabled={index === draft.sectionOrder.length - 1 || busy}
                  className="rounded px-2 py-0.5 text-xs text-stone-400 hover:text-stone-700 disabled:opacity-30 dark:hover:text-stone-200"
                  onClick={() => patchDraft({ sectionOrder: moveSectionDown(draft.layoutPreset, draft.sectionOrder, index) })}
                >
                  ▼
                </button>
              </span>
            </li>
          ))}
        </ol>
      </Card>

      {/* story */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Story</h2>
        <textarea
          value={draft.story}
          onChange={(event) => patchDraft({ story: event.target.value })}
          rows={4}
          placeholder="Tell diners what makes this kitchen special…"
          className="mt-2 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
        />
      </Card>

      {/* hours — OPERATIONAL data (iteration-4 Gap 4): saved live to
          operating_hours + special_hours, never part of a publish. */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Trading hours</h2>
        <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
          Saved live to your listing (customers see changes immediately — publishing is not involved).
        </p>
        <div className="mt-3 flex flex-col gap-2">
          {DAY_KEYS.map((day) => {
            const entry = draft.hours[day];
            return (
              <div key={day} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="w-24 text-stone-700 dark:text-stone-200">{DAY_LABELS[day]}</span>
                <Toggle
                  checked={!entry.closed}
                  label="Open"
                  onChange={(open) =>
                    patchDraft({
                      hours: { ...draft.hours, [day]: { ...entry, closed: !open } },
                    })
                  }
                />
                {entry.closed ? null : (
                  <>
                    <input
                      type="time"
                      value={entry.open}
                      aria-label={`${DAY_LABELS[day]} opening time`}
                      onChange={(event) =>
                        patchDraft({ hours: { ...draft.hours, [day]: { ...entry, open: event.target.value } } })
                      }
                      className="rounded-lg border border-stone-300 px-2 py-1 dark:border-stone-600 dark:bg-stone-800"
                    />
                    <span className="text-stone-400">→</span>
                    <input
                      type="time"
                      value={entry.close}
                      aria-label={`${DAY_LABELS[day]} closing time`}
                      onChange={(event) =>
                        patchDraft({ hours: { ...draft.hours, [day]: { ...entry, close: event.target.value } } })
                      }
                      className="rounded-lg border border-stone-300 px-2 py-1 dark:border-stone-600 dark:bg-stone-800"
                    />
                    {entry.open && !isValidTime(entry.open) ? (
                      <span className="text-xs text-red-600">Invalid time</span>
                    ) : null}
                  </>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-4 border-t border-stone-100 pt-3 dark:border-stone-800">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-stone-800 dark:text-stone-100">Special hours</h3>
            <Button variant="secondary" onClick={() => addSpecialDay()} disabled={busy}>
              Add date
            </Button>
          </div>
          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            One-off overrides for public holidays and occasions — they beat the regular week on their date.
          </p>
          {specialHours.length === 0 ? (
            <p className="mt-2 text-xs text-stone-400">No special dates.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {specialHours.map((row, index) => (
                <li key={`${row.date}-${index}`} className="flex flex-wrap items-center gap-2 text-sm">
                  <input
                    type="date"
                    value={row.date}
                    aria-label="Special date"
                    onChange={(event) => patchSpecialDay(index, { date: event.target.value })}
                    className="rounded-lg border border-stone-300 px-2 py-1 dark:border-stone-600 dark:bg-stone-800"
                  />
                  <select
                    value={row.status}
                    aria-label="Special status"
                    onChange={(event) =>
                      patchSpecialDay(index, { status: event.target.value === "closed" ? "closed" : "open" })
                    }
                    className="rounded-lg border border-stone-300 px-2 py-1 dark:border-stone-600 dark:bg-stone-800"
                  >
                    <option value="open">Open</option>
                    <option value="closed">Closed</option>
                  </select>
                  {row.status === "open" ? (
                    <>
                      <input
                        type="time"
                        value={row.openTime ?? ""}
                        aria-label="Special opening time"
                        onChange={(event) => patchSpecialDay(index, { openTime: event.target.value })}
                        className="rounded-lg border border-stone-300 px-2 py-1 dark:border-stone-600 dark:bg-stone-800"
                      />
                      <span className="text-stone-400">→</span>
                      <input
                        type="time"
                        value={row.closeTime ?? ""}
                        aria-label="Special closing time"
                        onChange={(event) => patchSpecialDay(index, { closeTime: event.target.value })}
                        className="rounded-lg border border-stone-300 px-2 py-1 dark:border-stone-600 dark:bg-stone-800"
                      />
                    </>
                  ) : null}
                  <input
                    value={row.note ?? ""}
                    placeholder="Note (optional)"
                    aria-label="Special note"
                    maxLength={200}
                    onChange={(event) => patchSpecialDay(index, { note: event.target.value })}
                    className="min-w-40 flex-1 rounded-lg border border-stone-300 px-2 py-1 dark:border-stone-600 dark:bg-stone-800"
                  />
                  <button
                    type="button"
                    aria-label={`Remove special hours for ${row.date}`}
                    disabled={busy}
                    className="rounded-lg border border-red-300 px-2 py-1 text-xs text-red-700 disabled:opacity-50 dark:border-red-800 dark:text-red-300"
                    onClick={() => removeSpecialDay(index)}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Button variant="secondary" className="mt-3" onClick={() => void saveHours()} disabled={busy}>
          Save hours
        </Button>
        {/* Pre-start #4 (iteration 5): the pilot default treats a restaurant
            with NO hours configured as always open — visible warning so it is
            a conscious choice, never an accident. */}
        {!(data.operatingHours.length > 0) && (
          <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
            <strong>Warning:</strong> no trading hours configured. Until hours are set, MunchMap treats this
            restaurant as always open. Set your weekly hours above and save.
          </div>
        )}
      </Card>

      {/* contact + socials */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Contact & socials</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {(
            [
              ["phone", "Phone"],
              ["contactEmail", "Contact email"],
              ["websiteUrl", "Website URL"],
              ["instagramUrl", "Instagram URL"],
              ["facebookUrl", "Facebook URL"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="text-sm">
              <span className="text-stone-600 dark:text-stone-300">{label}</span>
              <input
                value={draft.contact[key]}
                onChange={(event) => patchDraft({ contact: { ...draft.contact, [key]: event.target.value } })}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 dark:border-stone-600 dark:bg-stone-800"
              />
            </label>
          ))}
        </div>
        <Button variant="secondary" className="mt-3" onClick={() => void saveContact()} disabled={busy}>
          Save contact
        </Button>
      </Card>

      {/* service toggles */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Service toggles</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <Toggle
            checked={draft.flags.deliveryEnabled}
            label="Delivery"
            onChange={(next) => patchDraft({ flags: { ...draft.flags, deliveryEnabled: next } })}
          />
          <Toggle
            checked={draft.flags.collectionEnabled}
            label="Collection"
            onChange={(next) => patchDraft({ flags: { ...draft.flags, collectionEnabled: next } })}
          />
          <Toggle
            checked={draft.flags.dineInEnabled}
            label="Dine-in"
            onChange={(next) => patchDraft({ flags: { ...draft.flags, dineInEnabled: next } })}
          />
          <Toggle
            checked={draft.flags.payAtTillEnabled}
            label="Pay at till (counter / waiter)"
            onChange={(next) => patchDraft({ flags: { ...draft.flags, payAtTillEnabled: next } })}
          />
          <Toggle
            checked={draft.flags.cashAtTillEnabled}
            label="Cash at till"
            disabled={!draft.flags.payAtTillEnabled}
            onChange={(next) => patchDraft({ flags: { ...draft.flags, cashAtTillEnabled: next } })}
          />
          <Toggle
            checked={draft.flags.groupOrderEnabled}
            label="Group orders"
            onChange={(next) => patchDraft({ flags: { ...draft.flags, groupOrderEnabled: next } })}
          />
          {draft.flags.deliveryEnabled ? (
            <label className="text-sm sm:col-span-2">
              <span className="text-stone-600 dark:text-stone-300">Delivery route</span>
              <select
                value={draft.flags.deliveryMode || "uber_direct"}
                onChange={(event) => patchDraft({ flags: { ...draft.flags, deliveryMode: event.target.value } })}
                className="mt-1 w-full max-w-xs rounded-lg border border-stone-300 px-3 py-2 dark:border-stone-600 dark:bg-stone-800"
              >
                <option value="uber_direct">Uber Direct</option>
                <option value="restaurant_courier">Restaurant courier</option>
                <option value="both">Both</option>
              </select>
            </label>
          ) : null}
        </div>
        <Button variant="secondary" className="mt-3" onClick={() => void saveFlags()} disabled={busy}>
          Save toggles
        </Button>
        <p className="mt-1 text-xs text-stone-400">
          Restaurant status, slug and location are locked and not editable here.
        </p>
      </Card>

      {/* images */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Images</h2>
        <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
          Gallery {gallery.length}/{GALLERY_MAX_IMAGES} · every upload needs rights confirmation + alt text
          (10MB max).
        </p>

        <div className="mt-3 grid gap-2 sm:grid-cols-4">
          <label className="text-sm">
            <span className="text-stone-600 dark:text-stone-300">Kind</span>
            <select
              value={uploadKind}
              onChange={(event) => setUploadKind(event.target.value as "gallery" | "logo" | "cover")}
              className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-2 dark:border-stone-600 dark:bg-stone-800"
            >
              <option value="gallery">Gallery</option>
              <option value="logo">Logo</option>
              <option value="cover">Cover</option>
            </select>
          </label>
          <label className="text-sm sm:col-span-2">
            <span className="text-stone-600 dark:text-stone-300">File</span>
            <input
              type="file"
              accept="image/*"
              onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
              className="mt-1 w-full text-sm"
            />
          </label>
          <label className="text-sm">
            <span className="text-stone-600 dark:text-stone-300">Alt text (required)</span>
            <input
              value={uploadAlt}
              onChange={(event) => setUploadAlt(event.target.value)}
              className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-2 dark:border-stone-600 dark:bg-stone-800"
            />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-4">
          <Toggle checked={uploadRights} label="I have the rights to use this image" onChange={setUploadRights} />
          <Toggle checked={uploadAi} label="AI-generated" onChange={setUploadAi} />
          <Button variant="primary" onClick={() => void handleUpload()} disabled={busy}>
            Upload
          </Button>
        </div>
        {uploadError ? <p className="mt-2 text-sm text-red-600">{uploadError}</p> : null}

        {media.length > 0 ? (
          <ul className="mt-4 grid gap-3 sm:grid-cols-3">
            {media.map((asset) => (
              <li key={asset.id} className="rounded-lg border border-stone-200 p-2 dark:border-stone-700">
                <span className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-stone-400">
                  {asset.kind}
                  {asset.isAiGenerated ? <span className="text-[10px] text-indigo-500">AI</span> : null}
                </span>
                <p className="mt-1 truncate text-sm text-stone-800 dark:text-stone-100">{asset.altText || "(no alt text)"}</p>
                <p className="text-xs text-stone-400">{Math.round(asset.sizeBytes / 1024)} KB</p>
                {/* Gap 5: moderation status is read-only for the owner —
                    hidden/removed assets stay visible here but are excluded
                    from every public surface. */}
                {asset.moderationStatus === "hidden" || asset.moderationStatus === "removed" ? (
                  <p className="mt-1 rounded bg-stone-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-600 dark:bg-stone-700 dark:text-stone-300">
                    Hidden by admin
                  </p>
                ) : asset.moderationStatus === "reported" ? (
                  <p className="mt-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                    Reported — under review
                  </p>
                ) : null}
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded-lg border border-stone-300 px-2 py-1 text-xs text-stone-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300"
                    onClick={() => void toggleAssetAi(asset)}
                  >
                    {asset.isAiGenerated ? "Mark human-made" : "Mark AI-generated"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded-lg border border-red-300 px-2 py-1 text-xs text-red-700 disabled:opacity-50 dark:border-red-800 dark:text-red-300"
                    onClick={() => void handleDeleteAsset(asset)}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      {/* AI disclosure */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <Toggle
          checked={draft.aiDisclosure}
          label="AI disclosure — show the public AI badge when AI imagery is used"
          onChange={(next) => patchDraft({ aiDisclosure: next })}
        />
      </Card>

      {/* theme tokens */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Theme</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {(
            [
              ["primaryToken", "Primary colour"],
              ["accentToken", "Accent colour"],
              ["backgroundToken", "Background colour"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="text-sm">
              <span className="text-stone-600 dark:text-stone-300">{label}</span>
              <select
                value={draft.brandTokens[key] ?? ""}
                onChange={(event) =>
                  patchDraft({ brandTokens: { ...draft.brandTokens, [key]: event.target.value || undefined } })
                }
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 dark:border-stone-600 dark:bg-stone-800"
              >
                <option value="">Default</option>
                {brandTokenOptions.map((token) => (
                  <option key={token.token} value={token.token}>
                    {token.token} ({token.hex})
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label className="text-sm">
            <span className="text-stone-600 dark:text-stone-300">Typography</span>
            <select
              value={draft.typographyPreset}
              onChange={(event) => patchDraft({ typographyPreset: event.target.value })}
              className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 dark:border-stone-600 dark:bg-stone-800"
            >
              {data.typographyPresets.map((preset) => (
                <option key={preset} value={preset}>
                  {preset}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Card>

      {/* publish */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Publish</h2>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Publish status: {publishStatus} · completeness {completeness ? `${completeness.score}/100` : "—"} ·{" "}
              {completeness?.indexable ? "indexable" : `noindex${completeness && completeness.missing.length ? ` (missing: ${completeness.missing.join(", ")})` : ""}`}
            </p>
            <p className="mt-1 text-xs text-stone-400">
              Publishing covers the page content only — trading hours are saved live from the hours card above.
            </p>
          </div>
          <Button variant="primary" onClick={() => void handlePublish()} disabled={busy}>
            {busy ? "Publishing…" : "Publish now"}
          </Button>
        </div>
        {publishErrors ? (
          <ul className="mt-3 flex flex-col gap-1 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
            {Object.entries(publishErrors).map(([field, message]) => (
              <li key={field}>
                <span className="font-medium">{field.replace(/_/g, " ")}:</span> {message}
              </li>
            ))}
          </ul>
        ) : null}
        {publishWarnings.length > 0 ? (
          <ul className="mt-3 flex flex-col gap-1 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
            {publishWarnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        ) : null}
      </Card>

      {/* preview */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Preview</h2>
          <div className="flex gap-1">
            {(["desktop", "mobile"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setPreviewMode(mode)}
                className={
                  "rounded-full px-3 py-1 text-xs font-medium " +
                  (previewMode === mode
                    ? "bg-brand text-white"
                    : "border border-stone-300 text-stone-600 dark:border-stone-600 dark:text-stone-300")
                }
              >
                {mode}
              </button>
            ))}
          </div>
        </div>
        <div className={previewMode === "mobile" ? "mt-3 bg-stone-100 p-4 dark:bg-stone-950" : "mt-3 bg-stone-100 p-4 dark:bg-stone-950"}>
          <WebsitePreview
            preset={draft.layoutPreset}
            sectionOrder={draft.sectionOrder}
            data={previewData}
            brandTokenOptions={brandTokenOptions}
            mode={previewMode}
          />
        </div>
      </Card>

      {/* version history */}
      <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Version history</h2>
        {versions.length === 0 ? (
          <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">No published versions yet.</p>
        ) : (
          <ul className="mt-2 flex flex-col divide-y divide-stone-100 dark:divide-stone-800">
            {versions.map((version) => (
              <li key={version.id} className="flex items-center justify-between py-2">
                <span className="text-sm text-stone-700 dark:text-stone-200">
                  Version {version.version}
                  <span className="ml-2 text-xs text-stone-400">
                    {version.publishedAt ? `${version.publishedAt.slice(0, 10)} ${version.publishedAt.slice(11, 16)} UTC` : ""}
                  </span>
                </span>
                <Button variant="secondary" onClick={() => void handleRollback(version.version)} disabled={busy}>
                  Rollback
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-stone-400">
          Rollback re-publishes a snapshot as a NEW version — history is never rewritten.
        </p>
      </Card>
    </section>
  );
}
