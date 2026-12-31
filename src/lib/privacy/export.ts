/**
 * Everything fireup holds that belongs to one account, as plain JSON.
 *
 * Fields are chosen one by one, never "all of the row": secrets (token and code hashes, storage
 * keys, lock tokens) and other people's details must not slip in when a column is added.
 */
import type { Prisma, PrismaClient } from "@/generated/prisma/client";

export const EXPORT_FORMAT = 1;

const channelType = { select: { type: true } } as const;

const sessionSelect = {
  title: true,
  createdAt: true,
  items: {
    orderBy: { position: "asc" },
    select: { kind: true, title: true, details: true, videoUrl: true },
  },
  attachments: { select: { id: true, fileName: true, contentType: true, sizeBytes: true } },
  schedule: {
    select: {
      frequency: true,
      timeZone: true,
      startDate: true,
      minute: true,
      weekdays: true,
      intervalWeeks: true,
      untilDate: true,
    },
  },
  occurrences: {
    orderBy: { startsAt: "asc" },
    select: { startsAt: true, status: true, completedAt: true },
  },
} satisfies Prisma.SessionSelect;

/**
 * One trainer-client relationship. `drafts` includes sessions with no date yet, which are the
 * trainer's unsent work: the client sees them in their export once they are scheduled.
 */
const relationshipSelect = (drafts: boolean) =>
  ({
    createdAt: true,
    notes: true,
    consentEvents: {
      orderBy: { createdAt: "asc" },
      select: {
        action: true,
        source: true,
        policyVersion: true,
        createdAt: true,
        channel: channelType,
      },
    },
    plans: {
      orderBy: { createdAt: "asc" },
      select: {
        title: true,
        notes: true,
        createdAt: true,
        sessions: {
          ...(!drafts && { where: { occurrences: { some: {} } } }),
          orderBy: { createdAt: "asc" },
          select: sessionSelect,
        },
      },
    },
    messages: {
      orderBy: { createdAt: "asc" },
      select: {
        subject: true,
        body: true,
        status: true,
        createdAt: true,
        sentAt: true,
        channel: channelType,
      },
    },
    replies: {
      orderBy: { receivedAt: "asc" },
      select: {
        id: true,
        body: true,
        receivedAt: true,
        mediaKey: true,
        mediaFileName: true,
        channel: channelType,
      },
    },
    measurements: {
      orderBy: [{ date: "asc" }, { metric: "asc" }],
      select: { metric: true, date: true, valueTenths: true, recordedBy: true },
    },
  }) satisfies Prisma.ClientProfileSelect;

type Relationship = Prisma.ClientProfileGetPayload<{
  select: ReturnType<typeof relationshipSelect>;
}>;

/** Files are not inlined: each gets the address it can be downloaded from while signed in. */
function withFileLinks({ plans, replies, ...relationship }: Relationship) {
  return {
    ...relationship,
    plans: plans.map((plan) => ({
      ...plan,
      sessions: plan.sessions.map((session) => ({
        ...session,
        attachments: session.attachments.map(({ id, ...file }) => ({
          ...file,
          download: `/api/attachments/${id}`,
        })),
      })),
    })),
    replies: replies.map(({ id, mediaKey, ...reply }) => ({
      ...reply,
      ...(mediaKey && { download: `/api/replies/${id}/media` }),
    })),
  };
}

async function clientSections(prisma: PrismaClient, userId: string) {
  const rows = await prisma.clientProfile.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: {
      ...relationshipSelect(false),
      trainer: { select: { businessName: true } },
    },
  });
  return rows.map(({ trainer, ...relationship }) => ({
    trainer: trainer.businessName,
    ...withFileLinks(relationship),
  }));
}

async function trainerSection(prisma: PrismaClient, userId: string) {
  const byName = { orderBy: { name: "asc" } } as const;
  const food = {
    name: true,
    serving: true,
    calories: true,
    proteinG: true,
    carbsG: true,
    fatG: true,
    notes: true,
  } as const;
  const profile = await prisma.trainerProfile.findUnique({
    where: { userId },
    select: {
      businessName: true,
      specialty: true,
      tagline: true,
      brandColor: true,
      replyEmails: true,
      subscriptionTier: true,
      monthlyMessageQuota: true,
      billing: { select: { status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true } },
      messageUsage: { select: { period: true, used: true } },
      businessHours: { select: { weekday: true, startMinute: true, endMinute: true } },
      exercises: {
        ...byName,
        select: { name: true, sets: true, reps: true, notes: true, videoId: true },
      },
      foods: { ...byName, select: food },
      templates: {
        ...byName,
        select: {
          name: true,
          items: {
            orderBy: { position: "asc" },
            select: {
              kind: true,
              note: true,
              details: true,
              exercise: { select: { name: true } },
              food: { select: { name: true } },
            },
          },
        },
      },
      invites: {
        orderBy: { createdAt: "asc" },
        select: {
          name: true,
          email: true,
          phone: true,
          createdAt: true,
          expiresAt: true,
          acceptedAt: true,
          revokedAt: true,
        },
      },
      clients: {
        orderBy: { createdAt: "asc" },
        select: { ...relationshipSelect(true), user: { select: { name: true } } },
      },
    },
  });
  if (!profile) return null;
  const { clients, ...rest } = profile;
  return {
    ...rest,
    clients: clients.map(({ user, ...relationship }) => ({
      name: user.name,
      ...withFileLinks(relationship),
    })),
  };
}

/** Null if there is no such account. */
export async function exportAccount(prisma: PrismaClient, userId: string, now: Date = new Date()) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      name: true,
      email: true,
      emailVerifiedAt: true,
      role: true,
      timeZone: true,
      suspendedAt: true,
      suspendedReason: true,
      createdAt: true,
      accounts: { select: { provider: true, createdAt: true } },
      // Not the endpoint or keys: with them, anyone holding the file could push to the device.
      pushSubscriptions: {
        orderBy: { createdAt: "asc" },
        select: { endpoint: true, createdAt: true },
      },
      channels: {
        select: {
          type: true,
          address: true,
          verifiedAt: true,
          optedOutAt: true,
          bouncedAt: true,
          lastInboundAt: true,
        },
      },
    },
  });
  if (!user) return null;
  const events = await prisma.auditEvent.findMany({
    where: { OR: [{ targetUserId: userId }, { actorId: userId }] },
    orderBy: { createdAt: "asc" },
    select: { actorId: true, action: true, detail: true, createdAt: true },
  });
  const { accounts, channels, pushSubscriptions, ...account } = user;

  return {
    format: EXPORT_FORMAT,
    exportedAt: now,
    account,
    signInProviders: accounts,
    contactChannels: channels,
    notificationDevices: pushSubscriptions.map(({ endpoint, createdAt }) => ({
      pushService: new URL(endpoint).hostname,
      addedAt: createdAt,
    })),
    asClient: await clientSections(prisma, userId),
    asTrainer: await trainerSection(prisma, userId),
    // Who else acted is their information, not this account's.
    history: events.map(({ actorId, ...event }) => ({ ...event, byYou: actorId === userId })),
  };
}
