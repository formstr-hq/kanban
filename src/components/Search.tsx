import { useState } from "react";
import { FolderKanban, Search as SearchIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { KanbanBoard } from "@formstr/kanban-sdk";
import { boardPath, searchBoardPath } from "../utils/addresses";
import { Modal } from "./Modal";

export function Search({
  boards,
  close,
}: {
  boards: KanbanBoard[];
  close(): void;
}) {
  const [query, setQuery] = useState("");
  const go = useNavigate();
  const result = boards.filter((b) =>
    (b.title + " " + b.description).toLowerCase().includes(query.toLowerCase()),
  );
  const address = searchBoardPath(query);
  function open(path: string) {
    close();
    go(path);
  }
  return (
    <Modal title="Search workspace" close={close}>
      <label className="search-field large">
        <SearchIcon size={18} />
        <input
          autoFocus
          placeholder="Board name, link, or naddr…"
          aria-label="Search workspace"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="search-results">
        {address && (
          <button
            onClick={() => open(address)}
          >
            <FolderKanban />
            Open board address
          </button>
        )}
        {result.map((board) => (
          <button key={boardPath(board)} onClick={() => open(boardPath(board))}>
            <FolderKanban />
            {board.title}
          </button>
        ))}
        {!result.length && !address && (
          <p className="muted">
            {query
              ? "No matching boards."
              : "Enter a board name or paste a shared board address."}
          </p>
        )}
      </div>
    </Modal>
  );
}
