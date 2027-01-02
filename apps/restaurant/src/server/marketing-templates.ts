/** Published marketing templates for signed-in restaurant members. */
import { createServerFn } from "@tanstack/react-start";
import { PB_COLLECTIONS, type MarketingTemplate } from "@numo/types";
import { requireCapability, fnOk, requireMembership, str, toFnError } from "./fn-kit.js";

export const marketingTemplatesFn = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const guard = await requireCapability("meet");
    const records = await guard.suPb
      .collection(PB_COLLECTIONS.marketingTemplates)
      .getFullList({ filter: "active = true", requestKey: null });
    const templates: MarketingTemplate[] = records.map((r) => ({
      id: r.id,
      title: str(r, "title"),
      description: str(r, "description"),
      category: str(r, "category"),
      canvaUrl: str(r, "canva_url"),
      thumbnailUrl: str(r, "thumbnail_url"),
      active: true,
    }));
    return fnOk(templates);
  } catch (error) {
    return toFnError(error);
  }
});
