/** One-line summaries of library entries, for lists and template items. */
type Exercise = { sets: number | null; reps: string | null };
type Food = {
  serving: string;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
};

export function describeExercise({ sets, reps }: Exercise): string {
  if (sets && reps) return `${sets} × ${reps}`;
  if (sets) return `${sets} ${sets === 1 ? "set" : "sets"}`;
  return reps ?? "";
}

export function describeFood(food: Food): string {
  const macros = [
    food.calories !== null && `${food.calories} kcal`,
    food.proteinG !== null && `protein ${food.proteinG} g`,
    food.carbsG !== null && `carbs ${food.carbsG} g`,
    food.fatG !== null && `fat ${food.fatG} g`,
  ].filter(Boolean);
  return [food.serving, ...macros].join(" · ");
}
