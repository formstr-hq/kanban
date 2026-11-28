import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Column } from "@formstr/kanban-sdk";
import { moveColumn, sortedColumns, statusFor } from "./columns";
import { saveBoardSettings } from "./saveColumns";
import { BoardDialog, Fault, useAction, type BoardViewProps } from "./shared";

export function BoardSettings({
  board,
  cards,
  pubkey,
  sdk,
  onRefresh,
  onClose,
}: BoardViewProps & { onClose: () => void }) {
  const [baseVersion] = useState(board.eventId);
  const [title, setTitle] = useState(board.title);
  const [description, setDescription] = useState(board.description);
  const [columns, setColumns] = useState(() => sortedColumns(board));
  const [deleting, setDeleting] = useState(false);
  const { run, busy, error } = useAction();
  const navigate = useNavigate();
  const changedElsewhere = baseVersion !== board.eventId;
  const used = (column: Column) => {
    const original = board.columns.find((c) => c.id === column.id);
    return (
      original &&
      cards.some((c) => !c.binned && c.status === statusFor(board, original))
    );
  };
  async function save() {
    if (board.pubkey !== pubkey || changedElsewhere)
      throw new Error("Reopen settings to load the latest board.");
    const next = columns.map((column, order) => ({
      ...column,
      name: column.name.trim(),
      order,
    }));
    if (!title.trim() || !next.length || next.some((c) => !c.name))
      throw new Error("Give the board and each column a name.");
    if (new Set(next.map((c) => c.name.toLowerCase())).size !== next.length)
      throw new Error("Each column needs a distinct name.");
    await saveBoardSettings(
      sdk,
      board,
      { title: title.trim(), description: description.trim(), columns: next },
      onRefresh,
    );
    onClose();
  }
  async function removeBoard() {
    if (pubkey !== board.pubkey) return;
    await sdk.deleteBoard(board);
    try {
      await onRefresh();
    } finally {
      navigate("/boards", { replace: true });
    }
  }
  return (
    <BoardDialog title="Board settings" onClose={onClose} busy={busy}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(save);
        }}
        className="kb-form"
      >
        <fieldset disabled={busy || changedElsewhere}>
          <label>
            Board name
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Description
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <h3>Columns</h3>
          {columns.map((column, i) => (
            <div className="kb-column-edit" key={column.id}>
              <input
                required
                aria-label={"Column " + (i + 1) + " name"}
                value={column.name}
                onChange={(e) =>
                  setColumns(
                    columns.map((c) =>
                      c.id === column.id ? { ...c, name: e.target.value } : c,
                    ),
                  )
                }
              />
              <button
                type="button"
                className="kb-icon"
                aria-label={"Move " + column.name + " up"}
                disabled={i === 0}
                onClick={() => setColumns(moveColumn(columns, i, i - 1))}
              >
                <ArrowUp size={16} />
              </button>
              <button
                type="button"
                className="kb-icon"
                aria-label={"Move " + column.name + " down"}
                disabled={i === columns.length - 1}
                onClick={() => setColumns(moveColumn(columns, i, i + 1))}
              >
                <ArrowDown size={16} />
              </button>
              <button
                type="button"
                className="kb-icon"
                aria-label={"Remove " + column.name}
                title={used(column) ? "Move its cards first" : "Remove column"}
                disabled={Boolean(used(column)) || columns.length === 1}
                onClick={() =>
                  setColumns(columns.filter((c) => c.id !== column.id))
                }
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <button
            className="kb-btn"
            type="button"
            onClick={() =>
              setColumns([
                ...columns,
                { id: crypto.randomUUID(), name: "", order: columns.length },
              ])
            }
          >
            <Plus size={15} />
            Add column
          </button>
        </fieldset>
        <Fault>
          {error ||
            (changedElsewhere
              ? "The board changed. Reopen settings to edit the latest version."
              : "")}
        </Fault>
        {deleting ? (
          <div className="kb-confirm">
            <p>
              Delete “{board.title}” from the relays? Other clients may retain
              copies.
            </p>
            <div className="kb-actions">
              <button
                type="button"
                className="kb-btn"
                disabled={busy}
                onClick={() => setDeleting(false)}
              >
                Keep board
              </button>
              <button
                type="button"
                className="kb-btn kb-danger"
                disabled={busy}
                onClick={() => void run(removeBoard)}
              >
                Confirm deletion
              </button>
            </div>
          </div>
        ) : (
          <div className="kb-dialog-foot">
            <button
              type="button"
              className="kb-text-danger"
              disabled={busy}
              onClick={() => setDeleting(true)}
            >
              Delete board
            </button>
            <button
              className="kb-btn kb-primary"
              type="submit"
              disabled={busy || changedElsewhere}
            >
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        )}
      </form>
    </BoardDialog>
  );
}
