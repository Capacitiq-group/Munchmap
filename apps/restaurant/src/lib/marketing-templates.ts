/**
 * Free Canva templates offered to restaurants.
 * To publish one, add an entry to MARKETING_TEMPLATES and redeploy.
 */
export const TEMPLATE_CATEGORIES = ["Social media", "Stories", "Posters", "Flyers", "Table cards", "Menus"] as const;

export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export interface MarketingTemplate {
  id: string;
  title: string;
  description: string;
  category: TemplateCategory;
  /** Canva "template link" (Share > Template link). */
  canvaUrl: string;
  /** Public image URL, ideally 4:5. */
  thumbnailUrl: string;
}

export const MARKETING_TEMPLATES: readonly MarketingTemplate[] = [];
