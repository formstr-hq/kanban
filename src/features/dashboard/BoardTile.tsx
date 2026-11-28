import type { KanbanBoard } from "@formstr/kanban-sdk";
import { Columns3, Globe, LockKeyhole } from "lucide-react";
import { Link } from "react-router-dom";
import { boardPath } from "../../utils/addresses";

export function BoardTile({
  board,
  sample,
  index,
}: {
  board: KanbanBoard;
  sample?: number;
  index: number;
}) {
  const style = index % 3;
  return (
    <Link
      className="board-tile"
      to={
        sample !== undefined ? "/boards/sample-" + board.id : boardPath(board)
      }
    >
      <div aria-hidden="true" className={"tile-art art-" + style}>
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="tile-body">
        <h3>{board.title}</h3>
        <p>{board.description || "Kanban board"}</p>
        <div className="tile-meta">
          <span>
            <Columns3 />
            {board.columns.length} columns
          </span>
          <span>
            {sample !== undefined ? (
              "Sample"
            ) : board.isPrivate ? (
              <>
                <LockKeyhole />
                Private
              </>
            ) : (
              <>
                <Globe />
                Public
              </>
            )}
          </span>
        </div>
      </div>
    </Link>
  );
}
