import type { Metadata } from "next";
import Link from "next/link";

import { LibraryForm } from "@/components/library-form";
import { LibraryShell } from "@/components/library-shell";
import { VideoPreview } from "@/components/video-preview";
import { getPrisma } from "@/lib/db";
import { describeExercise } from "@/lib/library/describe";
import { listExercises } from "@/lib/library/entries";
import { EXERCISE_FIELDS } from "@/lib/library/forms";
import { requireTrainerProfile } from "@/lib/trainer/require-profile";

import { submitExercise } from "../actions";

export const metadata: Metadata = { title: "Exercises" };

export default async function ExercisesPage() {
  const profile = await requireTrainerProfile("/trainer/library/exercises");
  const exercises = await listExercises(getPrisma(), profile.id);

  return (
    <LibraryShell title="Exercises" userName={profile.user.name}>
      <ul aria-label="Your exercises" className="mt-6 divide-y divide-neutral-200">
        {exercises.map((exercise) => (
          <li key={exercise.id} className="py-3">
            <Link
              href={`/trainer/library/exercises/${exercise.id}`}
              className="font-medium underline"
            >
              {exercise.name}
            </Link>
            <p className="text-sm text-neutral-600">{describeExercise(exercise)}</p>
            {exercise.videoId && (
              <VideoPreview
                videoId={exercise.videoId}
                title={exercise.videoTitle}
                author={exercise.videoAuthor}
              />
            )}
          </li>
        ))}
      </ul>
      {exercises.length === 0 && <p className="text-sm">No exercises yet.</p>}

      <h2 className="mt-8 font-semibold">Add an exercise</h2>
      <LibraryForm
        action={submitExercise}
        fields={EXERCISE_FIELDS}
        label="Add an exercise"
        submitLabel="Add exercise"
      />
    </LibraryShell>
  );
}
