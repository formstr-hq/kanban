import { useState } from "react";
import type { BoardDraft } from "@formstr/kanban-sdk";
import { Globe, LockKeyhole } from "lucide-react";
import { Modal } from "../../components/Modal";
import { defaultColumns } from "./examples";

export function CreateBoard({
  create,
  close,
}: {
  create(draft: BoardDraft): Promise<void>;
  close(): void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [isPrivate, setPrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal
      title="Create board"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!title.trim() || busy) return;
          setBusy(true);
          setError("");
          try {
            await create({
              title: title.trim(),
              description: description.trim(),
              private: isPrivate,
              columns: defaultColumns.map((c) => ({ ...c })),
            });
          } catch (err) {
            setError(
              err instanceof Error
                ? err.message
                : "Unable to publish this board.",
            );
            setBusy(false);
          }
        }}
      >
        <label>
          Board name
          <input
            autoFocus
            required
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Product roadmap"
          />
        </label>
        <label>
          Description <span className="muted">(optional)</span>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <fieldset>
          <legend>Visibility</legend>
          <div className="choices">
            {[false, true].map((privateMode) => (
              <label
                className={privateMode === isPrivate ? "selected" : ""}
                key={String(privateMode)}
              >
                <input
                  type="radio"
                  name="visibility"
                  checked={privateMode === isPrivate}
                  onChange={() => setPrivate(privateMode)}
                />
                {privateMode ? <LockKeyhole /> : <Globe />}
                {privateMode ? "Private" : "Public"}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="muted">
          {isPrivate
            ? "Board content is encrypted for people you invite."
            : "Anyone with the board link can read its content."}
        </p>
        <div className="column-preview">
          {defaultColumns.map((c) => (
            <span key={c.id}>{c.name}</span>
          ))}
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <footer>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button className="button primary" disabled={busy || !title.trim()}>
            {busy ? "Publishing…" : "Create board"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
