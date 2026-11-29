import type { Author, Category } from "../types";

export function resolveAuthorId(
  authorName: string,
  authors: Author[],
  addAuthor: (name: string) => string
): string | null {
  const trimmed = authorName.trim();
  if (!trimmed) return null;
  const existing = authors.find(
    (a) => a.name.toLowerCase() === trimmed.toLowerCase()
  );
  return existing ? existing.id : addAuthor(trimmed);
}

export function resolveCategoryId(
  options: {
    selectedCategoryId: string;
    isCreatingCategory: boolean;
    newCategoryName: string;
  },
  categories: Category[],
  addCategory: (name: string) => string
): string | null {
  if (options.isCreatingCategory && options.newCategoryName.trim()) {
    const trimmed = options.newCategoryName.trim();
    const existing = categories.find(
      (c) => c.name.toLowerCase() === trimmed.toLowerCase()
    );
    return existing ? existing.id : addCategory(trimmed);
  }
  return options.selectedCategoryId || null;
}
