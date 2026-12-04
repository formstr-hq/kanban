import type {
  RememberedMethod,
  SessionVault,
} from "../../src/features/auth/vault";

export function testSessionVault(): SessionVault {
  const records = new Map<
    string,
    { method: RememberedMethod; bytes: Uint8Array<ArrayBuffer> }
  >();
  return {
    async read(pubkey, method) {
      const record = records.get(pubkey);
      return record?.method === method ? record.bytes.slice() : null;
    },
    async write(pubkey, method, bytes) {
      records.set(pubkey, { method, bytes: bytes.slice() });
    },
    async remove(pubkey) {
      records.delete(pubkey);
    },
  };
}
