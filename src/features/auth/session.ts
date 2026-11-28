import {
  bytesToHex,
  createSigner,
  getWindowNostr,
  initiateNostrConnect,
  localStorageAdapter,
  type ActiveSigner,
  type Signer,
  type StorageAdapter,
  type StoredAccount,
  type NostrConnectOptions,
} from "@formstr/signer";
import {
  getEventHash,
  nip19,
  SimplePool,
  verifyEvent,
  type Event,
} from "nostr-tools";

export type Account = Pick<StoredAccount, "pubkey" | "npub" | "method">;
const validPubkey = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const methods = new Set(["extension", "nip46", "ncryptsec", "nip55-web"]);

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
  private pool: SimplePool | null = null;
  private generation = 0;
  private listeners = new Set<() => void>();
  private value: Snapshot;

  constructor(
    private readonly storage: StorageAdapter = localStorageAdapter(
      "kanban:auth:",
    ),
  ) {
    this.manager = this.newManager(
      persistedAccounts(storage.get("accounts")),
      storage.get("active-pubkey"),
    );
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
    const raw = manager.getActiveSigner();
    const account = manager.getActiveAccount();
    return {
      accounts: manager.listAccounts().map(publicAccount),
      account: account && publicAccount(account),
      signer:
        raw &&
        account &&
        boundSigner(
          raw,
          account.pubkey,
          () =>
            this.manager === manager && this.manager.getActiveSigner() === raw,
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

  private async unlock(manager: Signer, pool: SimplePool) {
    const account = manager.getActiveAccount();
    if (account?.method === "extension") {
      try {
        if ((await getWindowNostr().getPublicKey()) !== account.pubkey) return;
      } catch {
        return;
      }
    }
    await manager.unlock({ pool });
  }

  async restore() {
    const { account, signer } = this.value;
    if (!account || signer || account.method === "ncryptsec") return;
    await this.change((manager, pool) => this.unlock(manager, pool));
  }

  /** A rejected or abandoned login leaves the previous active account intact. */
  change<T>(
    operation: (manager: Signer, pool: SimplePool) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    return this.transaction(
      (trial) => operation(trial.manager, trial.pool),
      signal,
    );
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
        const others = trial.manager
          .listAccounts()
          .filter((item) => item.pubkey !== pubkey);
        trial.manager = this.newManager([...others, account], pubkey);
        await trial.manager.unlock({ pool: trial.pool });
      } finally {
        await connected.signer.close();
        connected.clientSecretKey.fill(0);
      }
    }, options.signal);
  }

  private async transaction<T>(
    operation: (trial: { manager: Signer; pool: SimplePool }) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const generation = ++this.generation;
    const pool = new SimplePool();
    const trial = {
      manager: this.newManager(
        this.manager.listAccounts(),
        this.value.account?.pubkey ?? null,
      ),
      pool,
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
          await trial.manager.logout();
          throw cancelled();
        }
        return result;
      });
      const result = await Promise.race([pending, interrupted]);
      if (generation !== this.generation || signal?.aborted) throw cancelled();
      const previous = this.manager;
      this.manager = trial.manager;
      this.pool?.destroy();
      this.pool = pool;
      installed = true;
      void previous.logout();
      this.update();
      return result;
    } finally {
      signal?.removeEventListener("abort", abort);
      if (!installed) {
        pool.destroy();
        await trial.manager.logout();
      }
    }
  }

  switchAccount = (pubkey: string) =>
    this.change(async (manager, pool) => {
      await manager.switchAccount(pubkey);
      await this.unlock(manager, pool);
    });

  logout = async () => {
    ++this.generation;
    await this.manager.logout();
    this.pool?.destroy();
    this.pool = null;
    this.update();
  };

  get encryptedKey() {
    return this.manager.getActiveAccount()?.ncryptsec;
  }
  get androidSupport() {
    return this.manager.nip55WebSupport();
  }
}
