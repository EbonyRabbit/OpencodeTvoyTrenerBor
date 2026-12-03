import { describe, expect, it } from "vitest";
import {
  buildExerciseVideoPlan,
  canonicalYouTubeUrl,
  extractYouTubeVideoId,
} from "../exercise-video.js";

describe("extractYouTubeVideoId", () => {
  it("extracts IDs from supported YouTube URL shapes", () => {
    expect(extractYouTubeVideoId("https://www.youtube.com/watch?v=nVIeqNLGLa0")).toBe(
      "nVIeqNLGLa0",
    );
    expect(extractYouTubeVideoId("https://youtu.be/nVIeqNLGLa0?t=12")).toBe("nVIeqNLGLa0");
    expect(extractYouTubeVideoId("https://www.youtube.com/embed/nVIeqNLGLa0")).toBe(
      "nVIeqNLGLa0",
    );
    expect(extractYouTubeVideoId("https://www.youtube.com/shorts/nVIeqNLGLa0")).toBe(
      "nVIeqNLGLa0",
    );
    expect(extractYouTubeVideoId("https://m.youtube.com/live/nVIeqNLGLa0")).toBe(
      "nVIeqNLGLa0",
    );
    expect(extractYouTubeVideoId("https://www.youtube.com/watch/?v=nVIeqNLGLa0")).toBe(
      "nVIeqNLGLa0",
    );
  });

  it("rejects non-YouTube, insecure and malformed URLs", () => {
    expect(extractYouTubeVideoId("http://www.youtube.com/watch?v=nVIeqNLGLa0")).toBeNull();
    expect(extractYouTubeVideoId("https://example.com/watch?v=nVIeqNLGLa0")).toBeNull();
    expect(extractYouTubeVideoId("https://www.youtube.com/channel/UC123")).toBeNull();
    expect(extractYouTubeVideoId("https://www.youtube.com/watch?v=too-short")).toBeNull();
    expect(
      extractYouTubeVideoId("https://user:pass@www.youtube.com/watch?v=nVIeqNLGLa0"),
    ).toBeNull();
    expect(
      extractYouTubeVideoId("https://www.youtube.com:8443/watch?v=nVIeqNLGLa0"),
    ).toBeNull();
    expect(extractYouTubeVideoId("")).toBeNull();
  });
});

describe("canonicalYouTubeUrl", () => {
  it("returns a stable watch URL", () => {
    expect(canonicalYouTubeUrl("https://youtu.be/nVIeqNLGLa0")).toBe(
      "https://www.youtube.com/watch?v=nVIeqNLGLa0",
    );
  });

  it("returns null for invalid URLs", () => {
    expect(canonicalYouTubeUrl("https://example.com/video")).toBeNull();
  });
});

describe("buildExerciseVideoPlan", () => {
  const entry = {
    id: "id-1",
    name_key: "планка",
    name: "Планка",
    video_url: "https://www.youtube.com/watch?v=nVIeqNLGLa0",
  };
  const row = {
    id: "id-1",
    name: "Планка",
    name_key: "планка",
    video_url: null,
  };

  it("планирует update для пустого video_url", () => {
    const [item] = buildExerciseVideoPlan([entry], new Map([[row.id, row]]), false);
    expect(item.action).toBe("update");
  });

  it("планирует unchanged при совпадении ссылки", () => {
    const [item] = buildExerciseVideoPlan(
      [entry],
      new Map([[row.id, { ...row, video_url: entry.video_url }]]),
      false,
    );
    expect(item.action).toBe("unchanged");
  });

  it("пропускает заполненное video_url без overwrite", () => {
    const [item] = buildExerciseVideoPlan(
      [entry],
      new Map([[row.id, { ...row, video_url: "https://www.youtube.com/watch?v=aaaaaaaaaaa" }]]),
      false,
    );
    expect(item.action).toBe("skip");
  });

  it("перезаписывает заполненное video_url с overwrite", () => {
    const [item] = buildExerciseVideoPlan(
      [entry],
      new Map([[row.id, { ...row, video_url: "https://www.youtube.com/watch?v=aaaaaaaaaaa" }]]),
      true,
    );
    expect(item.action).toBe("update");
  });

  it("падает при несовпадении name_key", () => {
    expect(() =>
      buildExerciseVideoPlan([entry], new Map([[row.id, { ...row, name_key: "другое" }]]), false),
    ).toThrow(/name_key не совпал/);
  });

  it("падает при несовпадении name", () => {
    expect(() =>
      buildExerciseVideoPlan([entry], new Map([[row.id, { ...row, name: "Другое" }]]), false),
    ).toThrow(/name не совпал/);
  });

  it("падает, если упражнение не найдено", () => {
    expect(() => buildExerciseVideoPlan([entry], new Map(), false)).toThrow(
      /не найдено/,
    );
  });
});
