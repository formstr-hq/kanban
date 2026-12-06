export const sortOptions = [
  { id: "edited", label: "Last edited" },
  { id: "title", label: "Title, A–Z" },
  { id: "created", label: "Date created" },
] as const;

export type WorkspaceSort = (typeof sortOptions)[number]["id"];

type Sortable = { title: string; createdAt: number; firstKnownAt?: number };

export function compareWorkspaceItems(sort: WorkspaceSort, a: Sortable, b: Sortable) {
  if (sort === "title")
    return a.title.localeCompare(b.title, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  if (sort === "created")
    return (b.firstKnownAt ?? b.createdAt) - (a.firstKnownAt ?? a.createdAt);
  return b.createdAt - a.createdAt;
}
