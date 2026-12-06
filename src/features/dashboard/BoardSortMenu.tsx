import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, ListFilter } from "lucide-react";

import { sortOptions, type WorkspaceSort } from "./workspaceSort";

export function BoardSortMenu({
  value,
  onChange,
  items = "boards",
}: {
  value: WorkspaceSort;
  onChange: (value: WorkspaceSort) => void;
  items?: "boards" | "tasks";
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useId();
  const selected = sortOptions.find(({ id }) => id === value)!;

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", closeOutside);
    return () => window.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div
      className="board-sort"
      ref={root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="workspace-control board-sort-trigger"
        aria-label={`Sort ${items}: ${selected.label}`}
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((value) => !value)}
      >
        <ListFilter size={17} aria-hidden="true" />
        <span>{selected.label}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <div className="board-sort-panel" id={panel} hidden={!open}>
        {sortOptions.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === value}
            onClick={() => {
              onChange(id);
              close();
            }}
          >
            <Check size={16} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
