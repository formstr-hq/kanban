import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { KanbanSDK, type KanbanBoard } from "@formstr/kanban-sdk";
import { describe, expect, it } from "vitest";
import { samples } from "../dashboard/examples";
import { BoardView } from "./BoardView";

const sample = samples[0];
const sdk = new KanbanSDK();
const card = {
  ...sample.cards[0],
  attachments: [
    "data:text/plain,private",
    "https://assets.example.org/file.pdf",
  ],
};

function render(board: KanbanBoard, pubkey: string | null, path: string) {
  const view = (
    <BoardView
      board={board}
      cards={[card]}
      pubkey={pubkey}
      sdk={sdk}
      onRefresh={async () => {}}
      revision={0}
    />
  );
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/boards/:boardId" element={view} />
        <Route path="/boards/:boardId/cards/:cardId" element={view} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("board routes and permissions", () => {
  it("opens a read-only card from a direct URL and renders safe attachment references", () => {
    const html = render(sample.board, null, "/boards/example/cards/" + card.id);
    expect(html).toContain("Card details");
    expect(html).toContain("<fieldset disabled");
    expect(html).toContain('href="https://assets.example.org/file.pdf"');
    expect(html).not.toContain('href="data:');
    expect(html).not.toContain("Delete card");
    expect(html).not.toContain("Save changes");
  });

  it("offers the owner card and board changes", () => {
    const html = render(sample.board, sample.board.pubkey, "/boards/example");
    expect(html).toContain('aria-label="Board settings"');
    expect(html).toContain('aria-label="Add card to Backlog"');
  });

  it("offers a private viewer the encrypted comment composer while keeping the card read-only", () => {
    const viewer = "c".repeat(64);
    const html = render(
      { ...sample.board, isPrivate: true, members: [viewer] },
      viewer,
      "/boards/example/cards/" + card.id,
    );
    expect(html).toContain("Write a comment");
    expect(html).not.toContain("Save changes");
    expect(html).not.toContain('aria-label="Board settings"');
  });

  it("reports an unavailable card directly", () => {
    expect(
      render(sample.board, null, "/boards/example/cards/missing"),
    ).toContain("This card is unavailable");
  });
});
