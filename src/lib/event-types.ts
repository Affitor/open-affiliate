/**
 * The events POST /api/events stores. track() sends only these; an event for
 * PostHog alone goes through capture() (track.ts).
 */
export const EVENT_TYPES = [
  "page_view",
  "search",
  "program_view",
  "outbound_click",
  "filter",
  "category_view",
  "network_view",
  "compare",
  // An Apply click on a blog post or a ranked list. Its own type, because outbound_click counts the
  // program page's apply clicks that claimed brands see (claims/service.ts).
  "blog_apply_click",
] as const;

export type EventType = (typeof EVENT_TYPES)[number];
