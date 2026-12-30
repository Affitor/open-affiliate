"use client";

import { useEffect } from "react";
import type { EventType } from "@/lib/event-types";
import { track } from "@/lib/track";

export function TrackPageView({
  type = "page_view",
  slug,
  metadata,
}: {
  type?: EventType;
  slug?: string;
  metadata?: Record<string, unknown>;
}) {
  useEffect(() => {
    track(type, { slug, metadata });
  }, [type, slug]);

  return null;
}
