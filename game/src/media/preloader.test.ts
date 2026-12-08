import { describe, expect, it } from "vitest";
import { getCoverCandidates, resolveCoverUrl, resolveDataUrl } from "./preloader";

describe("static hosting URL resolution", () => {
  it("resolves data files relative to base URL", () => {
    expect(resolveDataUrl("game-catalog.json", "./")).toBe("./data/game-catalog.json");
    expect(resolveDataUrl("/game-catalog.json", "/RhythmCards/")).toBe(
      "/RhythmCards/data/game-catalog.json"
    );
    expect(resolveDataUrl("game-collections.json", "/")).toBe("/data/game-collections.json");
  });

  it("prefixes local covers with base data path and preserves external URLs", () => {
    expect(resolveCoverUrl("local-covers/iidx/1samurai.webp", "./")).toBe(
      "./data/local-covers/iidx/1samurai.webp"
    );
    expect(resolveCoverUrl("https://assets2.lxns.net/maimai/jacket/1305.png", "./")).toBe(
      "https://assets2.lxns.net/maimai/jacket/1305.png"
    );
    expect(resolveCoverUrl(null, "./")).toBeNull();
  });

  it("keeps card cover candidates when preload timed out or is pending", () => {
    const card = {
      cover: "https://assets2.lxns.net/maimai/jacket/1305.png",
      coverFallback: null,
    };
    const baseAsset = {
      cardId: "c1",
      coverSrc: null,
      coverMode: "fallback" as const,
      audioSrc: null,
      audioMode: "none" as const,
      audioRevokeUrl: null,
    };

    expect(
      getCoverCandidates(card, { ...baseAsset, coverFallbackReason: "image_timeout" }, "./")
    ).toEqual(["https://assets2.lxns.net/maimai/jacket/1305.png"]);

    expect(
      getCoverCandidates(card, { ...baseAsset, coverFallbackReason: "pending" }, "./")
    ).toEqual(["https://assets2.lxns.net/maimai/jacket/1305.png"]);

    expect(
      getCoverCandidates(card, { ...baseAsset, coverFallbackReason: "no_cover_url" }, "./")
    ).toEqual([]);

    expect(
      getCoverCandidates(
        { cover: "local-covers/iidx/1samurai.webp", coverFallback: "https://example.com/fb.png" },
        {
          ...baseAsset,
          coverMode: "image",
          coverSrc: "./data/local-covers/iidx/1samurai.webp",
          coverFallbackReason: null,
        },
        "./"
      )
    ).toEqual(["./data/local-covers/iidx/1samurai.webp", "https://example.com/fb.png"]);
  });
});
