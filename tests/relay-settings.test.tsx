// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { RelaySettings } from "../src/features/settings/RelaySettings";
import { defaultRelays } from "../src/utils/preferences";

it("tests the draft relays and applies edits and removals only on Save", async () => {
  const first = "wss://first.example";
  const second = "wss://second.example";
  const edited = "wss://edited.example";
  const testRelay = vi.fn(async (url: string) => {
    if (url === second) throw new Error("Read rejected");
  });
  const onSave = vi.fn();
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const button = (name: string) =>
    [...element.querySelectorAll("button")].find(
      (node) => (node.getAttribute("aria-label") ?? node.textContent) === name,
    )!;
  const click = (name: string) => act(async () => button(name).click());
  try {
    await act(async () => root.render(
      <RelaySettings relays={[first, second]} hint="" connections={new Map()} testRelay={testRelay} onSave={onSave} />,
    ));
    await click("Test " + first);
    expect(testRelay).toHaveBeenCalledExactlyOnceWith(first);
    expect(element.querySelector(".relay-dot.success")).not.toBeNull();
    expect(element.querySelector(".sr-only[role='status']")?.textContent)
      .toBe("Read succeeded");

    await click("Edit " + first);
    const input = element.querySelector<HTMLInputElement>(".relay-edit input")!;
    expect(input.form?.textContent?.trim()).toBe("");
    expect(button("Apply relay edit").querySelector("svg")).not.toBeNull();
    expect(button("Cancel relay edit").querySelector("svg")).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!
        .set!.call(input, edited + "/");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () =>
      input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
    );
    expect(element.textContent).toContain(edited);
    expect(element.textContent).not.toContain(first);

    await click("Test all connections");
    expect(testRelay.mock.calls).toEqual([[first], [edited], [second]]);
    expect(element.querySelector(".relay-dot.danger")).not.toBeNull();
    expect(element.textContent).toContain("Some relays could not complete a read.");
    await click("Remove " + second);
    expect(button("Remove " + edited).disabled).toBe(true);
    expect(onSave).not.toHaveBeenCalled();
    await click("Save");
    expect(onSave).toHaveBeenLastCalledWith([edited]);

    await click("Reset to defaults");
    expect(onSave).toHaveBeenCalledOnce();
    await click("Save");
    expect(onSave).toHaveBeenLastCalledWith(defaultRelays);
  } finally {
    await act(async () => root.unmount());
    element.remove();
    vi.unstubAllGlobals();
  }
});
