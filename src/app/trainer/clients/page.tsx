import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AreaShell } from "@/components/area-shell";
import { InviteForm } from "@/components/invite-form";
import { requireRole } from "@/lib/auth/server";
import { getPrisma } from "@/lib/db";
import { inviteStatus, listClients, listUnacceptedInvites } from "@/lib/invite/invites";
import { findTrainerProfile } from "@/lib/trainer/profile";

import { inviteClient, revokeClientInvite } from "./actions";

export const metadata: Metadata = { title: "Clients" };

const INVITE_LABELS = {
  PENDING: "Waiting",
  ACCEPTED: "Accepted",
  REVOKED: "Revoked",
  EXPIRED: "Expired",
} as const;

const CHANNEL_LABELS = { EMAIL: "Email", WHATSAPP: "WhatsApp" } as const;
const CONSENT_LABELS = {
  CONSENTED: "agreed",
  WITHDRAWN: "withdrawn",
  OPTED_OUT: "opted out",
  BOUNCED: "email bounced",
} as const;

export default async function ClientsPage() {
  const user = await requireRole("/trainer/clients", "TRAINER");
  const prisma = getPrisma();
  const profile = await findTrainerProfile(prisma, user.id);
  if (!profile) redirect("/trainer/onboarding");

  const [clients, invites] = await Promise.all([
    listClients(prisma, profile.id),
    listUnacceptedInvites(prisma, profile.id),
  ]);

  return (
    <AreaShell title="Clients" userName={user.name}>
      <p>
        <Link href="/trainer" className="underline">
          Back to trainer home
        </Link>
      </p>

      <h2 className="mt-6 font-semibold">Invite a client</h2>
      <InviteForm action={inviteClient} />

      <section aria-labelledby="invites-heading" className="mt-8">
        <h2 id="invites-heading" className="font-semibold">
          Invites
        </h2>
        {invites.length === 0 && <p className="mt-2 text-sm">No open invites.</p>}
        <ul className="mt-2 divide-y divide-neutral-200">
          {invites.map((invite) => {
            const status = inviteStatus(invite);
            return (
              <li key={invite.id} className="flex items-center justify-between gap-4 py-2">
                <div className="min-w-0">
                  <p className="font-medium">{invite.name}</p>
                  <p className="text-sm break-words text-neutral-600">
                    {[invite.email, invite.phone].filter(Boolean).join(" · ")}
                  </p>
                  <p className="text-sm">{INVITE_LABELS[status]}</p>
                </div>
                {status === "PENDING" && (
                  <form action={revokeClientInvite}>
                    <input type="hidden" name="inviteId" value={invite.id} />
                    <button type="submit" className="text-sm text-red-700 underline">
                      Revoke<span className="sr-only"> invite for {invite.name}</span>
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="clients-heading" className="mt-8">
        <h2 id="clients-heading" className="font-semibold">
          Your clients
        </h2>
        {clients.length === 0 && <p className="mt-2 text-sm">No clients yet.</p>}
        <ul className="mt-2 divide-y divide-neutral-200">
          {clients.map((client) => (
            <li key={client.id} className="py-2">
              <p className="font-medium">{client.name}</p>
              <p className="text-sm text-neutral-600">{client.timeZone}</p>
              <Link href={`/trainer/clients/${client.id}`} className="text-sm underline">
                Plans<span className="sr-only"> for {client.name}</span>
              </Link>
              {" · "}
              <Link href={`/trainer/clients/${client.id}/progress`} className="text-sm underline">
                Progress<span className="sr-only"> of {client.name}</span>
              </Link>
              {" · "}
              <Link href={`/trainer/inbox/${client.id}`} className="text-sm underline">
                Messages<span className="sr-only"> with {client.name}</span>
              </Link>
              <ul className="text-sm">
                {client.channels.map((channel) => (
                  <li key={channel.type} className="break-words">
                    {CHANNEL_LABELS[channel.type]}: {channel.address} (
                    {CONSENT_LABELS[channel.status]})
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>
    </AreaShell>
  );
}
