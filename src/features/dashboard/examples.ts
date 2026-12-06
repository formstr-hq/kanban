import type { KanbanBoard, KanbanCard } from "@formstr/kanban-sdk";

export const defaultColumns = [
  { id: "backlog", name: "Backlog", order: 0 },
  { id: "todo", name: "To Do", order: 1 },
  { id: "doing", name: "In Progress", order: 2 },
  { id: "done", name: "Done", order: 3 },
];
const examples = [
  {
    id: "product-roadmap",
    title: "Product roadmap",
    description: "From early ideas to shipped features.",
    tasks: [
      ["Collect customer feedback", "Research"],
      ["Scope the next milestone", "Planning"],
      ["Prototype the new onboarding", "Design"],
      ["Publish the release notes", "Launch"],
      ["Review accessibility feedback", "Research"],
      ["Define the launch criteria", "Planning"],
    ],
  },
  {
    id: "design-studio",
    title: "Design studio",
    description: "A shared home for creative projects.",
    tasks: [
      ["Gather visual references", "Discovery"],
      ["Sketch the first concepts", "Design"],
      ["Review the identity system", "Review"],
      ["Hand off the asset library", "Delivery"],
      ["Explore color directions", "Design"],
    ],
  },
  {
    id: "sprint-planning",
    title: "Sprint planning",
    description: "Organize the next development cycle.",
    tasks: [
      ["Triage incoming issues", "Triage"],
      ["Estimate the sprint backlog", "Planning"],
      ["Build the search interface", "Engineering"],
      ["Review test coverage", "Quality"],
    ],
  },
];
// Illustrative records are isolated from the relay-backed workspace.
export const samples = examples.map((example, index) => {
  const pubkey = (index + 1).toString().padStart(64, "0");
  const board: KanbanBoard = {
    id: example.id,
    pubkey,
    eventId: "",
    title: example.title,
    description: example.description,
    columns: defaultColumns,
    maintainers: [],
    members: [],
    noZap: false,
    createdAt: 0,
    isPrivate: false,
    legacy: false,
    rawTags: [],
  };
  const cards: KanbanCard[] = example.tasks.map(([title, label], i) => ({
    id: example.id + "-" + (i + 1),
    title,
    description: "",
    labels: [label],
    pubkey,
    authorPubkey: pubkey,
    eventId: "",
    boardCoordinate: "30301:" + pubkey + ":" + board.id,
    rank: (i + 1) * 1024,
    status: defaultColumns[i % 4].name,
    attachments: [],
    assignees: [],
    binned: false,
    rotated: false,
    isPrivate: false,
    createdAt: 0,
    links: [],
    rawTags: [],
  }));
  return { board, cards, index };
});
