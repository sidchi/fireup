import { getPrisma } from "@/lib/db";
import { answerVerification, receiveWhatsAppWebhook } from "@/lib/messaging/whatsapp/webhook";

const secrets = () => ({
  appSecret: process.env.WHATSAPP_APP_SECRET,
  verifyToken: process.env.WHATSAPP_VERIFY_TOKEN,
  phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
});

export const GET = (request: Request) => answerVerification(secrets().verifyToken, request.url);

export const POST = (request: Request) => receiveWhatsAppWebhook(getPrisma(), secrets(), request);
