"use client";

import { useEffect } from "react";

import { markConversationRead } from "@/app/trainer/inbox/actions";

/**
 * Marks replies read once they are on screen. Not done while rendering the page, so that a
 * prefetch or a crawler cannot mark anything.
 */
export function MarkRead({
  clientProfileId,
  replyIds,
}: {
  clientProfileId: string;
  replyIds: string[];
}) {
  const key = replyIds.join(",");
  useEffect(() => {
    if (key) void markConversationRead(clientProfileId, key.split(","));
  }, [clientProfileId, key]);
  return null;
}
