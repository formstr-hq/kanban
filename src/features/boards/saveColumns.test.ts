import { describe, expect, it, vi } from "vitest";
import { samples } from "../dashboard/examples";
import { saveBoardSettings } from "./saveColumns";

const { board, cards } = samples[0];
const renamed = board.columns.map((column) =>
  column.id === "backlog" ? { ...column, name: "Ideas" } : column,
);
const draft = {
  title: board.title,
  description: board.description,
  columns: renamed,
};
const saved = { ...board, ...draft };

function setup() {
  return {
    fetchCards: vi.fn().mockResolvedValue(cards),
    updateBoard: vi.fn().mockResolvedValue(saved),
    updateCard: vi.fn().mockResolvedValue(cards[0]),
    refresh: vi.fn().mockResolvedValue(undefined),
  };
}

describe("saving column settings", () => {
  it("preserves public card ids and ranks when a column is renamed", async () => {
    const sdk = setup();
    await saveBoardSettings(sdk, board, draft, sdk.refresh);
    expect(sdk.fetchCards).toHaveBeenCalledWith(board);
    const affected = cards.filter((card) => card.status === "Backlog");
    expect(sdk.updateCard).toHaveBeenCalledTimes(affected.length);
    for (const card of affected)
      expect(sdk.updateCard).toHaveBeenCalledWith(saved, card, {
        status: "Ideas",
      });
    expect(sdk.refresh).toHaveBeenCalledWith(saved);
  });

  it("uses stable private column identifiers without rewriting encrypted cards", async () => {
    const sdk = setup();
    await saveBoardSettings(
      sdk,
      { ...board, isPrivate: true },
      draft,
      sdk.refresh,
    );
    expect(sdk.updateBoard).toHaveBeenCalledTimes(1);
    expect(sdk.fetchCards).not.toHaveBeenCalled();
    expect(sdk.updateCard).not.toHaveBeenCalled();
  });

  it("rejects deletion if another member has added a card in the meantime", async () => {
    const sdk = setup();
    const withoutBacklog = {
      ...draft,
      columns: renamed.filter((column) => column.id !== "backlog"),
    };
    await expect(
      saveBoardSettings(sdk, board, withoutBacklog, sdk.refresh),
    ).rejects.toThrow("Move the cards");
    expect(sdk.updateBoard).not.toHaveBeenCalled();
  });

  it("reloads the committed board after a partial multi-event rename", async () => {
    const sdk = setup();
    sdk.updateCard.mockRejectedValue(new Error("Offline"));
    await expect(
      saveBoardSettings(sdk, board, draft, sdk.refresh),
    ).rejects.toThrow("board was saved");
    expect(sdk.refresh).toHaveBeenCalledWith(saved);
  });
});
