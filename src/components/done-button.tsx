/** A plain form, so ticking a session off works before the page has hydrated. */
export function DoneButton({
  occurrenceId,
  done,
  label,
  action,
}: {
  occurrenceId: string;
  done: boolean;
  /** Names the session for screen readers. */
  label: string;
  action: (data: FormData) => Promise<void>;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="occurrenceId" value={occurrenceId} />
      <input type="hidden" name="done" value={String(!done)} />
      <button
        type="submit"
        className={
          done
            ? "text-sm underline"
            : "bg-brand rounded-lg px-4 py-2 text-sm font-semibold text-white"
        }
      >
        {done ? "Undo" : "Mark done"}
        <span className="sr-only"> {label}</span>
      </button>
    </form>
  );
}
