type Placed = { id: string; position: number };

/**
 * Exchanges the places of two items in an ordered list. Positions are unique and checked per
 * statement, so one item steps through an unused position. Run it inside a transaction.
 */
export async function swapPositions(
  place: (id: string, position: number) => PromiseLike<unknown>,
  item: Placed,
  other: Placed,
): Promise<void> {
  await place(item.id, -1);
  await place(other.id, item.position);
  await place(item.id, other.position);
}
