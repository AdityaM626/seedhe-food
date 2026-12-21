export function budgetLimit(value: unknown) {
  return value === "50" || value === "100" || value === "150" ? Number(value) * 100 : 0;
}

export function menuPicks(
  items: { id: string; soldOut: boolean }[],
  favorites: Set<string>,
  history: Map<string, number>,
) {
  const score = (id: string) => (favorites.has(id) ? 3 : 0) + (history.get(id) ?? 0);
  return items.filter(item => !item.soldOut && score(item.id) > 0)
    .sort((a, b) => score(b.id) - score(a.id)).slice(0, 3).map(item => item.id);
}
