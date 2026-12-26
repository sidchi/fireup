/** What every channel needs to know to compose the message for one date of a session. */
import type { PrismaClient } from "@/generated/prisma/client";
import type { ChannelType } from "@/generated/prisma/enums";

/** Null unless the date is on a session of one of this trainer's clients. */
export function findPlanOccurrence(
  prisma: PrismaClient,
  trainerId: string,
  occurrenceId: string,
  channel: ChannelType,
) {
  return prisma.occurrence.findUnique({
    where: { id: occurrenceId, session: { plan: { clientProfile: { trainerId } } } },
    include: {
      session: {
        include: {
          items: { orderBy: { position: "asc" } },
          attachments: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
          plan: {
            include: {
              clientProfile: {
                include: {
                  trainer: true,
                  user: { include: { channels: { where: { type: channel } } } },
                },
              },
            },
          },
        },
      },
    },
  });
}
