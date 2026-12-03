const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
  "www.youtu.be",
]);

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function extractYouTubeVideoId(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== "443") return null;

  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  if (host === "youtu.be" || host === "www.youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return VIDEO_ID_RE.test(id) ? id : null;
  }

  let id = "";
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] === "watch" && parts.length === 1) {
    id = url.searchParams.get("v") ?? "";
  } else if (parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live") {
    id = parts[1] ?? "";
  }

  return VIDEO_ID_RE.test(id) ? id : null;
}

export function canonicalYouTubeUrl(raw: string): string | null {
  const id = extractYouTubeVideoId(raw);
  return id ? `https://www.youtube.com/watch?v=${id}` : null;
}

export interface ExerciseVideoEntry {
  id: string;
  name_key: string;
  name?: string;
  video_url: string;
}

export interface ExerciseVideoRow {
  id: string;
  name: string;
  name_key: string;
  video_url: string | null;
}

export type ExerciseVideoAction = "update" | "unchanged" | "skip";

export interface ExerciseVideoPlanItem {
  entry: ExerciseVideoEntry;
  row: ExerciseVideoRow;
  videoUrl: string;
  action: ExerciseVideoAction;
}

export function buildExerciseVideoPlan(
  entries: ExerciseVideoEntry[],
  rows: Map<string, ExerciseVideoRow>,
  overwrite: boolean,
): ExerciseVideoPlanItem[] {
  return entries.map((entry) => {
    const row = rows.get(entry.id);
    if (!row) throw new Error(`упражнение ${entry.id} не найдено`);
    if (row.name_key !== entry.name_key) {
      throw new Error(
        `name_key не совпал для ${entry.id}: в БД «${row.name_key}», в input «${entry.name_key}»`,
      );
    }
    if (entry.name && entry.name !== row.name) {
      throw new Error(`name не совпал для ${entry.id}: в БД «${row.name}», в input «${entry.name}»`);
    }

    let action: ExerciseVideoAction = "update";
    if (row.video_url === entry.video_url) action = "unchanged";
    else if (row.video_url && !overwrite) action = "skip";

    return { entry, row, videoUrl: entry.video_url, action };
  });
}
