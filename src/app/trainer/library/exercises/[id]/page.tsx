import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DeleteButton } from "@/components/delete-button";
import { LibraryForm } from "@/components/library-form";
import { LibraryShell } from "@/components/library-shell";
import { VideoPreview } from "@/components/video-preview";
import { getPrisma } from "@/lib/db";
import { findExercise } from "@/lib/library/entries";
import { EXERCISE_FIELDS } from "@/lib/library/forms";
import { watchUrl } from "@/lib/library/youtube";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import { removeExercise, submitExercise } from "../../actions";

export const metadata: Metadata = { title: "Edit exercise" };

export default async function ExercisePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const profile = await requireTrainerProfile("/trainer/library/exercises");
  const exercise = await findExercise(getPrisma(), profile.id, id);
  if (!exercise) notFound();
  const inUse = "in-use" in (await searchParams);

  return (
    <LibraryShell title={exercise.name} userName={profile.user.name}>
      {inUse && (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
          A template uses this exercise. Remove it from your templates before deleting it.
        </p>
      )}
      {exercise.videoId && (
        <VideoPreview
          videoId={exercise.videoId}
          title={exercise.videoTitle}
          author={exercise.videoAuthor}
        />
      )}
      <LibraryForm
        action={submitExercise}
        fields={EXERCISE_FIELDS}
        label="Edit exercise"
        submitLabel="Save"
        id={exercise.id}
        initialValues={{
          name: exercise.name,
          sets: exercise.sets?.toString() ?? "",
          reps: exercise.reps ?? "",
          videoUrl: exercise.videoId ? watchUrl(exercise.videoId) : "",
          notes: exercise.notes ?? "",
        }}
      />
      <DeleteButton action={removeExercise} id={exercise.id} label="Delete exercise" />
    </LibraryShell>
  );
}
