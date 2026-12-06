import { once } from "node:events";
import { expect, it, vi } from "vitest";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip44,
  SimplePool,
  verifyEvent,
  type EventTemplate,
} from "nostr-tools";
import { AuthSession } from "../src/features/auth/session";
import { testSessionVault } from "./helpers/sessionVault";
import { TestRelay } from "./helpers/TestRelay";

it("restores a NIP-46 signer after refresh without persisting the pairing secret or URI", async () => {
  const relay = new TestRelay();
  await once(relay.server, "listening");
  const peer = new SimplePool();
  const records = new Map<string, string>();
  const backend = {
    get: (key: string) => records.get(key) ?? null,
    set: (key: string, value: string) => {
      records.set(key, value);
    },
    remove: (key: string) => {
      records.delete(key);
    },
  };
  const vault = testSessionVault();
  const session = new AuthSession(backend, vault);
  const remote = generateSecretKey();
  const remotePubkey = getPublicKey(remote);
  const user = generateSecretKey();
  const pubkey = getPublicKey(user);
  const relays = [relay.url];
  const timestamp = () => Math.floor(Date.now() / 1000);
  const send = (client: string, response: { id?: string; result: string }) => {
    const content = nip44.v2.encrypt(
      JSON.stringify(response),
      nip44.v2.utils.getConversationKey(remote, client),
    );
    const event = finalizeEvent(
      { kind: 24133, created_at: timestamp(), tags: [["p", client]], content },
      remote,
    );
    return Promise.all(peer.publish(relays, event));
  };

  vi.stubGlobal("location", new URL("http://localhost"));
  const control = new AbortController();
  const timeout = setTimeout(() => control.abort(), 8_000);
  try {
    await new Promise<void>((resolve) => {
      peer.subscribeMany(
        relays,
        { kinds: [24133], "#p": [remotePubkey] },
        {
          oneose: resolve,
          onevent(request) {
            const raw = nip44.v2.decrypt(
              request.content,
              nip44.v2.utils.getConversationKey(remote, request.pubkey),
            );
            const { id, method, params } = JSON.parse(raw);
            if (method === "get_public_key")
              void send(request.pubkey, { id, result: pubkey });
            if (method === "sign_event") {
              const template = JSON.parse(params[0]) as EventTemplate;
              void send(request.pubkey, {
                id,
                result: JSON.stringify(finalizeEvent(template, user)),
              });
            }
          },
        },
      );
    });
    let pairingSecret = "";
    await session.pair({
      relays,
      signal: control.signal,
      onUri(uri) {
        const parsed = new URL(uri);
        pairingSecret = parsed.searchParams.get("secret")!;
        void send(parsed.hostname, { result: pairingSecret });
      },
    });
    expect(pairingSecret).toMatch(/^[a-f0-9-]{36}$/);
    expect(session.snapshot().account?.pubkey).toBe(pubkey);
    const signed = await session
      .snapshot()
      .signer!.signEvent({
        kind: 30301,
        tags: [["d", "new-board"]],
        content: "Project",
        created_at: timestamp(),
      });
    expect(verifyEvent(signed)).toBe(true);
    expect(signed.pubkey).toBe(pubkey);
    expect(records.get("accounts")).toBe(
      JSON.stringify([session.snapshot().account]),
    );
    expect(records.get("accounts")).not.toContain(pairingSecret);
    const remoteSession = new TextDecoder().decode(
      (await vault.read(pubkey, "nip46"))!,
    );
    expect(remoteSession).not.toContain(pairingSecret);
    expect(remoteSession).not.toContain("nostrconnect:");
    const refreshed = new AuthSession(backend, vault);
    try {
      await refreshed.restore();
      expect(refreshed.snapshot().account?.pubkey).toBe(pubkey);
      const afterRefresh = await refreshed
        .snapshot()
        .signer!.signEvent({
          kind: 30301,
          tags: [["d", "restored-board"]],
          content: "Restored Project",
          created_at: timestamp(),
        });
      expect(verifyEvent(afterRefresh)).toBe(true);
      expect(afterRefresh.pubkey).toBe(pubkey);
    } finally {
      await refreshed.logout();
    }
    expect(await vault.read(pubkey, "nip46")).toBeNull();
  } finally {
    clearTimeout(timeout);
    control.abort();
    await session.logout();
    peer.destroy();
    await relay.close();
    vi.unstubAllGlobals();
  }
}, 12_000);
