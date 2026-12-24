/** Case-insensitive, numeric-aware alphabetical order for customization media. */
export function compareThemeNames(left: string, right: string): number {
  return left.localeCompare(right, 'en', { sensitivity: 'base', numeric: true });
}

export function sortThemesByName<T extends { readonly name: string }>(items: readonly T[]): T[] {
  return items.toSorted((left, right) => compareThemeNames(left.name, right.name));
}
