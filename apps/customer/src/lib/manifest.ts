/**
 * Manifest shape validator (iteration-9, pure).
 *
 * A tiny structural check used by the tests against each app's actual
 * public/manifest.webmanifest — guards against a bad edit silently breaking
 * installability. Installability itself still needs an HTTPS host (see
 * README), so this only proves the artifact's shape.
 */

export interface ManifestIconShape {
  src: string;
  sizes: string;
  type?: string;
  purpose?: string;
}

export interface ManifestShape {
  name: string;
  short_name: string;
  description?: string;
  id?: string;
  start_url: string;
  scope?: string;
  display: "standalone" | "fullscreen" | "minimal-ui";
  orientation?: string;
  theme_color: string;
  background_color: string;
  icons: ManifestIconShape[];
}

export type ManifestValidation =
  | { ok: true; manifest: ManifestShape }
  | { ok: false; errors: string[] };

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const VALID_DISPLAY = new Set(["standalone", "fullscreen", "minimal-ui"]);

function requiredString(record: Record<string, unknown>, field: string, errors: string[]): string | null {
  const value = record[field];
  if (typeof value !== "string" || value.trim() === "") {
    errors.push(`${field} is required`);
    return null;
  }
  return value;
}

function requiredHexColor(record: Record<string, unknown>, field: string, errors: string[]): string | null {
  const value = requiredString(record, field, errors);
  if (value === null) return null;
  if (!HEX_COLOR.test(value)) {
    errors.push(`${field} must be a #RRGGBB hex color`);
    return null;
  }
  return value;
}

/** Validates the subset of the web manifest this project relies on. */
export function validateManifest(input: unknown): ManifestValidation {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, errors: ["manifest must be a JSON object"] };
  }
  const record = input as Record<string, unknown>;
  const errors: string[] = [];

  requiredString(record, "name", errors);
  requiredString(record, "short_name", errors);
  requiredString(record, "start_url", errors);
  const themeColor = requiredHexColor(record, "theme_color", errors);
  requiredHexColor(record, "background_color", errors);

  const display = record.display;
  if (typeof display !== "string" || !VALID_DISPLAY.has(display)) {
    errors.push("display must be one of standalone | fullscreen | minimal-ui");
  }

  const icons = record.icons;
  if (!Array.isArray(icons) || icons.length === 0) {
    errors.push("icons must be a non-empty array");
  } else {
    const sizes = icons
      .filter((icon) => typeof icon === "object" && icon !== null)
      .map((icon) => String((icon as Record<string, unknown>).sizes ?? ""));
    if (!sizes.some((size) => size.includes("192x192"))) errors.push("icons must include a 192x192 entry");
    if (!sizes.some((size) => size.includes("512x512"))) errors.push("icons must include a 512x512 entry");
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    manifest: {
      name: String(record.name),
      short_name: String(record.short_name),
      ...(typeof record.description === "string" ? { description: record.description } : {}),
      ...(typeof record.id === "string" ? { id: record.id } : {}),
      start_url: String(record.start_url),
      ...(typeof record.scope === "string" ? { scope: record.scope } : {}),
      display: display as ManifestShape["display"],
      ...(typeof record.orientation === "string" ? { orientation: record.orientation } : {}),
      theme_color: themeColor as string,
      background_color: String(record.background_color),
      icons: (icons as ManifestIconShape[]).filter(
        (icon) => typeof icon?.src === "string" && typeof icon?.sizes === "string",
      ),
    },
  };
}
