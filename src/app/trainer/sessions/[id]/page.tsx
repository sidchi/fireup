import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AreaShell } from "@/components/area-shell";
import { AttachmentList } from "@/components/attachment-list";
import { DeleteButton } from "@/components/delete-button";
import { LibraryForm } from "@/components/library-form";
import { OrderedItems } from "@/components/ordered-items";
import { getPrisma } from "@/lib/db";
import { listExercises, listFoods } from "@/lib/library/entries";
import { entryFields } from "@/lib/library/entry-fields";
import { NOTE_FIELDS } from "@/lib/library/forms";
import { findSession } from "@/lib/plan/plans";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import {
  changeSessionItem,
  removeAttachment,
  removeSession,
  submitSessionItem,
} from "../../plans/actions";

export const metadata: Metadata = { title: "Session" };

export default async function SessionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ upload?: string }>;
}) {
  const [{ id }, { upload }] = await Promise.all([params, searchParams]);
  const profile = await requireTrainerProfile("/trainer/clients");
  const prisma = getPrisma();
  const session = await findSession(prisma, profile.id, id);
  if (!session) notFound();
  const [exercises, foods] = await Promise.all([
    listExercises(prisma, profile.id),
    listFoods(prisma, profile.id),
  ]);

  return (
    <AreaShell title={session.title} userName={profile.user.name}>
      <p>
        <Link href={`/trainer/plans/${session.plan.id}`} className="underline">
          Back to {session.plan.title}
        </Link>
      </p>
      <p className="mt-2 text-sm">Draft: not scheduled, so nothing is sent yet.</p>

      <OrderedItems
        label="Session items"
        action={changeSessionItem}
        items={session.items.map((item) => ({
          id: item.id,
          title: item.title,
          summary: [item.details, item.videoUrl].filter(Boolean).join("\n"),
        }))}
      />
      {session.items.length === 0 && <p className="text-sm">Nothing in this session yet.</p>}

      <h2 className="mt-8 font-semibold">Add from your library</h2>
      <LibraryForm
        action={submitSessionItem}
        fields={entryFields(exercises, foods)}
        label="Add from your library"
        submitLabel="Add item"
        id={session.id}
      />

      <h2 className="mt-8 font-semibold">Add a note</h2>
      <LibraryForm
        action={submitSessionItem}
        fields={NOTE_FIELDS}
        label="Add a note"
        submitLabel="Add note"
        id={session.id}
      />

      <AttachmentList
        sessionId={session.id}
        files={session.attachments}
        error={upload}
        remove={removeAttachment}
      />
      <DeleteButton action={removeSession} id={session.id} label="Delete session" />
    </AreaShell>
  );
}
