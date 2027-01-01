export const TEMPLATE_CATEGORIES = ["Social media", "Stories", "Posters", "Flyers", "Table cards", "Menus"] as const;

export interface MarketingTemplate {
  id: string;
  title: string;
  description: string;
  category: string;
  canvaUrl: string;
  thumbnailUrl: string;
  active: boolean;
}
