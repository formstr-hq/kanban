import { nip19 } from "nostr-tools";
import { normalizeRelay } from "./preferences";
import { boardCoordinate as coordinate } from "@formstr/kanban-sdk";
import type { KanbanBoard } from "@formstr/kanban-sdk";

export { coordinate };

function safeHints(values: string[] = []) {
  return [
    ...new Set(
      values.flatMap((value) => {
        try {
          return [normalizeRelay(value)];
        } catch {
          return [];
        }
      }),
    ),
  ].slice(0, 4);
}

export function addressHints(address: string) {
  try {
    const decoded = nip19.decode(address);
    if (decoded.type === "naddr") return safeHints(decoded.data.relays);
  } catch {
    /* Raw coordinates have no relay hints. */
  }
  return [];
}

export function boardPath(board: KanbanBoard) {
  try {
    return (
      "/boards/" +
      nip19.naddrEncode({
        kind: board.isPrivate ? 32301 : 30301,
        pubkey: board.pubkey,
        identifier: board.id,
        relays: safeHints(board.relayHint ? [board.relayHint] : []),
      })
    );
  } catch {
    return "/boards/" + encodeURIComponent(coordinate(board));
  }
}

export function readAddress(segment = ""): string | null {
  if (/^(30301|32301):[0-9a-f]{64}:.+$/s.test(segment)) return segment;
  try {
    const decoded = nip19.decode(segment);
    if (
      decoded.type === "naddr" &&
      [30301, 32301].includes(decoded.data.kind)
    ) {
      return [
        decoded.data.kind,
        decoded.data.pubkey,
        decoded.data.identifier,
      ].join(":");
    }
  } catch {
    /* Invalid or truncated share link. */
  }
  return null;
}

export function searchBoardPath(query: string): string | null {
  let segment = query.trim().replace(/^nostr:/i, "");
  try {
    const url = new URL(segment);
    const match = url.pathname.match(/\/(?:boards|kanban)\/([^/]+)\/?$/);
    if (match) segment = decodeURIComponent(match[1]);
  } catch {
    // The search can also start with a bare address.
  }
  return readAddress(segment) ? "/boards/" + encodeURIComponent(segment) : null;
}

export function shortKey(pubkey: string) {
  const npub = nip19.npubEncode(pubkey);
  return npub.slice(0, 10) + "…" + npub.slice(-5);
}
