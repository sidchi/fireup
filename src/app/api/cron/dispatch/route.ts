import { authSecret } from "@/lib/auth/options";
import { getPrisma } from "@/lib/db";
import { handleDispatch } from "@/lib/dispatch/http";
import { runDispatch } from "@/lib/dispatch/run";
import { createFileStore } from "@/lib/files/create";
import { createChannelProviders } from "@/lib/messaging/create";
import { createCloudMediaSource } from "@/lib/messaging/whatsapp/cloud";
import { cloudConfig } from "@/lib/messaging/whatsapp/config";
import { appOrigin } from "@/lib/origin";
import { createPush } from "@/lib/push/sender";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const GET = (request: Request) =>
  handleDispatch(request, process.env.CRON_SECRET, () => {
    const secret = authSecret(process.env);
    if (!secret) throw new Error("NEXTAUTH_SECRET is not set.");
    const whatsApp = cloudConfig(process.env);
    return runDispatch(getPrisma(), {
      links: { origin: appOrigin(process.env), secret },
      providers: createChannelProviders(process.env),
      files: createFileStore(process.env),
      media: whatsApp ? createCloudMediaSource(whatsApp) : null,
      push: createPush(process.env)?.sender,
    });
  });
