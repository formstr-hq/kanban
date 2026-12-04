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
  Plus,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRelayRead } from "../../app/useRelayRead";
import { PersonAvatar, PersonName } from "../../components/NostrProfile";
import { AssigneePicker } from "./AssigneePicker";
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
  observe,
  pubkey,
  revision,
  loadingCards,
  card,
}: BoardViewProps & { card: KanbanCard }) {
  const [fallbackItems, setItems] = useState<KanbanComment[]>();
  const [text, setText] = useState("");
  const [reload, setReload] = useState(0);
  const [fallbackError, setFetchError] = useState("");
  const watchComments = useMemo(
    () => observe?.((reader) => reader.fetchComments(board, card.id)) ?? null,
    [observe, board, card.id],
  );
  const stream = useRelayRead(watchComments, []);
  const items = observe ? stream.data : fallbackItems;
  const loading = observe ? stream.loading : !items;
  const fetchError = observe ? stream.error : fallbackError;
  const refresh = () => {
    if (observe) void stream.refresh();
    else setReload((value) => value + 1);
  };
  const { busy, error, run } = useAction();
  const people = roster(board);
  const mayComment = !loadingCards && Boolean(pubkey && canComment(board, pubkey));
  useEffect(() => {
    if (observe) return;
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
  }, [observe, sdk, board, card.id, revision, reload]);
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
    if (!observe)
      setItems((current) => [
        ...(current ?? []).filter((item) => item.id !== saved.id),
        saved,
      ]);
    setText("");
    refresh();
  }
  async function remove(comment: KanbanComment) {
    if (loadingCards || comment.pubkey !== pubkey) return;
    await sdk.deleteComment(comment);
    if (!observe)
      setItems((current) => current?.filter((item) => item.id !== comment.id));
    refresh();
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
            <PersonAvatar pubkey={comment.authorPubkey} />
            <strong>
              <PersonName
                pubkey={comment.authorPubkey}
                you={comment.authorPubkey === pubkey}
              />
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
              @<PersonName pubkey={key} />
            </small>
          ))}
        </article>
      ))}
      {!fetchError && !items?.length && (
        <p className="kb-muted">
          {loading ? "Loading comments…" : "No comments yet."}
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
                  <PersonName pubkey={key} />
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
          onClick={refresh}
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
  const write = !props.loadingCards && Boolean(pubkey && canEditCards(board, pubkey));
  const [baseVersion] = useState(card?.eventId);
  const [title, setTitle] = useState(card?.title ?? "");
  const [description, setDescription] = useState(card?.description ?? "");
  const [status, setStatus] = useState(
    card?.status ?? props.initialStatus ?? "",
  );
  const [labels, setLabels] = useState(card?.labels.join("\n") ?? "");
  const [assignees, setAssignees] = useState(() =>
    unique((card?.assignees ?? []).map((value) => {
      try {
        return publicKey(value);
      } catch {
        return value;
      }
    })),
  );
  const [pickingAssignees, setPickingAssignees] = useState(false);
  const [attachments, setAttachments] = useState(() =>
    (card?.attachments ?? []).map((value, id) => ({ id, value })),
  );
  const nextAttachmentId = useRef(card?.attachments.length ?? 0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { busy, error, run } = useAction();
  const stale = baseVersion !== card?.eventId;
  const columns = sortedColumns(board);
  const activeStatus = columns.some((c) => statusFor(board, c) === status);
  async function save() {
    if (!write || stale)
      throw new Error("Reopen the card to edit its latest version.");
    const refs = unique(attachments.map(({ value }) => value));
    if (
      refs.some(
        (value) => !card?.attachments.includes(value) && !webLink(value),
      )
    )
      throw new Error("Use an HTTP or HTTPS link for each new attachment.");
    if (!title.trim()) throw new Error("Enter a card title.");
    if (!activeStatus) throw new Error("Choose a column for this card.");
    const draft = {
      title: title.trim(),
      description: description.trim(),
      labels: unique(labels.split("\n")),
      assignees: unique(assignees.map(publicKey)),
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
  const editor = (
    <BoardDialog
      className="kb-card-dialog"
      dismissOnBackdrop
      title={card ? "Card details" : "New card"}
      onClose={onClose}
      busy={busy}
    >
      <div className="kb-dialog-body">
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
            <section className="kb-assignees">
              <div className="kb-assignees-head">
                <h3>Assignees</h3>
                {write && (
                  <button
                    type="button"
                    className="kb-btn"
                    aria-haspopup="dialog"
                    onClick={() => setPickingAssignees(true)}
                  >
                    <Plus size={16} aria-hidden="true" />
                    Add assignees
                  </button>
                )}
              </div>
              {assignees.length ? (
                <ul className="kb-assignee-chips">
                  {assignees.map((key) => (
                    <li key={key}>
                      <PersonAvatar pubkey={key} />
                      <span>
                        <PersonName pubkey={key} you={key === pubkey} />
                      </span>
                      {write && (
                        <button
                          className="kb-icon"
                          type="button"
                          aria-label={
                            key === pubkey
                              ? "Remove yourself as assignee"
                              : `Remove assignee ${shortKey(key)}`
                          }
                          onClick={() =>
                            setAssignees((current) => current.filter((item) => item !== key))
                          }
                        >
                          <X size={13} aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className="kb-muted">No assignees</p>}
            </section>
            <section className="kb-attachments">
              <div className="kb-attachments-head">
                <h3><Paperclip size={15} aria-hidden="true" /> Attachment links</h3>
                {write && (
                  <button
                    type="button"
                    className="kb-btn"
                    onClick={() => {
                      const id = nextAttachmentId.current++;
                      setAttachments((current) => [...current, { id, value: "" }]);
                    }}
                  >
                    <Plus size={16} aria-hidden="true" />
                    Add link
                  </button>
                )}
              </div>
              {!attachments.length && <p className="kb-muted">No attachment links</p>}
              {attachments.map(({ id, value }, index) => {
                const url = webLink(value);
                const number = index + 1;
                if (!write)
                  return url ? (
                    <a
                      key={id}
                      className="kb-attachment"
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {value} <ExternalLink size={13} aria-hidden="true" />
                    </a>
                  ) : (
                    <span key={id} className="kb-attachment">{value}</span>
                  );
                return (
                  <div key={id} className="kb-attachment-row">
                    <input
                      autoFocus={id >= (card?.attachments.length ?? 0)}
                      aria-label={`Attachment link ${number}`}
                      inputMode="url"
                      placeholder="https://example.com"
                      spellCheck={false}
                      value={value}
                      onChange={(event) => {
                        const value = event.target.value;
                        setAttachments((current) => current.map((row) =>
                          row.id === id ? { ...row, value } : row,
                        ));
                      }}
                    />
                    {url && (
                      <a
                        className="kb-icon"
                        aria-label={`Open attachment link ${number}`}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink size={15} aria-hidden="true" />
                      </a>
                    )}
                    <button
                      type="button"
                      className="kb-icon"
                      aria-label={`Remove attachment link ${number}`}
                      onClick={() =>
                        setAttachments((current) => current.filter((row) => row.id !== id))
                      }
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </section>
          </fieldset>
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
  return (
    <>
      {editor}
      {pickingAssignees && (
        <AssigneePicker
          board={board}
          pubkey={pubkey}
          assignees={assignees}
          onClose={() => setPickingAssignees(false)}
          onApply={(keys) => {
            setAssignees(keys);
            setPickingAssignees(false);
          }}
        />
      )}
    </>
  );
}
