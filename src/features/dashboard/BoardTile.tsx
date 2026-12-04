import type { KanbanBoard } from "@formstr/kanban-sdk";
import { Globe, LockKeyhole, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { boardPath } from "../../utils/addresses";

export function BoardTile({
  board,
  sample,
  onDelete,
}: {
  board: KanbanBoard;
  sample?: number;
  onDelete?: () => void;
}) {
  const columns = [...board.columns].sort((a, b) => a.order - b.order);
  const VisibilityIcon = board.isPrivate ? LockKeyhole : Globe;
  const visibility = sample !== undefined
    ? "Sample board"
    : board.isPrivate ? "Private board" : "Public board";
  const title = board.title || "Untitled board";
  return (
    <article className={onDelete ? "board-tile board-tile-with-delete" : "board-tile"}>
      <Link
        className="board-tile-link"
        to={sample === undefined ? boardPath(board) : "/boards/sample-" + board.id}
      >
        <div className="tile-heading">
          <span
            className={board.isPrivate ? "tile-icon tile-icon-private" : "tile-icon"}
            title={visibility}
          >
            <VisibilityIcon size={19} aria-hidden="true" />
          </span>
          <div className="tile-identity">
            <h3>{title}</h3>
            <span className="sr-only">{visibility}</span>
            {board.description && <p>{board.description}</p>}
          </div>
        </div>
        {columns.length > 0 && (
          <div className="tile-columns" aria-label="Board columns">
            {columns.slice(0, 4).map((column) => (
              <span key={column.id} title={column.name}>
                {column.name}
              </span>
            ))}
            {columns.length > 4 && (
              <small aria-label="More columns">…</small>
            )}
          </div>
        )}
      </Link>
      {onDelete && (
        <button
          type="button"
          className="icon board-tile-delete"
          aria-label={`Delete board: ${title}`}
          title="Delete board"
          onClick={onDelete}
        >
          <Trash2 size={17} aria-hidden="true" />
        </button>
      )}
    </article>
  );
}
