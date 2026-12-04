import { describe, expect, it } from "vitest";
import { nip19 } from "nostr-tools";
import { samples } from "../src/features/dashboard/examples";
import {
  addressHints,
  boardPath,
  coordinate,
  readAddress,
  searchBoardPath,
} from "../src/utils/addresses";

describe("board links", () => {
  it("round-trips identifiers through public and private board routes", () => {
    for (const isPrivate of [true, false]) {
      const board = {
        ...samples[0].board,
        id: "rélease:/week 1",
        isPrivate,
        relayHint: "wss://relay.example/",
      };
      const path = boardPath(board).slice("/boards/".length);
      expect(readAddress(path)).toBe(coordinate(board));
      expect(readAddress(coordinate(board))).toBe(coordinate(board));
      expect(addressHints(path)).toEqual(["wss://relay.example"]);
    }
  });
  it("ignores unrelated Nostr kinds, malformed addresses and credential-bearing relay hints", () => {
    const board = {
      ...samples[0].board,
      relayHint: "wss://name:password@example.org",
    };
    expect(addressHints(boardPath(board).slice(8))).toEqual([]);
    expect(readAddress("naddr1invalid")).toBeNull();
    expect(
      readAddress(
        nip19.naddrEncode({
          kind: 30023,
          pubkey: board.pubkey,
          identifier: board.id,
        }),
      ),
    ).toBeNull();
  });
  it("accepts pasted board links, Nostr addresses and raw coordinates in search", () => {
    const board = { ...samples[0].board, relayHint: "wss://relay.example" };
    const path = boardPath(board);
    const naddr = path.split("/").at(-1)!;
    expect(searchBoardPath("  nostr:" + naddr + "  ")).toBe(path);
    expect(searchBoardPath("https://example.org" + path)).toBe(path);
    expect(searchBoardPath("https://example.org/kanban/" + naddr)).toBe(path);
    expect(searchBoardPath(coordinate(board))).toBe(
      "/boards/" + encodeURIComponent(coordinate(board)),
    );
    expect(searchBoardPath("sprint planning")).toBeNull();
  });
});
