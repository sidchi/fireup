import { after } from "next/server";

import { getPrisma } from "@/lib/db";
import { createFileStore } from "@/lib/files/create";
import { notifyTrainers } from "@/lib/inbox/notify";
import { createMailer } from "@/lib/mail/create";
import { createCloudMediaSource } from "@/lib/messaging/whatsapp/cloud";
import { cloudConfig } from "@/lib/messaging/whatsapp/config";
import { fetchReplyMedia } from "@/lib/messaging/whatsapp/media";
import { answerVerification, receiveWhatsAppWebhook } from "@/lib/messaging/whatsapp/webhook";
import { appOrigin } from "@/lib/origin";

const secrets = () => ({
  appSecret: process.env.WHATSAPP_APP_SECRET,
  verifyToken: process.env.WHATSAPP_VERIFY_TOKEN,
  phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
});

/** Runs after Meta has its answer. Without credentials the files simply stay waiting. */
function downloadLater(replyIds: string[]) {
  const config = cloudConfig(process.env);
  if (!config) return;
  after(async () => {
    try {
      const source = createCloudMediaSource(config);
      await fetchReplyMedia(getPrisma(), createFileStore(process.env), source, replyIds);
    } catch (error) {
      // The class only: messages can carry health details.
      console.error(`[whatsapp] media download failed (${(error as Error).name})`);
    }
  });
}

export const GET = (request: Request) => answerVerification(secrets().verifyToken, request.url);

/** Also after the answer: a slow mail provider must not make Meta redeliver. */
function notifyLater(clientProfileIds: string[]) {
  after(async () => {
    try {
      const options = { mailer: createMailer(process.env), origin: appOrigin(process.env) };
      await notifyTrainers(getPrisma(), clientProfileIds, options);
    } catch (error) {
      console.error(`[inbox] trainer notification failed (${(error as Error).name})`);
    }
  });
}

export const POST = (request: Request) =>
  receiveWhatsAppWebhook(getPrisma(), secrets(), request, {
    onMedia: downloadLater,
    onReplies: notifyLater,
  });
