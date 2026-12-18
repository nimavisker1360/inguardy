type Choice = {
  id: string;
  userId?: string | null;
  libraryKey?: string | null;
  title: string;
  isActive?: boolean;
};
export const templateOrigin = (item: Pick<Choice, "userId">) =>
  item.userId ? "My Template" : "System Template";

// The original default and the seed shipped with the library have different IDs and wording.
// Keep existing links intact and never fold a personal copy into the public catalogue.
export function templateChoices<T extends Choice>(items: T[], linked: string[] = []) {
  const psychology = items.filter(
    (t) => !t.userId && t.isActive !== false && t.title.trim().toLowerCase() === "psychology checklist",
  );
  const canonical = psychology.find((t) => t.libraryKey === "psychology");
  if (!canonical) return items;
  const chosen = psychology.find((t) => linked.includes(t.id)) ?? canonical;
  return items.filter((t) => !psychology.includes(t) || t.id === chosen.id || linked.includes(t.id));
}
