export type RememberedMethod = "ncryptsec" | "nip46";

export interface SessionVault {
  read(
    pubkey: string,
    method: RememberedMethod,
  ): Promise<Uint8Array<ArrayBuffer> | null>;
  write(
    pubkey: string,
    method: RememberedMethod,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<void>;
  remove(pubkey: string): Promise<void>;
}

type SealedSession = {
  key: CryptoKey;
  iv: Uint8Array<ArrayBuffer>;
  ciphertext: ArrayBuffer;
};
const storeName = "sessions";

async function inVault<T>(
  mode: IDBTransactionMode,
  request: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("kanban:auth", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(storeName);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const result = request(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(result.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

function encryptionParams(
  pubkey: string,
  method: RememberedMethod,
  iv: Uint8Array<ArrayBuffer>,
): AesGcmParams {
  return {
    name: "AES-GCM",
    iv,
    additionalData: new TextEncoder().encode(`kanban:auth:1:${method}:${pubkey}`),
  };
}

export const browserSessionVault: SessionVault = {
  async read(pubkey, method) {
    const record: SealedSession | undefined = await inVault("readonly", (s) =>
      s.get(pubkey),
    );
    if (!record) return null;
    const plaintext = await crypto.subtle.decrypt(
      encryptionParams(pubkey, method, record.iv),
      record.key,
      record.ciphertext,
    );
    return new Uint8Array(plaintext);
  },
  async write(pubkey, method, bytes) {
    if (typeof indexedDB === "undefined" || !globalThis.crypto?.subtle)
      throw new Error("Session storage is unavailable.");
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
      encryptionParams(pubkey, method, iv),
      key,
      bytes,
    );
    await inVault("readwrite", (s) =>
      s.put({ key, iv, ciphertext } satisfies SealedSession, pubkey),
    );
  },
  async remove(pubkey) {
    await inVault("readwrite", (s) => s.delete(pubkey));
  },
};
