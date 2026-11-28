import {
  canComment,
  canEditCards,
  computeRank,
  type KanbanCard,
  type KanbanComment,
} from "@formstr/kanban-sdk";
import {
  ExternalLink,
  MessageSquare,
  Paperclip,
  Send,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { sortedColumns, statusFor } from "./columns";
import {
  BoardDialog,
  Fault,
  publicKey,
  roster,
  shortKey,
  useAction,
  webLink,
  type BoardViewProps,
} from "./shared";

function Comments({
  board,
  sdk,
  pubkey,
  revision,
  card,
}: BoardViewProps & { card: KanbanCard }) {
  const [items, setItems] = useState<KanbanComment[]>();
  const [text, setText] = useState("");
  const [reload, setReload] = useState(0);
  const [fetchError, setFetchError] = useState("");
  const { busy, error, run } = useAction();
  const people = roster(board);
  const mayComment = Boolean(pubkey && canComment(board, pubkey));
  useEffect(() => {
    let active = true;
    void sdk
      .fetchComments(board, card.id)
      .then((comments) => {
        if (active) {
          setItems(comments);
          setFetchError("");
        }
      })
      .catch(() => {
        if (active)
          setFetchError("Unable to load comments from the configured relays.");
      });
    return () => {
      active = false;
    };
  }, [sdk, board, card.id, revision, reload]);
  async function post() {
    if (!mayComment || !text.trim()) return;
    const tokens =
      text.match(
        /@(?:npub1[023456789acdefghjklmnpqrstuvwxyz]+|[a-f0-9]{64})/gi,
      ) ?? [];
    const mentions = new Set<string>();
    for (const token of tokens) {
      try {
        const key = publicKey(token.slice(1));
        if (people.includes(key)) mentions.add(key);
      } catch {
        /* Ordinary text. */
      }
    }
    const saved = await sdk.createComment(board, card.id, {
      content: text.trim(),
      mentions: [...mentions],
    });
    setItems((current) => [
      ...(current ?? []).filter((item) => item.id !== saved.id),
      saved,
    ]);
    setText("");
    setReload((i) => i + 1);
  }
  async function remove(comment: KanbanComment) {
    if (comment.pubkey !== pubkey) return;
    await sdk.deleteComment(comment);
    setItems((current) => current?.filter((item) => item.id !== comment.id));
    setReload((i) => i + 1);
  }
  return (
    <section className="kb-comments">
      <h3>
        <MessageSquare size={16} />
        Comments
      </h3>
      {items?.map((comment) => (
        <article key={comment.id}>
          <div className="kb-comment-by">
            <strong>
              {comment.authorPubkey === pubkey
                ? "You"
                : shortKey(comment.authorPubkey)}
            </strong>
            <time dateTime={new Date(comment.createdAt * 1000).toISOString()}>
              {new Date(comment.createdAt * 1000).toLocaleDateString()}
            </time>
            {comment.pubkey === pubkey && (
              <button
                type="button"
                className="kb-icon"
                aria-label="Delete comment"
                disabled={busy}
                onClick={() => void run(() => remove(comment))}
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
          <p>{comment.content}</p>
          {comment.mentions.map((key) => (
            <small className="kb-tag" key={key}>
              @{shortKey(key)}
            </small>
          ))}
        </article>
      ))}
      {!fetchError && !items?.length && (
        <p className="kb-muted">
          {items ? "No comments yet." : "Loading comments…"}
        </p>
      )}
      {mayComment && (
        <form
          className="kb-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(post);
          }}
        >
          <label>
            Comment
            <textarea
              rows={2}
              required
              disabled={busy}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write a comment…"
            />
          </label>
          <div className="kb-actions">
            <select
              aria-label="Mention a board member"
              value=""
              disabled={busy}
              onChange={(e) =>
                setText(
                  (current) =>
                    current +
                    (current && !current.endsWith(" ") ? " " : "") +
                    "@" +
                    e.target.value +
                    " ",
                )
              }
            >
              <option value="">Mention a member</option>
              {people.map((key) => (
                <option value={key} key={key}>
                  {shortKey(key)}
                </option>
              ))}
            </select>
            <button className="kb-btn" disabled={busy || !text.trim()}>
              <Send size={14} />
              Send
            </button>
          </div>
        </form>
      )}
      <Fault>{error || fetchError}</Fault>
      {fetchError && (
        <button
          type="button"
          className="kb-btn"
          onClick={() => setReload((i) => i + 1)}
        >
          Retry comments
        </button>
      )}
    </section>
  );
}

function unique(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function CardDrawer(
  props: BoardViewProps & {
    card?: KanbanCard;
    initialStatus?: string;
    onClose: () => void;
  },
) {
  const { board, sdk, cards, card, pubkey, onClose, onRefresh } = props;
  const write = Boolean(pubkey && canEditCards(board, pubkey));
  const [baseVersion] = useState(card?.eventId);
  const [title, setTitle] = useState(card?.title ?? "");
  const [description, setDescription] = useState(card?.description ?? "");
  const [status, setStatus] = useState(
    card?.status ?? props.initialStatus ?? "",
  );
  const [labels, setLabels] = useState(card?.labels.join("\n") ?? "");
  const [assignees, setAssignees] = useState(card?.assignees.join("\n") ?? "");
  const [attachments, setAttachments] = useState(
    card?.attachments.join("\n") ?? "",
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { busy, error, run } = useAction();
  const stale = baseVersion !== card?.eventId;
  const columns = sortedColumns(board);
  const activeStatus = columns.some((c) => statusFor(board, c) === status);
  async function save() {
    if (!write || stale)
      throw new Error("Reopen the card to edit its latest version.");
    const refs = unique(attachments.split("\n"));
    if (
      refs.some(
        (value) => !card?.attachments.includes(value) && !webLink(value),
      )
    )
      throw new Error("Use an HTTP or HTTPS link for each new attachment.");
    if (!title.trim()) throw new Error("Enter a card title.");
    if (!activeStatus) throw new Error("Choose a column for this card.");
    const keys = unique(assignees.split(/[\s,]+/)).map(publicKey);
    const draft = {
      title: title.trim(),
      description: description.trim(),
      labels: unique(labels.split("\n")),
      assignees: unique(keys),
      attachments: refs,
      status,
    };
    if (card) {
      const ranks = cards
        .filter((c) => !c.binned && c.id !== card.id && c.status === status)
        .map((c) => c.rank)
        .sort((a, b) => a - b);
      await sdk.updateCard(board, card, {
        ...draft,
        rank:
          card.status === status ? card.rank : computeRank(ranks, ranks.length),
      });
    } else {
      await sdk.createCard(board, draft);
    }
    onClose();
    await onRefresh();
  }
  async function remove() {
    if (!write || !card || stale) return;
    if (card.pubkey === pubkey) await sdk.deleteCard(card);
    else await sdk.binCard(board, card);
    onClose();
    await onRefresh();
  }
  return (
    <BoardDialog
      drawer
      title={card ? "Card details" : "New card"}
      onClose={onClose}
      busy={busy}
    >
      <div className="kb-drawer-content">
        <form
          className="kb-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(save);
          }}
        >
          <fieldset disabled={!write || busy || stale}>
            <label>
              Title
              <input
                autoFocus
                required
                className="kb-title-input"
                value={title}
                placeholder="Card title"
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              Description
              <textarea
                rows={4}
                value={description}
                placeholder="Add a description…"
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <label>
              Column
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {!activeStatus && (
                  <option value={status}>{status || "Choose column"}</option>
                )}
                {columns.map((c) => (
                  <option key={c.id} value={statusFor(board, c)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Labels <small>(one per line)</small>
              <textarea
                rows={2}
                value={labels}
                onChange={(e) => setLabels(e.target.value)}
              />
            </label>
            <label>
              Assignees <small>(npub or hex key per line)</small>
              <textarea
                rows={2}
                spellCheck={false}
                value={assignees}
                onChange={(e) => setAssignees(e.target.value)}
              />
            </label>
            {write && (
              <select
                value=""
                aria-label="Add assignee from board"
                onChange={(e) =>
                  setAssignees(
                    unique([...assignees.split("\n"), e.target.value]).join(
                      "\n",
                    ),
                  )
                }
              >
                <option value="">Choose from board members</option>
                {roster(board).map((key) => (
                  <option key={key} value={key}>
                    {key === pubkey ? "You" : shortKey(key)}
                  </option>
                ))}
              </select>
            )}
            <label>
              <span>
                <Paperclip size={14} /> Attachment links{" "}
                <small>(one per line)</small>
              </span>
              <textarea
                rows={2}
                value={attachments}
                onChange={(e) => setAttachments(e.target.value)}
              />
            </label>
          </fieldset>
          {card?.attachments.map((value, i) => {
            const url = webLink(value);
            return url ? (
              <a
                key={i}
                className="kb-attachment"
                href={url}
                target="_blank"
                rel="noreferrer"
              >
                {value} <ExternalLink size={13} />
              </a>
            ) : (
              <span key={i} className="kb-attachment">
                {value}
              </span>
            );
          })}
          {Boolean(card?.links.length) && (
            <section>
              <h3>Linked cards</h3>
              {card?.links.map((link, i) => (
                <p key={i} className="kb-muted">
                  {link.forwardLabel} · {link.cardDTag}
                </p>
              ))}
            </section>
          )}
          <Fault>
            {stale
              ? "A collaborator updated this card. Close and reopen it to edit the latest version."
              : error}
          </Fault>
          {write &&
            (confirmDelete && card ? (
              <div className="kb-confirm">
                <p>
                  {card.pubkey === pubkey
                    ? "Publish a deletion for this card?"
                    : "Move this card to the bin for everyone?"}
                </p>
                <div className="kb-actions">
                  <button
                    type="button"
                    className="kb-btn"
                    disabled={busy}
                    onClick={() => setConfirmDelete(false)}
                  >
                    Cancel
                  </button>
                  <button
                    className="kb-btn kb-danger"
                    type="button"
                    disabled={busy || stale}
                    onClick={() => void run(remove)}
                  >
                    Confirm
                  </button>
                </div>
              </div>
            ) : (
              <div className="kb-dialog-foot">
                {card && (
                  <button
                    type="button"
                    className="kb-text-danger"
                    disabled={busy || stale}
                    onClick={() => setConfirmDelete(true)}
                  >
                    {card.pubkey === pubkey ? "Delete card" : "Bin card"}
                  </button>
                )}
                <button
                  type="submit"
                  className="kb-btn kb-primary"
                  disabled={busy || stale || !title.trim()}
                >
                  {busy ? "Saving…" : card ? "Save changes" : "Create card"}
                </button>
              </div>
            ))}
        </form>
        {card && board.isPrivate && <Comments {...props} card={card} />}
      </div>
    </BoardDialog>
  );
}
