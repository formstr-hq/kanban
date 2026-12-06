// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import type { DragEndEvent } from "@dnd-kit/core";
import { KanbanSDK, type KanbanCard } from "@formstr/kanban-sdk";
import { BoardView } from "../src/features/boards/BoardView";
import { samples } from "../src/features/dashboard/examples";

const dnd = vi.hoisted(() => ({
  drop: undefined as undefined | ((event: DragEndEvent) => void),
}));
vi.mock("@dnd-kit/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@dnd-kit/core")>()),
  DndContext: ({
    children,
    onDragEnd,
  }: {
    children: ReactNode;
    onDragEnd(event: DragEndEvent): void;
  }) => {
    dnd.drop = onDragEnd;
    return children;
  },
}));

it.each(["acknowledged", "rejected"])(
  "moves the card before the relay write is %s",
  async (outcome) => {
    const { board, cards } = samples[0];
    const original = cards[0];
    const sdk = new KanbanSDK();
    let acknowledge!: (card: KanbanCard) => void;
    let reject!: (error: Error) => void;
    const operation = new Promise<KanbanCard>((resolve, fail) => {
      acknowledge = resolve;
      reject = fail;
    });
    vi.spyOn(sdk, "moveCard").mockReturnValue(operation);
    const refresh = vi.fn(async () => {});
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <BoardView
              board={board}
              cards={cards}
              pubkey={board.pubkey}
              sdk={sdk}
              revision={1}
              onRefresh={refresh}
            />
          </MemoryRouter>,
        ),
      );
      await act(async () =>
        dnd.drop?.({
          active: { id: "card:" + original.id, rect: { current: {} } },
          over: { id: "column:done", rect: {} },
        } as DragEndEvent),
      );
      expect(host.querySelector('[aria-label="Done"]')?.textContent).toContain(
        original.title,
      );
      expect(host.textContent).toContain("Saving move…");
      expect(refresh).not.toHaveBeenCalled();

      await act(async () => {
        if (outcome === "acknowledged")
          acknowledge({ ...original, status: "Done", eventId: "saved" });
        else reject(new Error("Relay rejected the move"));
      });

      expect(refresh).toHaveBeenCalledOnce();
      expect(host.textContent).not.toContain("Saving move…");
      expect(host.textContent?.includes("Move published")).toBe(outcome === "acknowledged");
      const column = outcome === "acknowledged" ? "Done" : "Backlog";
      expect(
        host.querySelector(`[aria-label="${column}"]`)?.textContent,
      ).toContain(original.title);
      if (outcome === "rejected")
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(
          "Relay rejected",
        );
    } finally {
      await act(async () => root.unmount());
      host.remove();
      sdk.dispose();
      vi.unstubAllGlobals();
    }
  },
);
