import { Modal } from "../../components/Modal";
import { useAction } from "./shared";

export function BoardDeletionPrompt({
  title,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string;
  busy: boolean;
  onCancel(): void;
  onConfirm(): void;
}) {
  return (
    <div className="stack">
      <p>
        Send a deletion request for “{title}”? Other clients may retain copies.
      </p>
      <div className="board-delete-actions">
        <button type="button" className="button" disabled={busy} onClick={onCancel}>
          Keep board
        </button>
        <button
          type="button"
          className="button confirm-board-delete"
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? "Deleting…" : "Confirm deletion"}
        </button>
      </div>
    </div>
  );
}

export function BoardDeleteDialog({
  title,
  onDelete,
  onClose,
}: {
  title: string;
  onDelete(): Promise<void>;
  onClose(): void;
}) {
  const { run, busy, error } = useAction();
  return (
    <Modal title="Delete board" busy={busy} close={onClose}>
      <div className="stack">
        <BoardDeletionPrompt
          title={title}
          busy={busy}
          onCancel={onClose}
          onConfirm={() =>
            void run(async () => {
              await onDelete();
              onClose();
            })
          }
        />
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
