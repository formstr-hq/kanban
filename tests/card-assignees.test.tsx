// @vitest-environment jsdom
import { KanbanSDK } from "@formstr/kanban-sdk";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { CardDrawer } from "../src/features/boards/CardDrawer";
import { samples } from "../src/features/dashboard/examples";

it("saves members selected in a drawer and individually entered attachment links", async () => {
  const editor = "2".repeat(64);
  const viewer = "3".repeat(64);
  const board = {
    ...samples[0].board,
    isPrivate: true,
    maintainers: [editor],
    members: [viewer],
  };
  const sdk = new KanbanSDK();
  const onClose = vi.fn();
  const create = vi.spyOn(sdk, "createCard").mockResolvedValue(samples[0].cards[0]);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const dialog = HTMLDialogElement.prototype;
  const descriptors = ["showModal", "close"].map((name) => ({
    name,
    original: Object.getOwnPropertyDescriptor(dialog, name),
  }));
  for (const { name } of descriptors)
    Object.defineProperty(dialog, name, { configurable: true, value: vi.fn() });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  const button = (name: string) =>
    [...host.querySelectorAll("button")].find((node) => node.textContent === name)!;
  const click = async (name: string) => act(async () => button(name).click());
  const members = () => host.querySelectorAll<HTMLInputElement>(".kb-assignee-options input");
  try {
    await act(async () => {
      root.render(
        <CardDrawer
          board={board}
          cards={[]}
          sdk={sdk}
          pubkey={board.pubkey}
          initialStatus={board.columns[0].id}
          revision={0}
          onClose={onClose}
          onRefresh={async () => {}}
        />,
      );
    });
    const cardDialog = host.querySelector<HTMLDialogElement>(".kb-card-dialog")!;
    vi.spyOn(cardDialog, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 100, 400, 400));
    const dialogClick = (start: number, end: number) => act(async () => {
      cardDialog.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: start, clientY: start }));
      cardDialog.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: end, clientY: end }));
    });
    await dialogClick(200, 200);
    await dialogClick(200, 20);
    expect(onClose).not.toHaveBeenCalled();
    await dialogClick(20, 20);
    expect(onClose).toHaveBeenCalledOnce();
    onClose.mockClear();

    await click("Add assignees");
    expect(members()).toHaveLength(3);
    await act(async () => members()[1].click());
    await click("Cancel");
    expect(host.querySelector(".kb-assignee-chips")).toBeNull();

    await click("Add assignees");
    await act(async () => {
      members()[1].click();
      members()[2].click();
    });
    await click("Done");
    expect(host.querySelectorAll(".kb-assignee-chips li")).toHaveLength(2);
    expect(create).not.toHaveBeenCalled();

    const title = host.querySelector("input.kb-title-input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!
        .set!.call(title, "Review the plan");
      title.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await click("Add link");
    await click("Add link");
    await click("Add link");
    expect(host.querySelectorAll(".kb-attachment-row")).toHaveLength(3);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Attachment link 3");
    const links = host.querySelectorAll<HTMLInputElement>(".kb-attachment-row input");
    const setInput = (input: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!
        .set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    await act(async () => {
      setInput(links[0], "https://example.org/plan");
      setInput(links[1], "https://example.org/remove");
      setInput(links[2], "not a link");
    });
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label="Remove attachment link 2"]')!.click(),
    );
    expect(host.querySelectorAll(".kb-attachment-row")).toHaveLength(2);
    expect(links[2].getAttribute("aria-label")).toBe("Attachment link 2");
    await click("Create card");
    expect(create).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("HTTP or HTTPS");

    await act(async () => setInput(links[2], "http://example.org/notes"));
    await click("Create card");
    expect(create).toHaveBeenCalledExactlyOnceWith(
      board,
      expect.objectContaining({
        title: "Review the plan",
        assignees: [editor, viewer],
        attachments: ["https://example.org/plan", "http://example.org/notes"],
      }),
    );
  } finally {
    await act(async () => root.unmount());
    for (const { name, original } of descriptors) {
      if (original) Object.defineProperty(dialog, name, original);
      else Reflect.deleteProperty(dialog, name);
    }
    host.remove();
    vi.unstubAllGlobals();
  }
});
