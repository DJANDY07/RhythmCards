import { describe, expect, it } from "vitest";
import { resolveCoverUrl, resolveDataUrl } from "./preloader";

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
});
