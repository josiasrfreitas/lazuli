import type { RouterOutputs } from "@lazuli/api";
import { normalizeSearch } from "@lazuli/domain";

type Book = { id: string; label: string; description: string };

export function materialBookOptions(
  stages: RouterOutputs["finance"]["contractMaterialOptions"] | undefined,
): Book[] {
  return (stages ?? []).map((stage) => ({
    id: stage.id,
    label: `${stage.name} · ${stage.internalCode}`,
    description: stage.track.name,
  }));
}

export function availableMaterialBooks(
  books: Book[],
  { selected, id, query }: { selected: string[]; id: string; query: string },
): Book[] {
  const term = normalizeSearch(query);
  return books.filter(
    (book) =>
      (book.id === id || !selected.includes(book.id)) &&
      normalizeSearch(`${book.label} ${book.description}`).includes(term),
  );
}
