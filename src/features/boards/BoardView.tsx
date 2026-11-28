import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  canEditCards,
  type Column,
  type KanbanCard,
} from "@formstr/kanban-sdk";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Check,
  ChevronDown,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Globe2,
  GripVertical,
  Link2,
  LockKeyhole,
  Paperclip,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import { BoardSettings } from "./BoardSettings";
import { CardDrawer } from "./CardDrawer";
import { Members } from "./Members";
import {
  collectLabels,
  EMPTY_FILTER,
  filterCards,
  isFilterActive,
  unfilteredDropIndex,
} from "./cardFilter";
import {
  columnForCard,
  groupCardsByColumn,
  sortedColumns,
  statusFor,
} from "./columns";
import {
  Fault,
  roster,
  shortKey,
  useAction,
  type BoardViewProps,
} from "./shared";
import { resolveDropTarget, columnDroppableId } from "./dndMapping";
import "./board.css";

function CardTile({
  card,
  write,
  open,
}: {
  card: KanbanCard;
  write: boolean;
  open(): void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: "card:" + card.id, disabled: !write });
  return (
    <article
      ref={setNodeRef}
      className={"kb-tile" + (isDragging ? " kb-lifted" : "")}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <button type="button" className="kb-open-card" onClick={open}>
        {card.labels.length > 0 && (
          <span className="kb-tags">
            {card.labels.slice(0, 3).map((label) => (
              <span className="kb-tag" key={label}>
                {label}
              </span>
            ))}
          </span>
        )}
        <strong>{card.title || "Untitled card"}</strong>
        {card.description && (
          <span className="kb-card-description">{card.description}</span>
        )}
        {(card.attachments.length > 0 ||
          card.assignees.length > 0 ||
          card.links.length > 0) && (
          <span className="kb-card-meta">
            {card.attachments.length > 0 && (
              <span>
                <Paperclip size={13} />
                {card.attachments.length}
              </span>
            )}
            {card.links.length > 0 && (
              <span>
                <Link2 size={13} />
                {card.links.length}
              </span>
            )}
            {card.assignees.slice(0, 3).map((key) => (
              <span className="kb-avatar" key={key} title={shortKey(key)}>
                {key.slice(0, 2).toUpperCase()}
              </span>
            ))}
          </span>
        )}
      </button>
      {write && (
        <button
          type="button"
          className="kb-grip"
          {...attributes}
          {...listeners}
          aria-label={"Move " + card.title}
        >
          <GripVertical size={16} />
        </button>
      )}
    </article>
  );
}

function Lane({
  column,
  cards,
  write,
  add,
  open,
}: {
  column: Column;
  cards: KanbanCard[];
  write: boolean;
  add(): void;
  open(card: KanbanCard): void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: columnDroppableId(column.id),
  });
  const done = /done|complete|shipped/i.test(column.name);
  const progress = /progress|doing|active/i.test(column.name);
  const backlog = /backlog|inbox/i.test(column.name);
  const Icon = done
    ? CircleCheck
    : progress
      ? CircleDot
      : backlog
        ? CircleDashed
        : Circle;
  return (
    <section
      className={"kb-lane" + (isOver ? " kb-over" : "")}
      ref={setNodeRef}
      aria-label={column.name}
    >
      <header>
        <Icon
          className={done ? "kb-done" : progress ? "kb-progress" : "kb-muted"}
          size={16}
        />
        <h2>{column.name}</h2>
        <span className="kb-count">{cards.length}</span>
        {write && (
          <button
            className="kb-icon"
            onClick={add}
            aria-label={"Add card to " + column.name}
          >
            <Plus size={17} />
          </button>
        )}
      </header>
      <div className="kb-card-list">
        <SortableContext
          items={cards.map((card) => "card:" + card.id)}
          strategy={verticalListSortingStrategy}
        >
          {cards.map((card) => (
            <CardTile
              card={card}
              key={card.id}
              write={write}
              open={() => open(card)}
            />
          ))}
        </SortableContext>
      </div>
      {write && (
        <button className="kb-add-card" onClick={add}>
          <Plus size={15} />
          Add card
        </button>
      )}
    </section>
  );
}

export function BoardView(props: BoardViewProps) {
  const { board, cards, pubkey, sdk, onRefresh } = props;
  const { boardId = "", cardId } = useParams();
  const path = "/boards/" + encodeURIComponent(boardId);
  const navigate = useNavigate();
  const [panel, setPanel] = useState<"settings" | "members" | null>(null);
  const [createStatus, setCreateStatus] = useState<string>();
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dragging, setDragging] = useState("");
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useAction();
  const columns = sortedColumns(board);
  const live = cards.filter((card) => !card.binned);
  const visible = filterCards(live, filter, pubkey);
  const grouped = groupCardsByColumn(board, visible);
  const allGroups = groupCardsByColumn(board, live);
  const orphans = visible.filter((card) => !columnForCard(board, card));
  const current = cardId && live.find((card) => card.id === cardId);
  const write = Boolean(pubkey && canEditCards(board, pubkey));
  const owner = pubkey === board.pubkey;
  const labels = collectLabels(live);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  function open(card: KanbanCard) {
    navigate(path + "/cards/" + encodeURIComponent(card.id));
  }
  function closeCard() {
    setCreateStatus(undefined);
    if (cardId) navigate(path, { replace: true });
  }
  async function move(event: DragEndEvent) {
    setDragging("");
    if (!write || !event.over) return;
    const active = String(event.active.id);
    const over = String(event.over.id);
    // Resolve the visible placement, then anchor it within the complete column.
    const activeRect = event.active.rect.current.translated;
    const targetRect = event.over.rect;
    const below =
      activeRect &&
      activeRect.top + activeRect.height / 2 >
        targetRect.top + targetRect.height / 2;
    const keyboardDown =
      event.activatorEvent instanceof KeyboardEvent &&
      activeRect &&
      event.active.rect.current.initial &&
      activeRect.top > event.active.rect.current.initial.top;
    const destination = resolveDropTarget({
      activeId: active,
      overId: over,
      after: Boolean(below || keyboardDown),
      cardIdsByColumn: Object.fromEntries(
        Object.entries(grouped).map(([id, items]) => [
          id,
          items.map((card) => "card:" + card.id),
        ]),
      ),
    });
    const column =
      destination && columns.find((c) => c.id === destination.columnId);
    if (column && destination) {
      const id = active.slice(5);
      const index = unfilteredDropIndex(
        allGroups[column.id].filter((card) => card.id !== id),
        grouped[column.id].filter((card) => card.id !== id),
        destination.index,
      );
      await sdk.moveCard(board, live, id, statusFor(board, column), index);
      await onRefresh();
    }
  }
  async function copyLink() {
    await navigator.clipboard.writeText(
      new URL(path, window.location.origin).href,
    );
    setCopied(true);
  }
  return (
    <main className="kb-board">
      <div className="kb-board-head">
        <div>
          <div className="kb-eyebrow">
            {board.isPrivate ? <LockKeyhole size={13} /> : <Globe2 size={13} />}
            {boardId.startsWith("sample-")
              ? "Example board"
              : board.isPrivate
                ? "Private board"
                : "Public board"}
          </div>
          <h1>{board.title || "Untitled board"}</h1>
          {board.description && (
            <p className="kb-board-description">{board.description}</p>
          )}
        </div>
        <div className="kb-head-actions">
          <button className="kb-btn" onClick={() => setPanel("members")}>
            <Users size={16} />
            Members <span className="kb-count">{roster(board).length}</span>
          </button>
          <button className="kb-btn" onClick={() => void run(copyLink)}>
            {copied ? <Check size={16} /> : <Link2 size={16} />}{" "}
            {copied ? "Link copied" : "Share link"}
          </button>
          {owner && (
            <button
              className="kb-btn kb-square"
              aria-label="Board settings"
              title="Board settings"
              onClick={() => setPanel("settings")}
            >
              <Settings2 size={17} />
            </button>
          )}
        </div>
      </div>
      <div className="kb-tools">
        <label className="kb-search">
          <Search size={16} />
          <input
            type="search"
            aria-label="Search cards"
            placeholder="Search cards"
            value={filter.query}
            onChange={(e) => setFilter({ ...filter, query: e.target.value })}
          />
        </label>
        <button
          className={"kb-btn" + (filtersOpen ? " kb-active" : "")}
          onClick={() => setFiltersOpen(!filtersOpen)}
          aria-expanded={filtersOpen}
        >
          <SlidersHorizontal size={15} />
          Filters
          <ChevronDown size={14} />
        </button>
        {isFilterActive(filter) && (
          <button className="kb-clear" onClick={() => setFilter(EMPTY_FILTER)}>
            <X size={14} />
            Clear
          </button>
        )}
        <span className="kb-tool-stats">
          {visible.length} {visible.length === 1 ? "card" : "cards"}
        </span>
      </div>
      {filtersOpen && (
        <div className="kb-filters">
          {pubkey && (
            <button
              aria-pressed={filter.assignedToMe}
              onClick={() =>
                setFilter({ ...filter, assignedToMe: !filter.assignedToMe })
              }
            >
              Assigned to me
            </button>
          )}
          <button
            aria-pressed={filter.unassigned}
            onClick={() =>
              setFilter({ ...filter, unassigned: !filter.unassigned })
            }
          >
            Unassigned
          </button>
          {labels.map((label) => (
            <button
              key={label}
              aria-pressed={filter.labels.includes(label)}
              onClick={() =>
                setFilter({
                  ...filter,
                  labels: filter.labels.includes(label)
                    ? filter.labels.filter((l) => l !== label)
                    : [...filter.labels, label],
                })
              }
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <Fault>{error}</Fault>
      {busy && (
        <p role="status" className="kb-muted">
          Working…
        </p>
      )}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={(e) => setDragging(String(e.active.id).slice(5))}
        onDragEnd={(event) => void run(() => move(event))}
        onDragCancel={() => setDragging("")}
      >
        <div className="kb-lanes">
          {columns.map((column) => (
            <Lane
              key={column.id}
              column={column}
              cards={grouped[column.id]}
              write={write && !busy}
              open={open}
              add={() => setCreateStatus(statusFor(board, column))}
            />
          ))}
          {owner && (
            <button
              className="kb-new-column"
              onClick={() => setPanel("settings")}
            >
              <Plus size={16} />
              Manage columns
            </button>
          )}
        </div>
        <DragOverlay>
          {dragging ? (
            <div className="kb-drag-overlay">
              {live.find((card) => card.id === dragging)?.title}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      {orphans.length > 0 && (
        <section className="kb-unplaced">
          <h2>Cards without a column</h2>
          <p className="kb-muted">Open a card to choose its column.</p>
          {orphans.map((card) => (
            <button className="kb-btn" key={card.id} onClick={() => open(card)}>
              {card.title || "Untitled card"}
            </button>
          ))}
        </section>
      )}
      {panel === "settings" && owner && (
        <BoardSettings {...props} onClose={() => setPanel(null)} />
      )}
      {panel === "members" && (
        <Members {...props} onClose={() => setPanel(null)} />
      )}
      {(current || createStatus !== undefined) && (
        <CardDrawer
          {...props}
          key={current ? current.id : "new"}
          card={current || undefined}
          initialStatus={createStatus}
          onClose={closeCard}
        />
      )}
      {cardId && !current && (
        <p className="kb-fault" role="status">
          This card is unavailable.{" "}
          <button className="kb-clear" onClick={closeCard}>
            Return to board
          </button>
        </p>
      )}
    </main>
  );
}
