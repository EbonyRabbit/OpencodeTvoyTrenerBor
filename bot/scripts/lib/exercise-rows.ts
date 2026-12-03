import type { SupabaseClient } from "@supabase/supabase-js";

const PAGE_SIZE = 1000;

export async function fetchAllExerciseRows<T>(
  client: SupabaseClient,
  columns = "*",
): Promise<T[]> {
  const rows: T[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await client
      .from("exercises")
      .select(columns)
      .order("id", { ascending: true })
      .range(from, to);
    if (error) throw new Error(`failed to load exercises: ${error.message}`);

    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}
