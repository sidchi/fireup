/** An ordered list with plain-form up, down and remove buttons, so it works before hydration. */
export function OrderedItems({
  label,
  items,
  action,
}: {
  label: string;
  items: { id: string; title: string; summary: string }[];
  action: (data: FormData) => Promise<void>;
}) {
  return (
    <ol aria-label={label} className="mt-6 divide-y divide-neutral-200">
      {items.map((item, index) => (
        <li key={item.id} className="flex items-center justify-between gap-4 py-3">
          <div className="min-w-0">
            <p className="font-medium break-words">{item.title}</p>
            <p className="text-sm break-words whitespace-pre-line text-neutral-600">
              {item.summary}
            </p>
          </div>
          <form action={action} className="flex gap-3 text-sm">
            <input type="hidden" name="itemId" value={item.id} />
            {(
              [
                ["up", "Up", index === 0],
                ["down", "Down", index === items.length - 1],
                ["remove", "Remove", false],
              ] as const
            ).map(([change, text, disabled]) => (
              <button
                key={change}
                type="submit"
                name="change"
                value={change}
                disabled={disabled}
                className="underline disabled:opacity-40"
              >
                {text}
                <span className="sr-only"> {item.title}</span>
              </button>
            ))}
          </form>
        </li>
      ))}
    </ol>
  );
}
