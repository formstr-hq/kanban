// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { generateSecretKey, getPublicKey } from "nostr-tools";
import { AuthProvider, LoginPage } from "../src/features/auth";

let root: Root;
let element: HTMLDivElement;
let done: ReturnType<typeof vi.fn<() => void>>;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  element = document.createElement("div");
  document.body.append(element);
  root = createRoot(element);
  done = vi.fn();
  await act(async () => {
    root.render(
      <AuthProvider>
        <LoginPage relays={[]} onSuccess={done} />
      </AuthProvider>,
    );
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function button(text: string) {
  const found = Array.from(element.querySelectorAll("button")).find(
    (item) => item.textContent === text,
  );
  if (!found) throw new Error("Missing button " + text);
  return found;
}
async function submit() {
  await act(async () => {
    element
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

it("connects a browser extension from the login screen", async () => {
  const pubkey = getPublicKey(generateSecretKey());
  vi.stubGlobal("nostr", { getPublicKey: vi.fn(async () => pubkey) });
  await submit();
  expect(done).toHaveBeenCalledOnce();
  expect(localStorage.getItem("kanban:auth:active-pubkey")).toBe(pubkey);
});

it("keeps login available after extension denial and suppresses arbitrary signer error text", async () => {
  vi.stubGlobal("nostr", {
    getPublicKey: async () => {
      throw new Error("sensitive diagnostic");
    },
  });
  await submit();
  expect(element.querySelector("[role=alert]")?.textContent).toContain(
    "extension",
  );
  expect(element.textContent).not.toContain("sensitive diagnostic");
  expect(done).not.toHaveBeenCalled();
  expect(button("Connect account").disabled).toBe(false);
});

it("creates a local identity and waits for encrypted recovery-key acknowledgement", async () => {
  await act(async () => button("Create an account").click());
  element.querySelector<HTMLInputElement>("[name=password]")!.value =
    "a long test-only passphrase";
  element.querySelector<HTMLInputElement>("[name=confirm]")!.value =
    "a long test-only passphrase";
  await submit();
  const key = element.querySelector("textarea")?.value;
  expect(key).toMatch(/^ncryptsec1/);
  expect(done).not.toHaveBeenCalled();
  expect(localStorage.getItem("kanban:auth:accounts")).not.toContain(
    "a long test-only passphrase",
  );
  await act(async () => button("I’ve saved my key").click());
  expect(done).toHaveBeenCalledOnce();
});
