/**
 * Turns a library entry into the text of a session item. It is a copy: later changes to the
 * library never reach a session that was already composed.
 */
import { describeExercise, describeFood } from "@/lib/library/describe";
import { watchUrl } from "@/lib/library/youtube";

type Source = {
  kind: "EXERCISE" | "FOOD" | "NOTE";
  note?: string | null;
  details?: string | null;
  exercise?: {
    name: string;
    sets: number | null;
    reps: string | null;
    notes: string | null;
    videoId: string | null;
  } | null;
  food?: (Parameters<typeof describeFood>[0] & { name: string; notes: string | null }) | null;
};

export type SessionItemContent = {
  kind: Source["kind"];
  title: string;
  details: string | null;
  videoUrl: string | null;
};

const lines = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join("\n") || null;

export function snapshotItem({ kind, note, details, exercise, food }: Source): SessionItemContent {
  if (kind === "EXERCISE" && exercise) {
    const { name, notes, videoId } = exercise;
    return {
      kind,
      title: name,
      details: lines(describeExercise(exercise), details, notes),
      videoUrl: videoId ? watchUrl(videoId) : null,
    };
  }
  if (kind === "FOOD" && food) {
    return {
      kind,
      title: food.name,
      details: lines(describeFood(food), details, food.notes),
      videoUrl: null,
    };
  }
  if (kind === "NOTE" && note) return { kind, title: note, details: null, videoUrl: null };
  throw new Error(`Incomplete ${kind} item.`);
}
