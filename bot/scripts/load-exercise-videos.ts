/**
 * Загрузка YouTube-ссылок в библиотеку упражнений.
 *
 * Обновляет только exercises.video_url, строго по id. По умолчанию dry-run.
 *
 * Run from bot/:
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/load-exercise-videos.ts
 *   DOTENV_CONFIG_PATH=.env.local npx tsx scripts/load-exercise-videos.ts --apply
 *
 * Flags:
 *   --input <path>  JSON-файл со ссылками (default: scripts/exercise-videos.json)
 *   --apply         записать изменения в БД
 *   --overwrite     заменить уже заполненный video_url
 *   --limit <n>     обработать только первые n записей
 *   --json          вывести машинно-читаемый итог
 */
import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { supabaseAdmin } from "../src/lib/supabase-admin.js";
import {
  buildExerciseVideoPlan,
  canonicalYouTubeUrl,
  type ExerciseVideoEntry as VideoEntry,
  type ExerciseVideoPlanItem as PlanItem,
  type ExerciseVideoRow as ExerciseRow,
} from "../src/lib/exercise-video.js";
import { fetchAllExerciseRows } from "./lib/exercise-rows.js";

const APPLY = process.argv.includes("--apply");
const OVERWRITE = process.argv.includes("--overwrite");
const JSON_OUTPUT = process.argv.includes("--json");
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_KEYS = new Set(["id", "name_key", "name", "video_url"]);

function fail(message: string): never {
  console.error(`ОШИБКА: ${message}`);
  process.exit(1);
}

function argValue(flag: string): string | null {
  const withEquals = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  if (withEquals) {
    const value = withEquals.slice(flag.length + 1);
    if (!value) fail(`${flag} требует значение`);
    return value;
  }
  const index = process.argv.indexOf(flag);
  if (index === -1) return null;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) fail(`${flag} требует значение`);
  return value;
}

function loadInput(): VideoEntry[] {
  const inputPath = argValue("--input") ?? join(SCRIPT_DIR, "exercise-videos.json");
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(inputPath, "utf8"));
  } catch (error) {
    fail(`не удалось прочитать ${inputPath}: ${error instanceof Error ? error.message : error}`);
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    fail(`${inputPath}: ожидается непустой JSON-массив`);
  }

  const limitRaw = argValue("--limit");
  const limit = limitRaw ? Number(limitRaw) : raw.length;
  if (!Number.isInteger(limit) || limit < 1) fail(`--limit должен быть положительным числом`);

  const entries = raw.slice(0, limit).map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      fail(`запись #${index + 1}: ожидается объект`);
    }
    const object = item as Record<string, unknown>;
    for (const key of Object.keys(object)) {
      if (!ALLOWED_KEYS.has(key)) fail(`запись #${index + 1}: неизвестное поле «${key}»`);
    }

    const id = typeof object.id === "string" ? object.id.trim() : "";
    const nameKey = typeof object.name_key === "string" ? object.name_key.trim() : "";
    const name = typeof object.name === "string" ? object.name.trim() : undefined;
    const videoUrl = typeof object.video_url === "string" ? object.video_url.trim() : "";

    if (!UUID_RE.test(id)) fail(`запись #${index + 1}: некорректный id`);
    if (!nameKey) fail(`запись #${index + 1}: пустой name_key`);
    if (!videoUrl) fail(`запись #${index + 1}: пустой video_url`);
    if (videoUrl.length > 500) fail(`запись #${index + 1}: video_url длиннее 500 символов`);

    const canonical = canonicalYouTubeUrl(videoUrl);
    if (!canonical) {
      fail(`запись #${index + 1}: ожидается публичная https-ссылка на YouTube-видео`);
    }

    return { id, name_key: nameKey, name, video_url: canonical };
  });

  const ids = new Set<string>();
  const urls = new Map<string, string>();
  for (const entry of entries) {
    if (ids.has(entry.id)) fail(`дубль id в input: ${entry.id}`);
    ids.add(entry.id);
    const previous = urls.get(entry.video_url);
    if (previous && previous !== entry.id) {
      console.warn(`ВНИМАНИЕ: одна ссылка на разные упражнения: ${entry.video_url}`);
    }
    urls.set(entry.video_url, entry.id);
  }

  return entries;
}

async function loadRows(ids: string[]): Promise<Map<string, ExerciseRow>> {
  const { data, error } = await supabaseAdmin
    .from("exercises")
    .select("id, name, name_key, video_url")
    .in("id", ids);
  if (error) fail(`не удалось загрузить упражнения: ${error.message}`);

  const rows = (data ?? []) as ExerciseRow[];
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const id of ids) {
    if (!byId.has(id)) fail(`упражнение ${id} не найдено`);
  }
  return byId;
}

function buildPlan(entries: VideoEntry[], rows: Map<string, ExerciseRow>): PlanItem[] {
  try {
    return buildExerciseVideoPlan(entries, rows, OVERWRITE);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

async function writeBackup(): Promise<{ path: string; count: number }> {
  let rows: unknown[];
  try {
    rows = await fetchAllExerciseRows(supabaseAdmin);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const backupPath = join(SCRIPT_DIR, `exercises-video-backup-${stamp}.json`);
  writeFileSync(backupPath, JSON.stringify(rows, null, 2), { flag: "wx" });
  return { path: backupPath, count: rows.length };
}

async function applyPlan(plan: PlanItem[]): Promise<void> {
  const updates = plan.filter((item) => item.action === "update");
  if (updates.length === 0) return;

  const backup = await writeBackup();
  console.log(`Backup: ${backup.path} (${backup.count} rows)`);

  for (const item of updates) {
    const { error, count } = await supabaseAdmin
      .from("exercises")
      .update({ video_url: item.videoUrl }, { count: "exact" })
      .eq("id", item.entry.id)
      .eq("name_key", item.entry.name_key);
    if (error) fail(`не удалось обновить ${item.row.name}: ${error.message}`);
    if (count !== 1) fail(`обновление ${item.row.name} затронуло ${count ?? 0} строк вместо 1`);
    console.log(`updated: ${item.row.name}`);
  }

  const afterRows = await loadRows(plan.map((item) => item.entry.id));
  for (const item of plan) {
    const actual = afterRows.get(item.entry.id)!;
    const expected = item.action === "skip" ? item.row.video_url : item.videoUrl;
    if (actual.video_url !== expected) {
      fail(`после записи video_url не совпал у ${item.row.name}`);
    }
  }

  let allRows: Array<{ id: string; video_url: string | null }>;
  try {
    allRows = await fetchAllExerciseRows<{ id: string; video_url: string | null }>(
      supabaseAdmin,
      "id, video_url",
    );
  } catch (error) {
    fail(`не удалось проверить покрытие: ${error instanceof Error ? error.message : String(error)}`);
  }
  const covered = allRows.filter((row) => row.video_url).length;
  console.log(`\nПокрытие видео: ${covered}/${allRows.length}`);
}

async function main(): Promise<void> {
  const entries = loadInput();
  const rows = await loadRows(entries.map((entry) => entry.id));
  const plan = buildPlan(entries, rows);

  const update = plan.filter((item) => item.action === "update");
  const unchanged = plan.filter((item) => item.action === "unchanged");
  const skipped = plan.filter((item) => item.action === "skip");

  if (!APPLY) {
    console.log("DRY-RUN. Для записи добавьте --apply.");
  }
  for (const item of plan) {
    const current = item.row.video_url ?? "—";
    console.log(
      `${item.action.padEnd(9)} ${item.row.name}: ${current} -> ${item.videoUrl}`,
    );
  }

  if (APPLY) {
    await applyPlan(plan);
  }

  const summary = {
    dryRun: !APPLY,
    total: plan.length,
    update: update.length,
    unchanged: unchanged.length,
    skipped: skipped.length,
  };
  console.log(
    `\nИтог: total=${summary.total}, update=${summary.update}, unchanged=${summary.unchanged}, skipped=${summary.skipped}`,
  );
  if (JSON_OUTPUT) console.log(JSON.stringify(summary, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
