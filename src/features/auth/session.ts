import {
  bytesToHex,
  createSigner,
  decryptNcryptsec,
  generateAccount,
  getWindowNostr,
  initiateNostrConnect,
  LocalSigner,
  localStorageAdapter,
  type ActiveSigner,
  type Signer,
  type StorageAdapter,
  type StoredAccount,
  type NostrConnectOptions,
} from "@formstr/signer";
import {
  getEventHash,
  getPublicKey,
  nip19,
  SimplePool,
  verifyEvent,
  type Event,
} from "nostr-tools";
import { parseRelayUrl } from "../../utils/preferences";
import {
  browserSessionVault,
  type RememberedMethod,
  type SessionVault,
} from "./vault";

export type Account = Pick<StoredAccount, "pubkey" | "npub" | "method">;
const validPubkey = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const methods = new Set(["extension", "nip46", "ncryptsec", "nip55-web"]);

async function extensionMatches(pubkey: string, wait: boolean) {
  const deadline = Date.now() + (wait ? 1_200 : 0);
  do {
    let provider: ReturnType<typeof getWindowNostr> | undefined;
    try {
      provider = getWindowNostr();
    } catch {
      if (Date.now() >= deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (provider) {
      try {
        return (await provider.getPublicKey()) === pubkey;
      } catch {
        return false;
      }
    }
  } while (Date.now() < deadline);
  return false;
}

/** The package's NIP-46 records also contain the session secret and bunker URI. */
export function persistedAccounts(raw: string | null): StoredAccount[] {
  try {
    const data: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(data)) return [];
    return data.flatMap((record: Partial<StoredAccount> | null) => {
      if (
        !record ||
        !validPubkey(record.pubkey) ||
        !record.method ||
        !methods.has(record.method)
      )
        return [];
      const account: StoredAccount = {
        pubkey: record.pubkey,
        npub: nip19.npubEncode(record.pubkey),
        method: record.method,
      };
      if (record.method === "ncryptsec") {
        if (
          typeof record.ncryptsec !== "string" ||
          !/^ncryptsec1[023456789acdefghjklmnpqrstuvwxyz]+$/.test(
            record.ncryptsec,
          )
        )
          return [];
        account.ncryptsec = record.ncryptsec;
      }
      return [account];
    });
  } catch {
    return [];
  }
}

export function boundSigner(
  raw: ActiveSigner,
  pubkey: string,
  active: () => boolean,
): ActiveSigner {
  const assertActive = () => {
    if (!active())
      throw new Error("Your active account changed. Open the board again.");
  };
  const identity = async () => {
    assertActive();
    if ((await raw.getPublicKey()) !== pubkey)
      throw new Error(
        "Select the same account in your signer, or switch accounts in Kanban.",
      );
    assertActive();
    return pubkey;
  };
  const crypt =
    (
      method: "nip04Encrypt" | "nip04Decrypt" | "nip44Encrypt" | "nip44Decrypt",
    ) =>
    async (peer: string, content: string) => {
      await identity();
      const value = await raw[method](peer, content);
      await identity();
      return value;
    };
  return {
    getPublicKey: identity,
    async signEvent(template) {
      await identity();
      const expected = getEventHash({ ...template, pubkey });
      // Hardware/extension results cross a trust boundary. Drop any cached verification symbol.
      const signed = await raw.signEvent(structuredClone(template));
      const event: Event = {
        id: signed.id,
        pubkey: signed.pubkey,
        created_at: signed.created_at,
        kind: signed.kind,
        tags: structuredClone(signed.tags),
        content: signed.content,
        sig: signed.sig,
      };
      assertActive();
      if (
        event.pubkey !== pubkey ||
        event.id !== expected ||
        !verifyEvent(event)
      )
        throw new Error("The signer returned an invalid or changed event.");
      return event;
    },
    nip04Encrypt: crypt("nip04Encrypt"),
    nip04Decrypt: crypt("nip04Decrypt"),
    nip44Encrypt: crypt("nip44Encrypt"),
    nip44Decrypt: crypt("nip44Decrypt"),
  };
}

type Snapshot = {
  account: Account | null;
  accounts: Account[];
  signer: ActiveSigner | null;
  restoring: boolean;
};
type LocalSession = {
  signer: LocalSigner;
  key: Uint8Array<ArrayBuffer>;
};
type Trial = {
  manager: Signer;
  pool: SimplePool;
  local: LocalSession | null;
};
const publicAccount = ({ pubkey, npub, method }: StoredAccount): Account => ({
  pubkey,
  npub,
  method,
});

/**
 * A login works in a provisional in-memory manager. Slow signers cannot replace
 * a newer session after navigation, cancellation, account switching or logout.
 */
export class AuthSession {
  private manager: Signer;
  private local: LocalSession | null = null;
  private pool: SimplePool | null = null;
  private generation = 0;
  private listeners = new Set<() => void>();
  private value: Snapshot;
  private restoration?: Promise<void>;
  private restoring: boolean;
  private vaultWrites = Promise.resolve();

  constructor(
    private readonly storage: StorageAdapter = localStorageAdapter(
      "kanban:auth:",
    ),
    private readonly vault: SessionVault = browserSessionVault,
  ) {
    this.manager = this.newManager(
      persistedAccounts(storage.get("accounts")),
      storage.get("active-pubkey"),
    );
    this.restoring = !!this.manager.getActiveAccount();
    this.value = this.read();
  }

  private newManager(accounts: StoredAccount[], active: string | null) {
    const map = new Map([["accounts", JSON.stringify(accounts)]]);
    if (active) map.set("active-pubkey", active);
    return createSigner({
      appName: "Kanban by Formstr",
      appUrl:
        typeof location !== "undefined"
          ? location.origin
          : "https://kanban.formstr.app",
      storage: {
        get: (key) => map.get(key) ?? null,
        set: (key, value) => {
          map.set(key, value);
        },
        remove: (key) => {
          map.delete(key);
        },
      },
    });
  }

  private read(): Snapshot {
    const manager = this.manager;
    const raw = this.local?.signer ?? manager.getActiveSigner();
    const account = manager.getActiveAccount();
    return {
      accounts: manager.listAccounts().map(publicAccount),
      account: account && publicAccount(account),
      restoring: this.restoring,
      signer:
        raw &&
        account &&
        boundSigner(
          raw,
          account.pubkey,
          () =>
            this.manager === manager &&
            (this.local?.signer ?? manager.getActiveSigner()) === raw,
        ),
    };
  }

  private update() {
    const accounts = persistedAccounts(
      JSON.stringify(this.manager.listAccounts()),
    );
    this.storage.set("accounts", JSON.stringify(accounts));
    const active = this.manager.getActiveAccount();
    if (active) this.storage.set("active-pubkey", active.pubkey);
    else this.storage.remove("active-pubkey");
    this.notify();
  }

  private notify() {
    this.value = this.read();
    this.listeners.forEach((fn) => fn());
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.value;

  private setTrialAccount(trial: Trial, account: StoredAccount) {
    const accounts = [...trial.manager.listAccounts()];
    const index = accounts.findIndex((item) => item.pubkey === account.pubkey);
    if (index === -1) accounts.push(account);
    else accounts[index] = account;
    trial.manager = this.newManager(accounts, account.pubkey);
  }

  private async unlock(trial: Trial, waitForExtension = false) {
    const account = trial.manager.getActiveAccount();
    if (!account) return;
    if (
      account.method === "extension" &&
      !(await extensionMatches(account.pubkey, waitForExtension))
    )
      return;
    if (
      account.method === "ncryptsec" ||
      (account.method === "nip46" && !account.nip46)
    ) {
      const credential = await this.vault
        .read(account.pubkey, account.method)
        .catch(() => null);
      if (!credential) return;
      try {
        if (account.method === "ncryptsec") {
          if (getPublicKey(credential) !== account.pubkey) return;
          const key = credential.slice();
          trial.local = { key, signer: new LocalSigner(key) };
          return;
        }
        const remote: Omit<NonNullable<StoredAccount["nip46"]>, "uri"> =
          JSON.parse(new TextDecoder().decode(credential));
        if (
          !validPubkey(remote.clientSecretKey) ||
          !validPubkey(remote.remoteSignerPubkey) ||
          !Array.isArray(remote.relays) ||
          !remote.relays.length
        )
          return;
        this.setTrialAccount(trial, {
          ...account,
          nip46: {
            ...remote,
            relays: remote.relays.map((url) => parseRelayUrl(url).href),
            uri: "",
          },
        });
      } catch {
        return;
      } finally {
        credential.fill(0);
      }
    }
    await trial.manager.unlock({ pool: trial.pool });
  }

  restore(): Promise<void> {
    if (!this.restoring) return Promise.resolve();
    return (this.restoration ??= this.transaction(
      (trial) => this.unlock(trial, true),
      AbortSignal.timeout(8_000),
    )
      .catch(() => {
        // The saved account is still available for interactive sign-in.
      })
      .finally(() => {
        if (this.restoring) {
          this.restoring = false;
          this.notify();
        }
      }));
  }

  /** A rejected or abandoned login leaves the previous active account intact. */
  change<T>(
    operation: (manager: Signer, pool: SimplePool) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    return this.transaction(
      (trial) => operation(trial.manager, trial.pool),
      signal,
      true,
    );
  }

  async loginWithLocalKey(
    passphrase: string,
    options: {
      ncryptsec?: string;
      expectedPubkey?: string;
      signal?: AbortSignal;
    },
  ) {
    if (!passphrase) throw new Error("Passphrase required.");
    const { expectedPubkey, signal } = options;
    const { secretKey, ncryptsec } =
      options.ncryptsec === undefined
        ? generateAccount(passphrase)
        : {
            secretKey: decryptNcryptsec(options.ncryptsec, passphrase),
            ncryptsec: options.ncryptsec,
          };
    try {
      await this.transaction(async (trial) => {
        const pubkey = getPublicKey(secretKey);
        if (expectedPubkey && pubkey !== expectedPubkey)
          throw new Error("The key belongs to a different account.");
        this.setTrialAccount(trial, {
          pubkey,
          npub: nip19.npubEncode(pubkey),
          method: "ncryptsec",
          ncryptsec,
        });
        const key = secretKey.slice();
        trial.local = { key, signer: new LocalSigner(key) };
      }, signal, true);
      return ncryptsec;
    } finally {
      secretKey.fill(0);
    }
  }

  pair(options: NostrConnectOptions) {
    return this.transaction(async (trial) => {
      const pairing = initiateNostrConnect({
        ...options,
        pool: trial.pool,
        secret: crypto.randomUUID(),
        metadata: { name: "Kanban by Formstr", url: location.origin },
      });
      options.onUri(pairing.uri);
      const connected = await pairing.complete;
      try {
        const pubkey = connected.pubkey;
        const account: StoredAccount = {
          pubkey,
          npub: nip19.npubEncode(pubkey),
          method: "nip46",
          nip46: {
            uri: pairing.uri,
            relays: connected.pointer.relays,
            remoteSignerPubkey: connected.pointer.pubkey,
            clientSecretKey: bytesToHex(connected.clientSecretKey),
          },
        };
        this.setTrialAccount(trial, account);
        await trial.manager.unlock({ pool: trial.pool });
      } finally {
        await connected.signer.close();
        connected.clientSecretKey.fill(0);
      }
    }, options.signal, true);
  }

  private queueVaultWrite(write: () => Promise<void>) {
    this.vaultWrites = this.vaultWrites.then(write).catch(() => {
      // A blocked or unavailable browser vault leaves this login session active.
    });
    return this.vaultWrites;
  }

  private remember(trial: Trial) {
    const account = trial.manager.getActiveAccount();
    if (!account) return;
    if (trial.local)
      return this.seal(account.pubkey, "ncryptsec", trial.local.key.slice());
    if (account.method === "nip46" && account.nip46) {
      const { clientSecretKey, remoteSignerPubkey, relays } = account.nip46;
      return this.seal(
        account.pubkey,
        "nip46",
        new TextEncoder().encode(
          JSON.stringify({ clientSecretKey, remoteSignerPubkey, relays }),
        ),
      );
    }
    return this.queueVaultWrite(() => this.vault.remove(account.pubkey));
  }

  private seal(
    pubkey: string,
    method: RememberedMethod,
    bytes: Uint8Array<ArrayBuffer>,
  ) {
    return this.queueVaultWrite(async () => {
      try {
        await this.vault.write(pubkey, method, bytes);
      } finally {
        bytes.fill(0);
      }
    });
  }

  private async transaction<T>(
    operation: (trial: Trial) => Promise<T>,
    signal?: AbortSignal,
    remember = false,
  ): Promise<T> {
    const generation = ++this.generation;
    const pool = new SimplePool();
    const trial: Trial = {
      manager: this.newManager(
        this.manager.listAccounts(),
        this.value.account?.pubkey ?? null,
      ),
      pool,
      local: null,
    };
    const cancelled = () => new DOMException("Sign-in cancelled", "AbortError");
    let rejectAbort: ((reason: unknown) => void) | undefined;
    const interrupted = new Promise<never>((_, reject) => {
      rejectAbort = reject;
    });
    const abort = () => {
      pool.destroy();
      rejectAbort?.(cancelled());
    };
    signal?.addEventListener("abort", abort, { once: true });
    let installed = false;
    try {
      if (signal?.aborted) throw cancelled();
      const pending = operation(trial).then(async (result) => {
        if (signal?.aborted || generation !== this.generation) {
          trial.local?.key.fill(0);
          await trial.manager.logout();
          throw cancelled();
        }
        return result;
      });
      const result = await Promise.race([pending, interrupted]);
      if (generation !== this.generation || signal?.aborted) throw cancelled();
      signal?.removeEventListener("abort", abort);
      const previous = this.manager;
      this.manager = trial.manager;
      this.local?.key.fill(0);
      this.local = trial.local;
      this.pool?.destroy();
      this.pool = pool;
      installed = true;
      void previous.logout();
      const saved = remember ? this.remember(trial) : undefined;
      this.restoring = false;
      this.update();
      await saved;
      if (generation !== this.generation) throw cancelled();
      return result;
    } finally {
      signal?.removeEventListener("abort", abort);
      if (!installed) {
        trial.local?.key.fill(0);
        pool.destroy();
        await trial.manager.logout();
      }
    }
  }

  switchAccount = (pubkey: string) =>
    this.transaction(async (trial) => {
      await trial.manager.switchAccount(pubkey);
      await this.unlock(trial);
    });

  logout = async () => {
    ++this.generation;
    const pubkey = this.manager.getActiveAccount()?.pubkey;
    const removed = pubkey
      ? this.queueVaultWrite(() => this.vault.remove(pubkey))
      : undefined;
    this.local?.key.fill(0);
    this.local = null;
    const loggedOut = this.manager.logout();
    this.pool?.destroy();
    this.pool = null;
    this.restoring = false;
    this.update();
    await Promise.all([loggedOut, removed]);
  };

  get encryptedKey() {
    return this.manager.getActiveAccount()?.ncryptsec;
  }
  get androidSupport() {
    return this.manager.nip55WebSupport();
  }
}
