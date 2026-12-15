import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test, expect, type WebSocketRoute } from "@playwright/test";
import { preview } from "vite";
import {
  KanbanSDK,
  LocalSigner,
  boardCoordinate,
  type KanbanSigner,
} from "@formstr/kanban-sdk";
import { nip19, type EventTemplate } from "nostr-tools";
import { TestRelay } from "../tests/helpers/TestRelay";

test("replays the production cache across reloads, reconnects and accounts", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  const origin =
    "http://127.0.0.1:" + (server.httpServer.address() as AddressInfo).port;
  const relay = new TestRelay();
  await once(relay.server, "listening");
  const owner = new LocalSigner();
  const editor = new LocalSigner();
  const outsider = new LocalSigner();
  const sdk = new KanbanSDK({ relays: [relay.url], signer: owner });
  const collaborator = new KanbanSDK({ relays: [relay.url], signer: editor });
  try {
    const columns = [
      { id: "todo", name: "To Do", order: 0 },
      { id: "done", name: "Done", order: 1 },
    ];
    const board = await sdk.createBoard({
      title: "Offline engineering",
      columns,
      maintainers: [await editor.getPublicKey()],
    });
    const card = await sdk.createCard(board, {
      title: "Local move",
      status: "To Do",
    });
    const change = await collaborator.createCard(board, {
      title: "Remote edit",
      status: "To Do",
    });
    const removed = await collaborator.createCard(board, {
      title: "Remote deletion",
      status: "To Do",
    });
    const second = await collaborator.createBoard({
      title: "Uncached board",
      columns,
    });
    await collaborator.createCard(second, {
      title: "Remote only card",
      status: "Done",
    });
    const privateBoard = await sdk.createBoard({
      title: "Confidential roadmap",
      private: true,
      columns,
    });
    const secret = await sdk.createCard(privateBoard, {
      title: "Confidential task",
      status: "To Do",
    });
    await sdk.createComment(privateBoard, secret.id, {
      content: "Confidential comment",
    });

    let signer = owner;
    await context.exposeFunction("testPubkey", () => signer.getPublicKey());
    await context.exposeFunction("testSign", (template: EventTemplate) =>
      signer.signEvent(template),
    );
    await context.exposeFunction(
      "testEncrypt",
      (pubkey: string, text: string) => signer.nip44Encrypt(pubkey, text),
    );
    await context.exposeFunction(
      "testDecrypt",
      (pubkey: string, text: string) => signer.nip44Decrypt(pubkey, text),
    );
    const ownerKey = await owner.getPublicKey();
    const outsiderKey = await outsider.getPublicKey();
    const picture = "https://avatar.example.test/owner.png";
    await context.route(picture, (route) =>
      route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j22cAAAAASUVORK5CYII=",
          "base64",
        ),
      }),
    );
    relay.insert(
      await owner.signEvent({
        kind: 0,
        created_at: 1,
        tags: [],
        content: JSON.stringify({ name: "Profile owner", picture }),
      }),
    );
    await context.addInitScript(
      ({ keys, url, origin }) => {
        if (window.origin !== origin) return;
        const extension = window as unknown as {
          testPubkey: KanbanSigner["getPublicKey"];
          testSign: KanbanSigner["signEvent"];
          testEncrypt: KanbanSigner["nip44Encrypt"];
          testDecrypt: KanbanSigner["nip44Decrypt"];
        };
        Object.assign(window, {
          nostr: {
            getPublicKey: extension.testPubkey,
            signEvent: extension.testSign,
            nip44: {
              encrypt: extension.testEncrypt,
              decrypt: extension.testDecrypt,
            },
          },
        });
        if (!localStorage.getItem("kanban:auth:accounts")) {
          localStorage.setItem("formstr:kanban:relays", JSON.stringify([url]));
          localStorage.setItem("kanban:auth:accounts", JSON.stringify(keys));
          localStorage.setItem("kanban:auth:active-pubkey", keys[0].pubkey);
        }
      },
      {
        origin,
        keys: [ownerKey, outsiderKey].map((pubkey) => ({
          pubkey,
          npub: nip19.npubEncode(pubkey),
          method: "extension",
        })),
        url: relay.url,
      },
    );

    // Keep the static shell available during a relay outage. Fixture signers
    // can still update the remote relay while the browser is disconnected.
    let offline = false;
    let delayAck = false;
    const held: (() => void)[] = [];
    const sockets = new Map<WebSocketRoute, WebSocketRoute>();
    await context.routeWebSocket(/.*/, (socket) => {
      if (
        offline ||
        new URL(socket.url()).origin !== new URL(relay.url).origin
      ) {
        socket.close();
        return;
      }
      const peer = socket.connectToServer();
      sockets.set(socket, peer);
      socket.onClose(() => {
        sockets.delete(socket);
        peer.close();
      });
      peer.onMessage((message) => {
        if (delayAck && JSON.parse(message.toString())[0] === "OK")
          held.push(() => socket.send(message));
        else socket.send(message);
      });
    });
    function disconnect() {
      offline = true;
      for (const [socket, peer] of sockets) {
        socket.close();
        peer.close();
      }
      sockets.clear();
    }
    const path = (b: typeof board) =>
      "/boards/" + encodeURIComponent(boardCoordinate(b));
    const tile = (column: string, title: string) =>
      page
        .getByRole("region", { name: column, exact: true })
        .getByText(title, { exact: true });
    const openAddress = async (b: typeof board) => {
      await page.keyboard.press("Control+k");
      await page
        .getByRole("textbox", { name: "Search workspace" })
        .fill(boardCoordinate(b));
      await page.getByRole("button", { name: "Open board address" }).click();
    };
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await test.step("finish an empty offline lookup", async () => {
      offline = true;
      await page.goto(origin + path(second));
      await expect(
        page.getByRole("heading", { name: "Board could not be loaded" }),
      ).toBeVisible();
      offline = false;
    });

    await test.step("recover a cold read when a connected relay delays EOSE", async () => {
      const pending: (() => void)[] = [];
      relay.holdSnapshot = (send) => pending.push(send);
      await page.goto(origin + path(second));
      await expect(
        page.getByRole("heading", { name: "Board could not be loaded" }),
      ).toBeVisible({ timeout: 10_000 });
      relay.holdSnapshot = undefined;
      pending.forEach((send) => send());
      await expect(tile("Done", "Remote only card")).toBeVisible();
    });

    await test.step("open an uncached direct URL and publish a card move", async () => {
      await page.goto(origin + path(board));
      await expect(tile("To Do", card.title)).toBeVisible();
      expect(
        page.workers().filter((w) => w.url().includes("cache.worker")),
      ).toHaveLength(1);
      const grip = await page
        .getByRole("button", { name: "Move " + card.title, exact: true })
        .boundingBox();
      const lane = await page
        .getByRole("region", { name: "Done", exact: true })
        .boundingBox();
      if (!grip || !lane) throw new Error("Missing drag target");
      delayAck = true;
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(lane.x + lane.width / 2, lane.y + 100, {
        steps: 25,
      });
      await page.mouse.up();
      await expect(
        page.getByText("Saving move…", { exact: true }),
      ).toBeVisible();
      await expect.poll(() => held.length).toBeGreaterThan(0);
      delayAck = false;
      held.splice(0).forEach((send) => send());
      await expect(page.getByText("Move published")).toBeVisible();
      await context.setOffline(true);
      try {
        await page.reload({ timeout: 5000 });
        await expect(tile("Done", card.title)).toBeVisible();
      } catch (error) {
        if (!String(error).includes("ERR_INTERNET_DISCONNECTED")) throw error;
        test.info().annotations.push({
          type: "offline shell",
          description: "Static navigation unavailable offline",
        });
        console.log("Offline direct navigation: ERR_INTERNET_DISCONNECTED");
      } finally {
        await context.setOffline(false);
      }
      disconnect();
      await page.goto(origin + path(board));
      await expect(tile("Done", card.title)).toBeVisible();
      await expect(
        page
          .getByRole("button", { name: "Account menu for Profile owner" })
          .locator("img"),
      ).toHaveAttribute("data-loaded", "true");
      await expect(tile("To Do", change.title)).toBeVisible();
    });

    await test.step("restore discovery offline and merge collaborator changes on reconnect", async () => {
      await page
        .getByRole("link", { name: "My boards", exact: true })
        .first()
        .click();
      await expect(
        page.getByRole("heading", { name: privateBoard.title }),
      ).toBeVisible();
      await page.getByRole("heading", { name: board.title }).click();
      await expect(tile("Done", card.title)).toBeVisible();
      const moved = await collaborator.moveCard(
        board,
        await collaborator.fetchCards(board),
        change.id,
        "Done",
        0,
      );
      const edited = await collaborator.updateCard(board, moved, {
        title: "Changed while offline",
      });
      const wire = relay.events.find((event) => event.id === edited.eventId)!;
      const competingTitle = "Concurrent edit";
      const competing = await editor.signEvent({
        kind: wire.kind,
        created_at: wire.created_at,
        content: wire.content,
        tags: wire.tags.map((tag) =>
          tag[0] === "title" ? ["title", competingTitle] : tag,
        ),
      });
      relay.insert(competing);
      const winnerTitle =
        wire.id < competing.id ? edited.title : competingTitle;
      const loser = wire.id < competing.id ? competing : wire;
      await collaborator.deleteCard(removed);
      offline = false;
      await expect(tile("Done", winnerTitle)).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText(removed.title)).toHaveCount(0);
      relay.insert(loser);
      for (const old of [change, removed])
        relay.insert(relay.events.find((e) => e.id === old.eventId)!);
      await collaborator.createCard(board, {
        title: "After stale replay",
        status: "Done",
      });
      await expect(tile("Done", "After stale replay")).toBeVisible();
      await expect(tile("Done", winnerTitle)).toHaveCount(1);
      await expect(page.getByText(removed.title)).toHaveCount(0);
      disconnect();
      await page.reload();
      await expect(tile("Done", winnerTitle)).toHaveCount(1);
      await expect(page.getByText(removed.title)).toHaveCount(0);
      await expect(page.getByText(change.title)).toHaveCount(0);
    });

    await test.step("change boards and release the departed scope", async () => {
      offline = false;
      await openAddress(second);
      await expect(tile("Done", "Remote only card")).toBeVisible();
      await expect
        .poll(
          () =>
            [...relay.subscriptions.values()]
              .flatMap((subs) => [...subs.values()].flat())
              .filter(
                (f) =>
                  f.kinds?.includes(30302) &&
                  f["#a"]?.includes(boardCoordinate(board)),
              ).length,
        )
        .toBe(0);
    });

    await test.step("publish card creation, edit and deletion from the board", async () => {
      await openAddress(board);
      await page.getByRole("button", { name: "Add card to To Do" }).click();
      await page.getByLabel("Title", { exact: true }).fill("Delivery check");
      await page
        .getByRole("button", { name: "Create card", exact: true })
        .click();
      await expect(tile("To Do", "Delivery check")).toBeVisible();
      const created = (await sdk.fetchCards(board)).find(
        (c) => c.title === "Delivery check",
      )!;
      expect(created).toBeDefined();
      await tile("To Do", "Delivery check").click();
      await page.getByLabel("Title", { exact: true }).fill("Delivered edit");
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(tile("To Do", "Delivered edit")).toBeVisible();
      expect(
        (await sdk.fetchCards(board)).find((c) => c.id === created.id)?.title,
      ).toBe("Delivered edit");
      await tile("To Do", "Delivered edit").click();
      await page.getByRole("button", { name: "Delete card" }).click();
      await page.getByRole("button", { name: "Confirm", exact: true }).click();
      await expect(tile("To Do", "Delivered edit")).toHaveCount(0);
      expect(
        (await sdk.fetchCards(board)).some((c) => c.id === created.id),
      ).toBe(false);
    });

    await test.step("leave a board before its snapshot arrives", async () => {
      const pending: (() => void)[] = [];
      relay.holdSnapshot = (send) => pending.push(send);
      await openAddress(second);
      await expect.poll(() => pending.length).toBeGreaterThan(0);
      await openAddress(board);
      relay.holdSnapshot = undefined;
      pending.forEach((send) => send());
      await expect(tile("Done", card.title)).toBeVisible();
      await expect(
        page.getByText("Remote only card", { exact: true }),
      ).toHaveCount(0);
    });

    await test.step("restore a private drawer offline and check stored envelopes", async () => {
      await openAddress(privateBoard);
      await page
        .getByRole("button", { name: secret.title, exact: true })
        .click();
      await expect(
        page.getByText("Confidential comment", { exact: true }),
      ).toBeVisible();
      disconnect();
      await page.reload();
      await expect(
        page.getByText("Confidential comment", { exact: true }),
      ).toBeVisible();
      const stored = await page.evaluate(async () => {
        const events = [];
        for (const info of await indexedDB.databases()) {
          if (!info.name?.includes("local-relay")) continue;
          const rows = await new Promise<unknown[]>((resolve, reject) => {
            const open = indexedDB.open(info.name!);
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const db = open.result;
              const req = db
                .transaction("events")
                .objectStore("events")
                .getAll();
              req.onsuccess = () => {
                resolve(req.result);
                db.close();
              };
              req.onerror = () => reject(req.error);
            };
          });
          events.push(...rows);
        }
        return events;
      });
      expect(stored).toContainEqual(
        expect.objectContaining({ id: secret.eventId }),
      );
      expect(stored).toContainEqual(expect.objectContaining({ kind: 5 }));
      for (const value of [
        privateBoard.title,
        secret.title,
        "Confidential comment",
        privateBoard.viewKey!,
      ])
        expect(JSON.stringify(stored)).not.toContain(value);
    });

    await test.step("switch identities and revisit the private address offline", async () => {
      await page.goto(origin + "/login");
      signer = outsider;
      await page.getByLabel("Saved accounts").selectOption(outsiderKey);
      await page.waitForURL(origin + "/");
      await expect(
        page.getByRole("link", { name: "My boards", exact: true }).first(),
      ).toBeVisible();
      await page.goto(origin + path(privateBoard));
      await expect(
        page.getByRole("heading", {
          name: /Board unavailable|Board could not be loaded/,
        }),
      ).toBeVisible();
      await expect(page.getByText(privateBoard.title)).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  } finally {
    sdk.dispose();
    collaborator.dispose();
    owner.dispose();
    editor.dispose();
    outsider.dispose();
    await relay.close();
    await server.close();
  }
});
