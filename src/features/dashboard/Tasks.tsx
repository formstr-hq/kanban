import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckSquare, RefreshCw, Search } from "lucide-react";
import type { KanbanBoard, KanbanCard } from "@formstr/kanban-sdk";
import { useResource } from "../../app/useResource";
import type { Client } from "../../app/types";
import { boardFilters } from "../../services/kanban";
import { boardPath } from "../../utils/addresses";

export function Tasks({
  boards,
  client,
  pubkey,
}: {
  boards: KanbanBoard[];
  client: Client;
  pubkey: string | null;
}) {
  const [query, setQuery] = useState("");
  const load = useCallback(async () => {
    const tasks: { card: KanbanCard; board: KanbanBoard }[] = [];
    // Bound parallel SDK reads for accounts with many boards.
    for (let i = 0; i < boards.length; i += 4) {
      const rows = await Promise.all(
        boards
          .slice(i, i + 4)
          .map(async (board) =>
            (await client.sdk.fetchCards(board))
              .filter(
                (c) => pubkey && !c.binned && c.assignees.includes(pubkey),
              )
              .map((card) => ({ card, board })),
          ),
      );
      tasks.push(...rows.flat());
    }
    return tasks.sort((a, b) => b.card.createdAt - a.card.createdAt);
  }, [boards, client, pubkey]);
  const result = useResource(load, []);
  const filters = JSON.stringify(boards.flatMap(boardFilters));
  useEffect(
    () => client.watch(JSON.parse(filters), result.refresh),
    [client, filters, result.refresh],
  );
  const rows = result.data.filter((item) =>
    (item.card.title + " " + item.board.title)
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            <i /> WORKSPACE
          </div>
          <h1>My tasks</h1>
          <p>Cards assigned to you across your boards.</p>
        </div>
        <button
          className="button"
          disabled={result.loading}
          onClick={result.refresh}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>
      <label className="search-field">
        <Search size={16} />
        <input
          aria-label="Search tasks"
          placeholder="Find a task…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {result.error && (
        <p className="error" role="alert">
          {result.error}
        </p>
      )}
      {rows.map(({ board, card }) => (
        <Link
          className="list-row"
          key={boardPath(board) + card.id}
          to={boardPath(board) + "/cards/" + encodeURIComponent(card.id)}
        >
          <CheckSquare />
          <div>
            <strong>{card.title}</strong>
            <p>
              {board.title} ·{" "}
              {board.columns.find(
                (c) => (board.isPrivate ? c.id : c.name) === card.status,
              )?.name || "Unplaced"}
            </p>
          </div>
        </Link>
      ))}
      {!rows.length && (
        <div className="empty">
          <CheckSquare />
          <h3>
            {result.loading
              ? "Finding assignments…"
              : query
                ? "No matching tasks"
                : "No assigned cards"}
          </h3>
          {!pubkey && (
            <Link to="/login" className="button">
              Connect identity
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
