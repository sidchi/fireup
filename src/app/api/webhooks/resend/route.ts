import { getPrisma } from "@/lib/db";
import { receiveResendWebhook } from "@/lib/messaging/email/webhook";

export const POST = (request: Request) =>
  receiveResendWebhook(getPrisma(), process.env.RESEND_WEBHOOK_SECRET, request);
