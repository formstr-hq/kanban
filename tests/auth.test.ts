import { afterEach, describe, expect, it, vi } from "vitest";
import { type StorageAdapter, LocalSigner } from "@formstr/signer";
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip19,
  verifyEvent,
} from "nostr-tools";
import { encrypt } from "nostr-tools/nip49";
import {
  AuthSession,
  boundSigner,
  persistedAccounts,
} from "../src/features/auth/session";
import { encryptedImport } from "../src/features/auth/keys";
import { readProfile } from "../src/features/auth/useProfile";
import { testSessionVault } from "./helpers/sessionVault";

function memory() {
  const data = new Map<string, string>();
  const storage: StorageAdapter = {
    get: (k) => data.get(k) ?? null,
    set: (k, v) => {
      data.set(k, v);
    },
    remove: (k) => {
      data.delete(k);
    },
  };
  return { data, storage };
}
const template = {
  kind: 30301,
  created_at: 12,
  tags: [["d", "board"]],
  content: "Board",
};
function extension() {
  const key = generateSecretKey();
  const signer = new LocalSigner(key);
  const provider = {
    getPublicKey: () => signer.getPublicKey(),
    signEvent: (e: typeof template) => signer.signEvent(e),
  };
  vi.stubGlobal("nostr", provider);
  return { provider, pubkey: getPublicKey(key) };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Formstr signer sessions", () => {
  it("uses a fresh signer after reload, detects an external account switch and clears on logout", async () => {
    const { storage, data } = memory();
    const first = extension();
    const session = new AuthSession(storage);
    await session.change((manager) => manager.loginWithExtension());
    expect(session.snapshot().account?.pubkey).toBe(first.pubkey);
    const restored = new AuthSession(storage);
    expect(restored.snapshot().signer).toBeNull();
    await restored.restore();
    const saved = restored.snapshot().signer!;
    expect(verifyEvent(await saved.signEvent(template))).toBe(true);
    const second = extension();
    await expect(saved.signEvent(template)).rejects.toThrow(/same account/);
    await restored.change((manager) => manager.loginWithExtension());
    expect(restored.snapshot().accounts).toHaveLength(2);
    await expect(saved.getPublicKey()).rejects.toThrow(
      /active account changed/,
    );
    vi.stubGlobal("nostr", first.provider);
    await restored.switchAccount(first.pubkey);
    expect(await restored.snapshot().signer!.getPublicKey()).toBe(first.pubkey);
    await restored.logout();
    expect(restored.snapshot().account).toBeNull();
    expect(data.get("accounts")).toContain(second.pubkey);
    expect(data.get("accounts")).not.toContain(first.pubkey);
    expect(data.has("active-pubkey")).toBe(false);
  });

  it("allows passphrase unlock for a local account saved before session persistence", async () => {
    const { storage, data } = memory();
    const secret = generateSecretKey();
    const pubkey = getPublicKey(secret);
    const passphrase = "local isolated test passphrase";
    const nsec = nip19.nsecEncode(secret);
    const encrypted = encryptedImport(nsec, passphrase);
    const session = new AuthSession(storage);
    await session.change((manager) =>
      manager.loginWithNcryptsec(encrypted, passphrase),
    );
    expect(session.snapshot().account?.pubkey).toBe(pubkey);
    expect(data.get("accounts")).toContain(encrypted);
    expect(data.get("accounts")).not.toContain(nsec);
    expect(data.get("accounts")).not.toContain(passphrase);
    expect(JSON.stringify(session.snapshot())).not.toContain(encrypted);
    const restored = new AuthSession(storage);
    await restored.restore();
    expect(restored.snapshot().signer).toBeNull();
    await expect(
      restored.change((manager) =>
        manager.loginWithNcryptsec(encrypted, "wrong"),
      ),
    ).rejects.toThrow();
    expect(restored.snapshot().signer).toBeNull();
    await restored.loginWithLocalKey(passphrase, {
      ncryptsec: encrypted,
      expectedPubkey: pubkey,
    });
    expect(
      verifyEvent(await restored.snapshot().signer!.signEvent(template)),
    ).toBe(true);
    await restored.logout();
  });

  it("restores a local signer on refresh and account switch, then forgets it on sign-out", async () => {
    const { storage, data } = memory();
    const vault = testSessionVault();
    const session = new AuthSession(storage, vault);
    const passphrase = "generated session test passphrase";
    const encrypted = await session.loginWithLocalKey(passphrase, {});
    const localPubkey = session.snapshot().account!.pubkey;
    const savedRecord = data.get("accounts")!;
    expect(savedRecord).toContain(encrypted);
    expect(savedRecord).not.toContain(passphrase);
    expect(savedRecord).not.toContain("nsec1");

    const refreshed = new AuthSession(storage, vault);
    expect(refreshed.snapshot().restoring).toBe(true);
    const restore = refreshed.restore();
    expect(refreshed.restore()).toBe(restore);
    await restore;
    expect(refreshed.snapshot().restoring).toBe(false);
    const event = await refreshed.snapshot().signer!.signEvent(template);
    expect(event.pubkey).toBe(localPubkey);
    expect(verifyEvent(event)).toBe(true);

    extension();
    await refreshed.change((manager) => manager.loginWithExtension());
    await refreshed.switchAccount(localPubkey);
    expect(await refreshed.snapshot().signer!.getPublicKey()).toBe(localPubkey);
    await refreshed.logout();
    expect(await vault.read(localPubkey, "ncryptsec")).toBeNull();
    const signedOut = new AuthSession(storage, vault);
    await signedOut.restore();
    expect(signedOut.snapshot().signer).toBeNull();
    expect(signedOut.snapshot().accounts.map((a) => a.pubkey)).not.toContain(
      localPubkey,
    );
    await session.logout();
  });

  it("waits for a late browser extension to reconnect to the saved identity", async () => {
    const { storage } = memory();
    const { provider, pubkey } = extension();
    const session = new AuthSession(storage, testSessionVault());
    await session.change((manager) => manager.loginWithExtension());
    vi.stubGlobal("nostr", undefined);
    const refreshed = new AuthSession(storage);
    const restoring = refreshed.restore();
    expect(refreshed.snapshot()).toMatchObject({ restoring: true, signer: null });
    vi.stubGlobal("nostr", provider);
    await restoring;
    expect(await refreshed.snapshot().signer!.getPublicKey()).toBe(pubkey);
  });

  it("allows a legacy NIP-49 import with its original passphrase", async () => {
    const ciphertext = encrypt(generateSecretKey(), "pw", 10);
    expect(encryptedImport(ciphertext, "pw")).toBe(ciphertext);
    expect(() => encryptedImport("f".repeat(64), "pw")).toThrow(
      /12 characters/,
    );
    expect(() =>
      encryptedImport("0".repeat(63) + "z", "long passphrase here"),
    ).toThrow();
  });

  it("drops bunker session secrets, URIs and unknown record fields on persistence and hydration", () => {
    const pubkey = getPublicKey(generateSecretKey());
    const records = JSON.stringify([
      {
        pubkey,
        method: "nip46",
        npub: "untrusted",
        nip46: { uri: "secret URI", clientSecretKey: "secret key" },
        unrelated: "untrusted",
      },
    ]);
    expect(persistedAccounts(records)).toEqual([
      { pubkey, npub: nip19.npubEncode(pubkey), method: "nip46" },
    ]);
    expect(persistedAccounts("invalid")).toEqual([]);
    expect(
      persistedAccounts(
        JSON.stringify([
          {
            pubkey,
            method: "ncryptsec",
            ncryptsec: nip19.nsecEncode(generateSecretKey()),
          },
        ]),
      ),
    ).toEqual([]);
    expect(persistedAccounts("[{},null]")).toEqual([]);
  });

  it("keeps the last account after a cancelled or failed delayed login", async () => {
    const session = new AuthSession(memory().storage);
    const original = extension();
    await session.change((manager) => manager.loginWithExtension());
    const abort = new AbortController();
    let complete!: () => void;
    const gate = new Promise<void>((resolve) => {
      complete = resolve;
    });
    const late = session.change(async (manager) => {
      await gate;
      await manager.loginWithExtension();
    }, abort.signal);
    abort.abort();
    await expect(late).rejects.toThrow(/cancelled/);
    extension();
    complete();
    await Promise.resolve();
    await expect(
      session.change(async () => {
        throw new Error("denied");
      }),
    ).rejects.toThrow("denied");
    expect(session.snapshot().account?.pubkey).toBe(original.pubkey);
    expect(session.snapshot().accounts).toHaveLength(1);
  });

  it("rejects a template altered by an external signer, invalid signatures and stale signers", async () => {
    const key = generateSecretKey();
    const raw = new LocalSigner(key);
    const signed = finalizeEvent(template, key);
    const session = boundSigner(raw, getPublicKey(key), () => true);
    vi.spyOn(raw, "signEvent")
      .mockImplementationOnce(async (input) => {
        input.tags[0][1] = "changed-board";
        return finalizeEvent(input, key);
      })
      .mockResolvedValueOnce({ ...signed, sig: "0".repeat(128) });
    await expect(session.signEvent(template)).rejects.toThrow(
      /invalid or changed/,
    );
    await expect(session.signEvent(template)).rejects.toThrow(
      /invalid or changed/,
    );
    expect(template.tags[0][1]).toBe("board");
    const loggedOut = boundSigner(raw, getPublicKey(key), () => false);
    await expect(
      loggedOut.nip44Encrypt(getPublicKey(key), "private"),
    ).rejects.toThrow(/active account/);
  });
});

describe("Nostr profile display", () => {
  it("accepts only signed kind-0 metadata for the requested identity", () => {
    const key = generateSecretKey();
    const pubkey = getPublicKey(key);
    const event = finalizeEvent(
      {
        kind: 0,
        created_at: 1,
        tags: [],
        content: JSON.stringify({
          name: "Alice",
          display_name: "Ada",
          about: "Builds boards",
          picture: "https://tracker.invalid/1",
        }),
      },
      key,
    );
    expect(readProfile(event, pubkey)).toEqual({
      name: "Ada",
      username: "Alice",
      about: "Builds boards",
      picture: "https://tracker.invalid/1",
      banner: undefined,
      website: undefined,
      nip05: "",
    });
    expect(readProfile(event, getPublicKey(generateSecretKey()))).toBeNull();
    expect(readProfile({ ...event, kind: 1 }, pubkey)).toBeNull();
    expect(readProfile({ ...event, sig: "unverified" }, pubkey)).toBeNull();
  });
});
