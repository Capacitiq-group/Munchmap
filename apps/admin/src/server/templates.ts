/** Staff management of marketing templates. Every call re-checks the staff role. */
import { createServerFn } from "@tanstack/react-start";
import { PB_COLLECTIONS, TEMPLATE_CATEGORIES, type MarketingTemplate } from "@numo/types";
import { z } from "zod";
import { requireStaff } from "./guard";

const token = z.string().min(1);
const id = z.string().regex(/^[a-zA-Z0-9]+$/);
const httpsUrl = z.string().url().startsWith("https://");
const saveSchema = z.object({
  token,
  id: id.optional(),
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(300),
  category: z.enum(TEMPLATE_CATEGORIES),
  canvaUrl: httpsUrl,
  thumbnailUrl: httpsUrl,
  active: z.boolean(),
});

export const listTemplatesFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ token }).parse(input))
  .handler(async ({ data }): Promise<MarketingTemplate[]> => {
    const { pb } = await requireStaff(data.token);
    const records = await pb.collection(PB_COLLECTIONS.marketingTemplates).getFullList({ requestKey: null });
    return records.map((r) => ({
      id: r.id,
      title: String(r.title),
      description: String(r.description),
      category: String(r.category),
      canvaUrl: String(r.canva_url),
      thumbnailUrl: String(r.thumbnail_url),
      active: r.active === true,
    }));
  });

export const saveTemplateFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => saveSchema.parse(input))
  .handler(async ({ data }) => {
    const { pb } = await requireStaff(data.token);
    const body = {
      title: data.title,
      description: data.description,
      category: data.category,
      canva_url: data.canvaUrl,
      thumbnail_url: data.thumbnailUrl,
      active: data.active,
    };
    const collection = pb.collection(PB_COLLECTIONS.marketingTemplates);
    if (data.id) await collection.update(data.id, body);
    else await collection.create(body);
    return { ok: true };
  });

export const deleteTemplateFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ token, id }).parse(input))
  .handler(async ({ data }) => {
    const { pb } = await requireStaff(data.token);
    await pb.collection(PB_COLLECTIONS.marketingTemplates).delete(data.id);
    return { ok: true };
  });
