export interface ExerciseAliasRow {
  id: string;
  name: string;
  name_key: string;
  aliases: string[] | null;
}

export interface AliasFix {
  id: string;
  nameKey: string;
  remove: string[];
  add: string[];
}

export interface AliasDelete {
  id: string;
  nameKey: string;
  canonicalId: string;
  canonicalNameKey: string;
}

export interface FinalExerciseRow extends Omit<ExerciseAliasRow, "aliases"> {
  aliases: string[];
}

export function validateAliasState(
  rows: ExerciseAliasRow[],
  deleteRow: AliasDelete,
  normalize: (value: string) => string,
): void {
  const canonical = new Map<string, ExerciseAliasRow>();
  const owners = new Map<string, Set<string>>();

  for (const row of rows) {
    const key = normalize(row.name_key);
    if (canonical.has(key)) {
      throw new Error(
        `два упражнения претендуют на канонический ключ ${key}: «${canonical.get(key)?.name}» и «${row.name}»`,
      );
    }
    canonical.set(key, row);

    for (const alias of row.aliases ?? []) {
      const aliasKey = normalize(alias);
      if (!aliasKey) continue;
      const ids = owners.get(aliasKey) ?? new Set<string>();
      ids.add(row.id);
      owners.set(aliasKey, ids);
    }
  }

  const ambiguous: string[] = [];
  const shadowed: string[] = [];

  for (const [key, ids] of owners) {
    if (ids.size > 1) {
      const names = rows.filter((row) => ids.has(row.id)).map((row) => row.name);
      ambiguous.push(`${key}: ${names.join(" | ")}`);
    }
    const canonicalRow = canonical.get(key);
    if (canonicalRow) {
      for (const id of ids) {
        if (id !== canonicalRow.id) {
          const row = rows.find((candidate) => candidate.id === id);
          shadowed.push(
            `${key}: alias у «${row?.name ?? id}», каноническое «${canonicalRow.name}»`,
          );
        }
      }
    }
  }

  if (ambiguous.length > 0) throw new Error(`остались неоднозначные алиасы:\n${ambiguous.join("\n")}`);
  if (shadowed.length > 0) throw new Error(`остались перекрытые алиасы:\n${shadowed.join("\n")}`);
  if (rows.some((row) => row.id === deleteRow.id)) {
    throw new Error(`дубль ${deleteRow.id} всё ещё существует`);
  }
}

export function buildAliasPlan(
  rows: ExerciseAliasRow[],
  fixes: AliasFix[],
  deleteRow: AliasDelete,
  normalize: (value: string) => string,
): FinalExerciseRow[] {
  const byId = new Map<string, ExerciseAliasRow>();
  for (const row of rows) {
    if (byId.has(row.id)) throw new Error(`дубль id в БД: ${row.id}`);
    byId.set(row.id, row);
  }

  const duplicate = byId.get(deleteRow.id);
  if (duplicate && duplicate.name_key !== deleteRow.nameKey) {
    throw new Error(
      `name_key дубля не совпал: ожидали ${deleteRow.nameKey}, получили ${duplicate.name_key}`,
    );
  }

  const finalRows: FinalExerciseRow[] = rows
    .filter((row) => row.id !== deleteRow.id)
    .map((row) => ({ ...row, aliases: [...(row.aliases ?? [])] }));

  if (duplicate) {
    const canonicalRow = finalRows.find((row) => row.id === deleteRow.canonicalId);
    if (!canonicalRow) {
      throw new Error(`не найдена каноническая запись ${deleteRow.canonicalId}`);
    }
    if (canonicalRow.name_key !== deleteRow.canonicalNameKey) {
      throw new Error(
        `name_key канонической записи не совпал: ожидали ${deleteRow.canonicalNameKey}, получили ${canonicalRow.name_key}`,
      );
    }

    for (const alias of duplicate.aliases ?? []) {
      const key = normalize(alias);
      if (!key) continue;
      const exists = canonicalRow.aliases.some(
        (candidate) => normalize(candidate) === key,
      );
      if (!exists) canonicalRow.aliases.push(alias);
    }
  }

  for (const fix of fixes) {
    const row = byId.get(fix.id);
    if (!row) throw new Error(`не найдена запись ${fix.id} (${fix.nameKey})`);
    if (row.name_key !== fix.nameKey) {
      throw new Error(
        `name_key не совпал для ${fix.id}: ожидали ${fix.nameKey}, получили ${row.name_key}`,
      );
    }

    const finalRow = finalRows.find((candidate) => candidate.id === fix.id);
    if (!finalRow) throw new Error(`не найдена финальная запись ${fix.id}`);

    for (const alias of fix.remove) {
      finalRow.aliases = finalRow.aliases.filter((candidate) => candidate !== alias);
    }
    for (const alias of fix.add) {
      if (!finalRow.aliases.includes(alias)) finalRow.aliases.push(alias);
    }
  }

  validateAliasState(finalRows, deleteRow, normalize);
  return finalRows;
}
