/** A plain form, so deleting works before the page has hydrated. */
export function DeleteButton({
  action,
  id,
  label,
}: {
  action: (data: FormData) => Promise<void>;
  id: string;
  label: string;
}) {
  return (
    <form action={action} className="mt-8">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="text-sm text-red-700 underline">
        {label}
      </button>
    </form>
  );
}
