import { describe, expect, it } from "vitest";
import { normalizeExerciseName } from "../exercise-library.js";
import {
  buildAliasPlan,
  validateAliasState,
  type AliasDelete,
  type AliasFix,
  type ExerciseAliasRow,
} from "../exercise-alias-plan.js";

function row(
  id: string,
  name: string,
  nameKey: string,
  aliases: string[] = [],
): ExerciseAliasRow {
  return { id, name, name_key: nameKey, aliases };
}

const deleteRow: AliasDelete = {
  id: "dup",
  nameKey: "каноническоеопечатка",
  canonicalId: "canon",
  canonicalNameKey: "каноническое",
};
const noFix: AliasFix[] = [];

describe("buildAliasPlan", () => {
  it("переносит уникальные алиасы дубля и удаляет дубль", () => {
    const rows = [
      row("canon", "Каноническое", "каноническое", ["общий", "устаревший"]),
      row("dup", "Дубль", "каноническоеопечатка", ["опечатка", "общий"]),
    ];
    const fixes: AliasFix[] = [
      {
        id: "canon",
        nameKey: "каноническое",
        remove: ["устаревший"],
        add: ["новый"],
      },
    ];

    const result = buildAliasPlan(rows, fixes, deleteRow, normalizeExerciseName);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("canon");
    expect(result[0].aliases).toEqual(["общий", "опечатка", "новый"]);
  });

  it("идемпотентен, когда дубль уже удалён", () => {
    const rows = [row("canon", "Каноническое", "каноническое", ["опечатка", "общий"])];

    const result = buildAliasPlan(rows, noFix, deleteRow, normalizeExerciseName);

    expect(result[0].aliases).toEqual(["опечатка", "общий"]);
  });

  it("падает на неоднозначном алиасе", () => {
    const rows = [
      row("a", "Первое", "первое", ["общий"]),
      row("b", "Второе", "второе", ["общий"]),
    ];

    expect(() => buildAliasPlan(rows, noFix, deleteRow, normalizeExerciseName)).toThrow(
      /неоднозначные алиасы/,
    );
  });

  it("падает, если алиас перекрывает каноническое имя", () => {
    const rows = [
      row("a", "Первое", "первое", ["второе"]),
      row("b", "Второе", "второе"),
    ];

    expect(() => buildAliasPlan(rows, noFix, deleteRow, normalizeExerciseName)).toThrow(
      /перекрытые алиасы/,
    );
  });

  it("падает на дубле канонического ключа", () => {
    const rows = [
      row("a", "Первое", "ключ"),
      row("b", "Второе", "ключ"),
    ];

    expect(() => buildAliasPlan(rows, noFix, deleteRow, normalizeExerciseName)).toThrow(
      /канонический ключ/,
    );
  });

  it("падает, если id фикса не найден", () => {
    const rows = [row("a", "Первое", "первое")];
    const fixes: AliasFix[] = [
      { id: "missing", nameKey: "первое", remove: [], add: [] },
    ];

    expect(() => buildAliasPlan(rows, fixes, deleteRow, normalizeExerciseName)).toThrow(
      /не найдена запись missing/,
    );
  });

  it("падает, если name_key фикса не совпал", () => {
    const rows = [row("a", "Первое", "первое")];
    const fixes: AliasFix[] = [
      { id: "a", nameKey: "другое", remove: [], add: [] },
    ];

    expect(() => buildAliasPlan(rows, fixes, deleteRow, normalizeExerciseName)).toThrow(
      /name_key не совпал/,
    );
  });

  it("падает на дубле id", () => {
    const rows = [row("a", "Первое", "первое"), row("a", "Второе", "второе")];

    expect(() => buildAliasPlan(rows, noFix, deleteRow, normalizeExerciseName)).toThrow(
      /дубль id/,
    );
  });
});

describe("validateAliasState", () => {
  it("пропускает корректное состояние без дубля", () => {
    const rows = [row("a", "Первое", "первое", ["алиас"])];

    expect(() =>
      validateAliasState(rows, deleteRow, normalizeExerciseName),
    ).not.toThrow();
  });

  it("падает, если дубль остался в строках", () => {
    const rows = [
      row("canon", "Каноническое", "каноническое"),
      row("dup", "Дубль", "каноническое"),
    ];

    expect(() =>
      validateAliasState(rows, deleteRow, normalizeExerciseName),
    ).toThrow(/канонический ключ/);
  });
});
