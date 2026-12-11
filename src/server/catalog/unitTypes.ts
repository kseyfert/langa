// Типы заданий юнита (catalog-spec.md §3). Без server-only и базы: зовут и планировщик, и каталог, и evals.

/** Типы юнита: типы области в её порядке, урезанные списком юнита; пустой список — все типы области. Чужие значения не действуют. */
export function unitTypes<T extends string>(area: readonly T[], unit: readonly string[]): T[] {
    return unit.length ? area.filter((t) => unit.includes(t)) : [...area];
}

/** Значения units.types, которых нет среди типов области: они игнорируются, checkContent о них предупреждает. */
export function extraTypes(area: readonly string[], unit: readonly string[]): string[] {
    return unit.filter((t) => !area.includes(t));
}
