import { describe, expect, it } from "vitest";
import { artistsCompatible, verifyAudioCandidate } from "./previewResolver";

describe("previewResolver strict verification", () => {
  it("accepts exact title + compatible artist and rejects mismatched artists", () => {
    const ok = verifyAudioCandidate(
      "Sakura Reflection",
      "Ryu☆",
      "Sakura Reflection(Extended RRver.)",
      "Ryu☆",
      "beatmania IIDX 18 Resort Anthem"
    );
    expect(ok).not.toBeNull();
    expect(ok?.matchType).toBe("exact");

    const bad = verifyAudioCandidate(
      "Alcyone",
      "PRASTIK DANCEFLOOR",
      "Alcyone",
      "Completely Different Band",
      "Unrelated Indie Album"
    );
    expect(bad).toBeNull();
  });

  it("matches CJK/romanized composer aliases and OST albums", () => {
    expect(artistsCompatible("削除", "Sakuzyo")).toBe(true);
    expect(artistsCompatible("かめりあ", "Camellia")).toBe(true);
    expect(artistsCompatible("Various", "KONAMI", "beatmania IIDX 20 tricoro OST")).toBe(true);
  });

  it("classifies remix/piano covers as arrangement instead of exact", () => {
    const arr = verifyAudioCandidate(
      "FLOWER",
      "DJ YOSHITAKA",
      "FLOWER (Piano Arrange)",
      "DJ YOSHITAKA",
      "BEMANI Piano Collection"
    );
    expect(arr?.matchType).toBe("arrangement");
  });
});
