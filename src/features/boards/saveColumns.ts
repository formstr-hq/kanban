import type { Column, KanbanBoard, KanbanSDK } from "@formstr/kanban-sdk";
import { statusFor } from "./columns";

type BoardWriter = Pick<KanbanSDK, "fetchCards" | "updateBoard" | "updateCard">;

export async function saveBoardSettings(
  sdk: BoardWriter,
  board: KanbanBoard,
  draft: { title: string; description: string; columns: Column[] },
  refresh: (updated: KanbanBoard) => Promise<void>,
) {
  const destinations = new Map(
    draft.columns.map((column) => [column.id, column]),
  );
  const removed = new Set<string>();
  const rename = new Map<string, string>();
  for (const old of board.columns) {
    const next = destinations.get(old.id);
    if (!next) removed.add(statusFor(board, old));
    else if (!board.isPrivate && old.name !== next.name)
      rename.set(old.name, next.name);
  }
  // Read current card versions before a multi-event public rename or deleting
  // a column. A board opened minutes ago can already have new collaborators' cards.
  const cards = removed.size || rename.size ? await sdk.fetchCards(board) : [];
  if (
    cards.some(
      (card) =>
        !card.binned && card.status !== undefined && removed.has(card.status),
    )
  ) {
    throw new Error("Move the cards out of a column before removing it.");
  }
  const updated = await sdk.updateBoard(board, draft);
  try {
    for (const card of cards) {
      const status = card.status && rename.get(card.status);
      if (status) await sdk.updateCard(updated, card, { status });
    }
  } catch {
    await refresh(updated);
    throw new Error(
      "The board was saved, but some cards still use an old column name. Open those cards and select their column.",
    );
  }
  await refresh(updated);
}
