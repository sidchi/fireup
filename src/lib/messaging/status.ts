import type { PrismaClient } from "@/generated/prisma/client";
import type { MessageStatus } from "@/generated/prisma/enums";

export type DeliveryReport = "DELIVERED" | "READ" | "FAILED";

/**
 * The statuses each report may move a message on from. Providers redeliver reports and send
 * them out of order, so a status only ever moves forward.
 */
const MAY_FOLLOW: Record<DeliveryReport, MessageStatus[]> = {
  DELIVERED: ["SENT"],
  READ: ["SENT", "DELIVERED"],
  FAILED: ["SENT"],
};

/**
 * Applies a provider's delivery report. False if it changed nothing: a repeat, a late report
 * or an unknown id. Callers (the webhooks) must have verified the report's signature.
 */
export async function recordDeliveryReport(
  prisma: PrismaClient,
  providerMessageId: string,
  report: DeliveryReport,
): Promise<boolean> {
  const { count } = await prisma.message.updateMany({
    where: { providerMessageId, status: { in: MAY_FOLLOW[report] } },
    data: { status: report, ...(report === "FAILED" && { lastError: "undeliverable" }) },
  });
  return count > 0;
}
