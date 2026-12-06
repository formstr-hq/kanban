// @vitest-environment jsdom
import type { KanbanBoard } from "@formstr/kanban-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { Dashboard } from "../src/features/dashboard/Dashboard";
import { samples } from "../src/features/dashboard/examples";

it("requires confirmation and offers board deletion only to the owner", async () => {
  const owned = samples[0].board;
  const shared = samples[1].board;
  const deleteBoard = vi
    .fn<(board: KanbanBoard) => Promise<void>>()
    .mockRejectedValueOnce(new Error("Relay unavailable"))
    .mockResolvedValueOnce(undefined);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const dialog = HTMLDialogElement.prototype;
  const showModal = Object.getOwnPropertyDescriptor(dialog, "showModal");
  const close = Object.getOwnPropertyDescriptor(dialog, "close");
  Object.defineProperties(dialog, {
    showModal: { configurable: true, value: vi.fn() },
    close: { configurable: true, value: vi.fn() },
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  function button(label: string) {
    return [...host.querySelectorAll("button")].find(
      (node) => (node.getAttribute("aria-label") ?? node.textContent) === label,
    )!;
  }
  const click = async (label: string) => act(async () => button(label).click());

  try {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <Dashboard
            boards={[owned, shared]}
            recent={[]}
            pubkey={owned.pubkey}
            view="overview"
            loading={false}
            connect={() => {}}
            create={() => {}}
            deleteBoard={deleteBoard}
          />
        </MemoryRouter>,
      );
    });
    const label = `Delete board: ${owned.title}`;
    expect(button(`Delete board: ${shared.title}`)).toBeUndefined();
    expect(button(label).closest("a")).toBeNull();

    await click(label);
    await click("Keep board");
    expect(host.querySelector("dialog")).toBeNull();
    expect(deleteBoard).not.toHaveBeenCalled();

    await click(label);
    await click("Confirm deletion");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Relay unavailable");
    await click("Confirm deletion");
    expect(deleteBoard.mock.calls).toEqual([[owned], [owned]]);
    expect(host.querySelector("dialog")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    elementCleanup("showModal", showModal);
    elementCleanup("close", close);
    host.remove();
    vi.unstubAllGlobals();
  }

  function elementCleanup(key: string, descriptor?: PropertyDescriptor) {
    if (descriptor) Object.defineProperty(dialog, key, descriptor);
    else Reflect.deleteProperty(dialog, key);
  }
});
