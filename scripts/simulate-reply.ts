/**
 * Plays a client writing on WhatsApp, against a local server:
 *
 *   npm run whatsapp:reply -- +447700900001 "Done for today"
 *
 * Signs the webhook with WHATSAPP_APP_SECRET, which `npm run dev` must be started with too.
 */
import { createHmac, randomUUID } from "node:crypto";

const [from, text] = process.argv.slice(2);
const { WHATSAPP_APP_SECRET: secret, WHATSAPP_PHONE_NUMBER_ID: phoneNumberId = "local" } =
  process.env;
if (!from || !text || !secret) {
  console.error('Usage: WHATSAPP_APP_SECRET=... npm run whatsapp:reply -- <number> "<text>"');
  process.exit(1);
}

const body = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [
    {
      changes: [
        {
          field: "messages",
          value: {
            metadata: { phone_number_id: phoneNumberId },
            messages: [
              {
                from: from.replace(/^\+/, ""),
                id: `wamid.local.${randomUUID()}`,
                timestamp: String(Math.floor(Date.now() / 1000)),
                type: "text",
                text: { body: text },
              },
            ],
          },
        },
      ],
    },
  ],
});

// Localhost only, so this can never post to a deployment.
const url = `http://localhost:${process.env.PORT ?? 3000}/api/webhooks/whatsapp`;
const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

void fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature },
  body,
}).then((response) => {
  process.stdout.write(`Webhook answered ${response.status}\n`);
  if (!response.ok) process.exitCode = 1;
});
