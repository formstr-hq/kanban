/**
 * Translating a drag gesture into the SDK's move arguments.
 *
 * Kept pure and free of dnd-kit types so the index arithmetic — the part that
 * actually breaks — is unit-testable without a DOM.
 */

/** Droppable id for an empty (or under-full) column region. */
export const COLUMN_DROPPABLE_PREFIX = "column:";

export function columnDroppableId(columnId: string): string {
  return `${COLUMN_DROPPABLE_PREFIX}${columnId}`;
}

export interface DropTarget {
  columnId: string;
  /**
   * Insertion index within the destination column **excluding the dragged
   * card** — the coordinate space `computeRank(sortedRanks, targetIndex)`
   * expects, since it is handed the column's ranks minus the card being moved.
   */
  index: number;
}

export interface ResolveDropArgs {
  /** The card being dragged. */
  activeId: string;
  /** What it was dropped on: another card's id, or a column droppable id. */
  overId: string | null;
  /** True when the dragged center has crossed the target card's midpoint. */
  after?: boolean;
  /** Card ids per column id, each already in display (rank-ascending) order. */
  cardIdsByColumn: Record<string, string[]>;
}

/**
 * Resolve where a drag ended. Returns null when the gesture is a no-op: dropped
 * outside any target, onto itself, or back into the exact slot it came from —
 * all of which would otherwise publish a pointless card revision.
 */
export function resolveDropTarget({
  activeId,
  overId,
  after = false,
  cardIdsByColumn,
}: ResolveDropArgs): DropTarget | null {
  if (!overId || overId === activeId) return null;

  const sourceColumnId = findColumnOf(activeId, cardIdsByColumn);

  if (sourceColumnId === null) return null;

  const targetColumnId = overId.startsWith(COLUMN_DROPPABLE_PREFIX)
    ? overId.slice(COLUMN_DROPPABLE_PREFIX.length)
    : findColumnOf(overId, cardIdsByColumn);

  if (
    targetColumnId === null ||
    !Object.hasOwn(cardIdsByColumn, targetColumnId)
  )
    return null;

  // The destination as it will look once the card is lifted out of it.
  const without = cardIdsByColumn[targetColumnId].filter(
    (id) => id !== activeId,
  );

  let index = without.length; // The column body represents its end.
  if (!overId.startsWith(COLUMN_DROPPABLE_PREFIX)) {
    const anchor = without.indexOf(overId);
    if (anchor < 0) return null;
    index = anchor + Number(after);
  }

  // Same column, same slot: nothing moved.
  if (sourceColumnId === targetColumnId) {
    const from = cardIdsByColumn[targetColumnId].indexOf(activeId);
    if (from === index) return null;
  }

  return { columnId: targetColumnId, index };
}

function findColumnOf(
  cardId: string,
  cardIdsByColumn: Record<string, string[]>,
): string | null {
  for (const [columnId, ids] of Object.entries(cardIdsByColumn)) {
    if (ids.includes(cardId)) return columnId;
  }
  return null;
}
