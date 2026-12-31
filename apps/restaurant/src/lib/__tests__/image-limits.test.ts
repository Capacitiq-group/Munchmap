import { describe, expect, it } from "vitest";
import {
  GALLERY_MAX_IMAGES,
  IMAGE_MAX_BYTES,
  MENU_ITEM_MAX_IMAGES,
  validateImageFiles,
} from "../website-logic.js";

function files(count: number, sizeBytes = 1024): { name: string; sizeBytes: number }[] {
  return Array.from({ length: count }, (_, index) => ({ name: `img-${index}.jpg`, sizeBytes }));
}

describe("gallery image limit (20)", () => {
  it("accepts up to 20 gallery images", () => {
    expect(validateImageFiles(files(20), { maxCount: GALLERY_MAX_IMAGES })).toEqual([]);
  });

  it("rejects the 21st image", () => {
    const issues = validateImageFiles(files(21), { maxCount: GALLERY_MAX_IMAGES });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "too_many", file: "img-20.jpg" });
    expect(issues[0]!.message).toContain("20");
  });
});

describe("menu item image limit (4)", () => {
  it("accepts up to 4 images per item", () => {
    expect(validateImageFiles(files(4), { maxCount: MENU_ITEM_MAX_IMAGES })).toEqual([]);
  });

  it("rejects the 5th image", () => {
    const issues = validateImageFiles(files(5), { maxCount: MENU_ITEM_MAX_IMAGES });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "too_many" });
    expect(issues[0]!.message).toContain("4");
  });
});

describe("per-image size limit (10MB)", () => {
  it("accepts a file of exactly 10MB", () => {
    expect(validateImageFiles([{ name: "big.jpg", sizeBytes: IMAGE_MAX_BYTES }], { maxCount: 1 })).toEqual([]);
  });

  it("rejects a file 1 byte over 10MB", () => {
    const issues = validateImageFiles([{ name: "big.jpg", sizeBytes: IMAGE_MAX_BYTES + 1 }], { maxCount: 1 });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "too_large", file: "big.jpg" });
    expect(issues[0]!.message).toContain("10MB");
  });

  it("reports both too_large and too_many on the same oversized over-count list", () => {
    const issues = validateImageFiles(files(6, IMAGE_MAX_BYTES + 1), { maxCount: 4 });
    expect(issues.filter((issue) => issue.code === "too_large")).toHaveLength(6);
    expect(issues.filter((issue) => issue.code === "too_many")).toHaveLength(2);
  });
});
