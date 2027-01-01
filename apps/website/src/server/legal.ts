/**
 * Legal document server function — thin createServerFn wrapper over the
 * pure lib/legal-docs.ts reader (keeps node:fs out of anything the client
 * bundler touches beyond the RPC bridge).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { LEGAL_SLUGS, readLegalDoc, type LegalDoc } from "../lib/legal-docs";

const inputSchema = z.object({ slug: z.enum(LEGAL_SLUGS) });

export type { LegalDoc };

export const legalDocFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<LegalDoc> => readLegalDoc(data.slug));
