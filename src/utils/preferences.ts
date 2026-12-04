const prefix = "formstr:kanban:";

export function readPreference<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(prefix + key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
export function savePreference(key: string, value: unknown) {
  try {
    localStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    /* Storage can be disabled. */
  }
}

export const defaultRelays = [
  "wss://relay.formstr.app",
  "wss://relay.damus.io",
  "wss://nos.lol",
  "wss://relay.primal.net",
  "wss://relay.nostr.band",
];

export function parseRelayUrl(input: string) {
  const url = new URL(input.trim());
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "wss:" && !(loopback && url.protocol === "ws:")) ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error(
      "Enter a secure WebSocket relay URL. Local test relays may use ws://.",
    );
  }
  return url;
}

export function normalizeRelay(input: string) {
  const url = parseRelayUrl(input);
  if (url.search) throw new Error("Configured relay URLs cannot contain a query string.");
  return url.href.replace(/\/$/, "");
}

export function initialRelays() {
  const configured =
    import.meta.env.VITE_KANBAN_RELAYS?.split(",") ?? defaultRelays;
  const saved = readPreference<unknown>("relays", configured);
  try {
    if (Array.isArray(saved) && saved.length)
      return [...new Set(saved.map(normalizeRelay))];
  } catch {
    /* Recover from invalid environment or stored values. */
  }
  return [...defaultRelays];
}
