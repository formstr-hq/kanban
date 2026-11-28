import { useCallback, useEffect, useRef } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import type { KanbanBoard } from "@formstr/kanban-sdk";
import { boardFilters } from "../services/kanban";
import { BoardView } from "../features/boards/BoardView";
import { samples } from "../features/dashboard/examples";
import { addressHints, coordinate, readAddress } from "../utils/addresses";
import { useResource } from "./useResource";
import type { Client } from "./types";

type Props = {
  client: Client;
  pubkey: string | null;
  remember(board: KanbanBoard): void;
  refreshList(): Promise<void>;
  boards: KanbanBoard[];
};
export function BoardRoute(props: Props) {
  const { boardId = "" } = useParams();
  const sample = samples.find((s) => "sample-" + s.board.id === boardId);
  if (sample)
    return (
      <BoardView
        board={sample.board}
        cards={sample.cards}
        pubkey={null}
        sdk={props.client.sdk}
        onRefresh={async () => {}}
        revision={0}
      />
    );
  return <RelayBoard key={boardId} {...props} address={readAddress(boardId)} />;
}

function RelayBoard({
  client,
  pubkey,
  address,
  boards,
  remember,
  refreshList,
}: Props & { address: string | null }) {
  const { pathname } = useLocation();
  const { boardId = "" } = useParams();
  const hints = addressHints(boardId).filter(
    (hint) =>
      !client.sdk.relays.some(
        (url) => new URL(url).href === new URL(hint).href,
      ),
  );
  const suppliedKey = boards.find((b) => coordinate(b) === address)?.viewKey;
  const latestKey = useRef(suppliedKey);
  const revision = useRef(0);
  const load = useCallback(async () => {
    if (!address) return null;
    const privateMode = address.startsWith("32301:");
    if (privateMode && !pubkey) return null;
    let key = privateMode
      ? latestKey.current ||
        suppliedKey ||
        (await client.sdk.lookupBoardViewKey(address))
      : undefined;
    if (privateMode && !key) return null;
    let board = await client.sdk.fetchBoardByCoordinate(address, key);
    if (privateMode && !board) {
      key = await client.sdk.lookupBoardViewKey(address);
      if (key && key !== latestKey.current)
        board = await client.sdk.fetchBoardByCoordinate(address, key);
    }
    if (!board) return null;
    const cards = await client.sdk.fetchCards(board);
    latestKey.current = board.viewKey;
    return { board, cards, revision: ++revision.current };
  }, [address, pubkey, client, suppliedKey]);
  const result = useResource(load, null);
  const board = result.data?.board;
  const filters = JSON.stringify(board ? boardFilters(board) : []);
  useEffect(() => board && remember(board), [board, remember]);
  useEffect(
    () => client.watch(JSON.parse(filters), result.refresh),
    [client, filters, result.refresh],
  );
  const refresh = async (nextBoard?: KanbanBoard) => {
    if (nextBoard) latestKey.current = nextBoard.viewKey;
    await result.refresh();
    void refreshList();
  };
  if (result.error || !result.data)
    return (
      <div className="page">
        <div className="empty">
          <h2>
            {result.error
              ? "Board could not be loaded"
              : result.loading
                ? "Opening board…"
                : "Board unavailable"}
          </h2>
          <p>
            {result.error ||
              (result.loading
                ? "Reading from your configured relays."
                : "Check the board address, relay settings, and any pending private invitation.")}
          </p>
          {!result.loading && (
            <div className="row">
              <button className="button" onClick={result.refresh}>
                Retry
              </button>
              <Link
                className="button"
                state={{ back: pathname }}
                to={pubkey ? "/shared" : "/login"}
              >
                {pubkey ? "Shared boards" : "Connect identity"}
              </Link>
              <Link
                state={{ hint: hints[0] }}
                className="button"
                to="/settings/relays"
              >
                {hints.length ? "Configure suggested relay" : "Relay settings"}
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  return (
    <BoardView
      {...result.data}
      pubkey={pubkey}
      sdk={client.sdk}
      onRefresh={refresh}
    />
  );
}
