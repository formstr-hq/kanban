import { once } from "node:events";
import { TestRelay } from "./helpers/TestRelay";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  KanbanSDK,
  LocalSigner,
  boardCoordinate,
  encryptWithViewKey,
  type BoardDraft,
} from "@formstr/kanban-sdk";
import { boardFilters, createClient } from "../src/services/kanban";

let relay: TestRelay;
let owner: LocalSigner;
let editor: LocalSigner;
let viewer: LocalSigner;
const clients: ReturnType<typeof createClient>[] = [];
const upstream: KanbanSDK[] = [];
function client(identity?: LocalSigner) {
  const result = createClient([relay.url], identity);
  clients.push(result);
  return result;
}
const draft: BoardDraft = {
  title: "Engineering",
  columns: [
    { id: "incoming", name: "To Do", order: 0 },
    { id: "shipped", name: "Done", order: 1 },
  ],
};
beforeEach(async () => {
  relay = new TestRelay();
  owner = new LocalSigner();
  editor = new LocalSigner();
  viewer = new LocalSigner();
  await once(relay.server, "listening");
});
afterEach(async () => {
  for (const service of clients.splice(0)) service.dispose();
  for (const sdk of upstream.splice(0)) sdk.dispose();
  await relay.close();
  for (const identity of [owner, editor, viewer]) identity.dispose();
});

it("reads and edits Super App SDK boards in both directions, preserving coordinates, tags and ranks", async () => {
  const superApp = new KanbanSDK({ relays: [relay.url], signer: owner });
  upstream.push(superApp);
  const editorKey = await editor.getPublicKey();
  const board = await superApp.createBoard({
    ...draft,
    maintainers: [editorKey],
  });
  const address = boardCoordinate(board);
  const standalone = client(editor);
  const [discovered] = await standalone.discover(editorKey);
  expect(boardCoordinate(discovered)).toBe(address);
  const original = await superApp.createCard(board, {
    title: "Explore",
    status: "To Do",
    labels: ["design"],
    assignees: [editorKey],
    attachments: ["https://example.org/brief"],
  });
  const first = await standalone.sdk.createCard(discovered, {
    title: "Prior work",
    status: "Done",
  });
  const rows = await standalone.sdk.fetchCards(discovered);
  const moved = await standalone.sdk.moveCard(
    discovered,
    rows,
    original.id,
    "Done",
    0,
  );
  expect(moved.rank).toBeLessThan(first.rank);
  const reloaded = await superApp.fetchCards(board);
  expect(reloaded.map((card) => card.id)).toEqual([original.id, first.id]);
  expect(reloaded[0]).toMatchObject({
    boardCoordinate: address,
    status: "Done",
    assignees: [editorKey],
    attachments: original.attachments,
  });
  expect(reloaded[0].rawTags).toEqual(
    expect.arrayContaining([
      ["zap", editorKey],
      ["p", editorKey],
      ["t", "design"],
    ]),
  );
  const updated = await superApp.updateBoard(board, {
    columns: [...board.columns, { id: "review", name: "Review", order: 2 }],
  });
  expect(
    (await standalone.sdk.fetchBoardByCoordinate(address))?.columns,
  ).toEqual(updated.columns);
  const removed = await superApp.updateBoard(updated, { maintainers: [] });
  expect(await standalone.discover(editorKey)).toEqual([]);
  await superApp.deleteBoard(removed);
  expect(await standalone.sdk.fetchBoardByCoordinate(address)).toBeNull();
});

it("uses current writer permissions, scope, signatures and author-bound deletions", async () => {
  const service = client(owner);
  const board = await service.sdk.createBoard({
    ...draft,
    maintainers: [await editor.getPublicKey()],
  });
  const card = await service.sdk.createCard(board, {
    title: "Approved",
    status: "To Do",
  });
  const stranger = client(viewer);
  await expect(
    stranger.sdk.createCard(board, { title: "Denied" }),
  ).rejects.toThrow();
  await expect(
    client(editor).sdk.updateBoard(board, { title: "Renamed" }),
  ).rejects.toThrow();
  await expect(client(editor).sdk.deleteCard(card)).rejects.toThrow();
  const original = relay.events.find((event) => event.id === card.eventId)!;
  relay.insert({
    ...original,
    tags: [...original.tags, ["t", "invalid-signature"]],
    id: "e".repeat(64),
  });
  relay.insert(
    await viewer.signEvent({
      ...original,
      created_at: original.created_at + 3,
    }),
  );
  relay.insert(
    await editor.signEvent({
      kind: 5,
      content: "",
      tags: [["e", card.eventId]],
      created_at: original.created_at + 1,
    }),
  );
  const coordinate = boardCoordinate(board);
  const tags = original.tags.filter((tag) => tag[0] !== "a");
  relay.insert(
    await editor.signEvent({
      ...original,
      created_at: original.created_at + 2,
      tags: [["a", coordinate + "-other"], ["a", coordinate], ...tags],
    }),
  );
  expect(
    (await service.sdk.fetchCards(board)).map((row) => row.eventId),
  ).toEqual([card.eventId]);
  await service.sdk.deleteCard(card);
  expect(await service.sdk.fetchCards(board)).toEqual([]);
});

it("restores encrypted boards, verifies invitations, permits viewer comments, and rotates the removed key", async () => {
  const alice = client(owner);
  const bob = client(editor);
  const guest = client(viewer);
  const superApp = new KanbanSDK({ relays: [relay.url], signer: owner });
  upstream.push(superApp);
  const editorKey = await editor.getPublicKey();
  const viewerKey = await viewer.getPublicKey();
  const board = await superApp.createBoard({
    ...draft,
    private: true,
    title: "Restricted release",
  });
  const address = boardCoordinate(board);
  const invited = await alice.sdk.invite(board, [
    { pubkey: editorKey, role: "maintainer" },
    { pubkey: viewerKey, role: "member" },
  ]);
  const [editorInvite] = await bob.sdk.fetchInvitations();
  expect(editorInvite.coordinate).toBe(address);
  await expect(
    bob.sdk.acceptInvitation({ ...editorInvite, inviterPubkey: viewerKey }),
  ).rejects.toThrow();
  await bob.sdk.acceptInvitation(editorInvite);
  await guest.sdk.acceptInvitation((await guest.sdk.fetchInvitations())[0]);
  const [editable] = await bob.discover(editorKey);
  const [readable] = await guest.discover(viewerKey);
  const card = await bob.sdk.createCard(editable, {
    title: "Confidential task",
    status: "incoming",
  });
  expect((await superApp.fetchCards(invited))[0].status).toBe("incoming");
  const envelope = relay.events.find((event) => event.id === card.eventId)!;
  const brokenTags = [...card.rawTags, null];
  relay.insert(
    await editor.signEvent({
      ...envelope,
      created_at: envelope.created_at + 1,
      content: await encryptWithViewKey(
        editable.viewKey!,
        JSON.stringify(brokenTags),
      ),
    }),
  );
  expect((await bob.sdk.fetchCards(editable))[0].eventId).toBe(card.eventId);
  await expect(
    guest.sdk.createCard(readable, { title: "Forbidden" }),
  ).rejects.toThrow();
  await guest.sdk.createComment(readable, card.id, {
    content: "Sensitive note",
  });
  expect((await superApp.fetchComments(invited, card.id))[0].content).toBe(
    "Sensitive note",
  );
  for (const confidential of [
    "Restricted release",
    "Confidential task",
    "Sensitive note",
    board.viewKey,
  ]) {
    expect(JSON.stringify(relay.events)).not.toContain(confidential);
  }
  const after = await alice.sdk.removeMember(invited, viewerKey);
  expect(after.viewKey).not.toBe(invited.viewKey);
  await expect(
    bob.sdk.createCard(editable, { title: "Stale key write" }),
  ).rejects.toThrow("access was revoked");
  expect((await alice.sdk.fetchCards(after))[0].id).toBe(card.id);
  expect(
    await guest.sdk.fetchBoardByCoordinate(address, readable.viewKey),
  ).toBeNull();
  expect(await guest.discover(viewerKey)).toEqual([]);
  expect((await guest.sdk.fetchRemovalNotices())[0].coordinate).toBe(address);
  await bob.sdk.acceptInvitation((await bob.sdk.fetchInvitations())[0]);
  expect((await bob.discover(editorKey))[0].viewKey).toBe(after.viewKey);
}, 15000);

it("surfaces failed writes and reads and only resolves changes acknowledged by a relay", async () => {
  const service = client(owner);
  relay.rejectWrites = true;
  await expect(service.sdk.createBoard(draft)).rejects.toThrow("acknowledged");
  expect(relay.events).toHaveLength(0);
  relay.rejectWrites = false;
  const board = await service.sdk.createBoard(draft);
  relay.rejectReads = true;
  await expect(
    service.sdk.fetchBoardByCoordinate(boardCoordinate(board)),
  ).rejects.toThrow("No relay completed");
});

it("refreshes subscribed data on collaborator updates and after a dropped connection", async () => {
  const writer = client(owner);
  const reader = client();
  const board = await writer.sdk.createBoard(draft);
  let loaded = "";
  const stop = reader.watch(boardFilters(board), () => {
    void reader.sdk.fetchCards(board).then((cards) => {
      loaded = cards.map((card) => card.title).join(", ");
    });
  });
  await vi.waitFor(() =>
    expect([...relay.subscriptions.values()].some((group) => group.size)).toBe(
      true,
    ),
  );
  await writer.sdk.createCard(board, { title: "First", status: "To Do" });
  await vi.waitFor(() => expect(loaded).toBe("First"));
  for (const socket of relay.server.clients) socket.terminate();
  await vi.waitFor(() =>
    expect([...reader.status().values()].some(Boolean)).toBe(false),
  );
  await writer.sdk.createCard(board, { title: "Second", status: "To Do" });
  await vi.waitFor(() => expect(loaded).toBe("First, Second"), {
    timeout: 6000,
  });
  stop();
});

it("handles legacy delimiter-containing identifiers and excludes malformed board payloads", async () => {
  const service = client(owner);
  const pk = await owner.getPublicKey();
  const createdAt = Math.floor(Date.now() / 1000);
  relay.insert(
    await owner.signEvent({
      kind: 30301,
      created_at: createdAt,
      content: "",
      tags: [
        ["d", "roadmap:next"],
        ["title", "Roadmap"],
        ["col", "doing", "In progress", "0"],
      ],
    }),
  );
  relay.insert(
    await owner.signEvent({
      kind: 30301,
      created_at: createdAt,
      tags: [
        ["d", "broken"],
        ["a", "legacy"],
      ],
      content: JSON.stringify({ columns: { invalid: "columns" } }),
    }),
  );
  expect(
    (await service.sdk.fetchBoardByCoordinate("30301:" + pk + ":roadmap:next"))
      ?.title,
  ).toBe("Roadmap");
  expect((await service.discover(pk)).map((board) => board.id)).toEqual([
    "roadmap:next",
  ]);
});

it("keeps public discovery usable with a signing-only identity and requires self-encryption before publishing private content", async () => {
  const noEncryption = {
    getPublicKey: () => owner.getPublicKey(),
    signEvent: owner.signEvent.bind(owner),
    nip44Encrypt: async () => {
      throw new Error("NIP-44 unavailable");
    },
    nip44Decrypt: async () => {
      throw new Error("NIP-44 unavailable");
    },
  };
  const service = createClient([relay.url], noEncryption);
  clients.push(service);
  const publicBoard = await service.sdk.createBoard(draft);
  const remote = new KanbanSDK({ relays: [relay.url], signer: owner });
  upstream.push(remote);
  await remote.createBoard({ ...draft, private: true });
  expect(
    (await service.discover(await owner.getPublicKey())).map(
      (board) => board.id,
    ),
  ).toEqual([publicBoard.id]);
  const before = relay.events.length;
  await expect(
    service.sdk.createBoard({ ...draft, private: true }),
  ).rejects.toThrow("NIP-44");
  expect(relay.events.length).toBe(before);
});
