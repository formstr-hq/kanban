import { encryptSecretKey, hexToBytes } from "@formstr/signer";
import { nip19 } from "nostr-tools";

/** Match Super App imports; only the resulting NIP-49 ciphertext may reach storage. */
export function encryptedImport(input: string, password: string) {
  const key = input.trim();
  if (key.startsWith("ncryptsec1")) return key;
  if (password.length < 12)
    throw new Error(
      "Use a passphrase of at least 12 characters to protect this key.",
    );
  let secret: Uint8Array;
  if (key.startsWith("nsec1")) {
    const decoded = nip19.decode(key);
    if (decoded.type !== "nsec") throw new Error("Invalid secret key.");
    secret = decoded.data;
  } else if (/^[a-fA-F0-9]{64}$/.test(key)) {
    secret = hexToBytes(key);
  } else {
    throw new Error("Enter an ncryptsec, nsec or 64-character hex key.");
  }
  try {
    return encryptSecretKey(secret, password);
  } finally {
    secret.fill(0);
  }
}
