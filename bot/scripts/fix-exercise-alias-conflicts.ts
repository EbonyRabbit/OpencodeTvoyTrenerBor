/**
 * Чистка конфликтов алиасов библиотеки упражнений.
 *
 * Что делает:
 *   - убирает общие алиасы у вариантов, оставляя их у канонического упражнения;
 *   - переносит алиас с опечаткой на правильную запись и удаляет дубль.
 *
 * По умолчанию dry-run. Для записи:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/fix-exercise-alias-conflicts.ts --apply
 *
 * Перед записью создаётся backup всех упражнений. Скрипт меняет только aliases
 * и удаляет ровно одну запись-дубль; остальные поля не трогаются.
 */
import "dotenv/config";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { supabaseAdmin } from "../src/lib/supabase-admin.js";
import { normalizeExerciseName } from "../src/lib/exercise-library.js";
import {
  buildAliasPlan,
  validateAliasState,
  type AliasFix,
  type ExerciseAliasRow,
} from "../src/lib/exercise-alias-plan.js";
import { fetchAllExerciseRows } from "./lib/exercise-rows.js";

type ExerciseRow = ExerciseAliasRow;

const APPLY = process.argv.includes("--apply");
const JSON_OUTPUT = process.argv.includes("--json");
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

const ROW_SELECT = "id, name, name_key, aliases";

const ALIAS_FIXES: AliasFix[] = [
  {
    id: "e7b61fad-628c-4cb6-8f87-1a4a34e63e72",
    nameKey: "брусьясвесом",
    remove: ["Брусья", "Отжимания на брусьях", "Dips"],
    add: ["Dips с весом", "Отжимания на брусьях с весом"],
  },
  {
    id: "d5f31b79-086f-41dc-bf3b-ac120b223bc7",
    nameKey: "наружнаяротацияплечакабельстоя",
    remove: ["Отведение плеча наружу (кабель лёжа)", "Отведение плеча наружу кабель лежа"],
    add: ["standing external rotation", "Наружная ротация плеча"],
  },
  {
    id: "a8fb64e0-7e1b-4237-8da3-fd2d59103e83",
    nameKey: "отведениеплечанаружукабельлежа",
    remove: ["external rotation cable", "ER плеча"],
    add: [
      "lying external rotation",
      "ER плеча лёжа",
      "Отведение плеча наружу кабель лежа",
    ],
  },
  {
    id: "a2f697a5-eead-4266-b3c2-6a9c55d1d3f3",
    nameKey: "ягодичныймостиксгантелью",
    remove: ["Ягодичный мост с отягощением"],
    add: [],
  },
  {
    id: "4931c288-39d4-4d3b-a98e-7d7c6dfe535d",
    nameKey: "планка",
    remove: ["Планка боковая", "Боковая планка"],
    add: [],
  },
  {
    id: "b5e204c7-510c-40a6-a3f1-e47ea4b73ca7",
    nameKey: "односторонняярумынскаятяга",
    remove: [],
    add: ["Односторонняя румянская тяга"],
  },
];

const DELETE_ROW = {
  id: "ae3dd03e-dfb8-480e-8e05-cb5efda24d37",
  nameKey: "односторонняярумянскаятяга",
  canonicalId: "b5e204c7-510c-40a6-a3f1-e47ea4b73ca7",
  canonicalNameKey: "односторонняярумынскаятяга",
};

function fail(message: string): never {
  console.error(`ОШИБКА: ${message}`);
  process.exit(1);
}

function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((item) => set.has(item));
}

async function writeBackup(): Promise<{ path: string; count: number }> {
  let backupRows: unknown[];
  try {
    backupRows = await fetchAllExerciseRows(supabaseAdmin);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const backupPath = join(SCRIPT_DIR, `exercises-alias-backup-${stamp}.json`);
  writeFileSync(backupPath, JSON.stringify(backupRows, null, 2), { flag: "wx" });
  return { path: backupPath, count: backupRows.length };
}

async function main(): Promise<void> {
  let rows: ExerciseRow[];
  try {
    rows = await fetchAllExerciseRows<ExerciseRow>(supabaseAdmin, ROW_SELECT);
  } catch (error) {
    fail(`не удалось загрузить упражнения: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (rows.length === 0) fail("библиотека упражнений пуста");

  let finalRows: ReturnType<typeof buildAliasPlan>;
  try {
    finalRows = buildAliasPlan(rows, ALIAS_FIXES, DELETE_ROW, normalizeExerciseName);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  const finalById = new Map(finalRows.map((row) => [row.id, row]));
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const changes: { id: string; name: string; before: string[]; after: string[] }[] = [];

  for (const [id, finalRow] of finalById) {
    const row = rowsById.get(id);
    if (!row) fail(`в плане появилась неизвестная запись ${id}`);
    if (!sameSet(finalRow.aliases, row.aliases ?? [])) {
      changes.push({
        id: row.id,
        name: row.name,
        before: [...(row.aliases ?? [])].sort(),
        after: [...finalRow.aliases].sort(),
      });
    }
  }

  const needsDelete = rows.some((row) => row.id === DELETE_ROW.id);
  if (changes.length === 0 && !needsDelete) {
    console.log("Изменений нет: алиасы уже в целевом состоянии, дубль отсутствует.");
    return;
  }

  if (!APPLY) {
    console.log("DRY-RUN. Для записи добавьте --apply.");
    for (const change of changes) {
      console.log(`\n${change.name} (${change.id})`);
      console.log(`  было:  ${change.before.join(", ")}`);
      console.log(`  стало: ${change.after.join(", ")}`);
    }
    if (needsDelete) {
      console.log(`\nУдаление дубля: ${DELETE_ROW.nameKey} (${DELETE_ROW.id})`);
    }
    if (JSON_OUTPUT) {
      console.log(JSON.stringify({ changes, deleteId: needsDelete ? DELETE_ROW.id : null }, null, 2));
    }
    return;
  }

  const backup = await writeBackup();
  console.log(`Backup: ${backup.path} (${backup.count} rows)`);

  for (const change of changes) {
    const after = finalById.get(change.id)!.aliases;
    const { error: updateError, count } = await supabaseAdmin
      .from("exercises")
      .update({ aliases: after }, { count: "exact" })
      .eq("id", change.id)
      .eq("name_key", rows.find((row) => row.id === change.id)!.name_key);
    if (updateError) fail(`не удалось обновить алиасы ${change.name}: ${updateError.message}`);
    if (count !== 1) fail(`обновление ${change.name} затронуло ${count ?? 0} строк вместо 1`);
    console.log(`updated: ${change.name}`);
  }

  if (needsDelete) {
    const { error: deleteError, count: deleteCount } = await supabaseAdmin
      .from("exercises")
      .delete({ count: "exact" })
      .eq("id", DELETE_ROW.id)
      .eq("name_key", DELETE_ROW.nameKey);
    if (deleteError) fail(`не удалось удалить дубль: ${deleteError.message}`);
    if (deleteCount !== 1) fail(`удаление дубля затронуло ${deleteCount ?? 0} строк вместо 1`);
    console.log(`deleted: ${DELETE_ROW.id}`);
  }

  let verifiedRows: ExerciseRow[];
  try {
    verifiedRows = await fetchAllExerciseRows<ExerciseRow>(supabaseAdmin, ROW_SELECT);
  } catch (error) {
    fail(`не удалось перечитать упражнения: ${error instanceof Error ? error.message : String(error)}`);
  }
  for (const [id, expected] of finalById) {
    const actual = verifiedRows.find((row) => row.id === id);
    if (!actual) fail(`после записи пропала запись ${id}`);
    if (!sameSet(actual.aliases ?? [], expected.aliases)) {
      fail(`после записи алиасы ${actual.name} не совпали с ожидаемыми`);
    }
  }
  try {
    validateAliasState(verifiedRows, DELETE_ROW, normalizeExerciseName);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  const deleted = needsDelete ? 1 : 0;
  console.log(`\nГотово. Обновлено записей: ${changes.length}, удалён дубль: ${deleted}.`);
  console.log("Неоднозначных/перекрытых алиасов не осталось.");
  if (JSON_OUTPUT) {
    console.log(JSON.stringify({ updated: changes.length, deleted, backupPath: backup.path }, null, 2));
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
