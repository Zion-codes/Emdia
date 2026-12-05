import { getSwitchTrackColors, palettes } from "./colors";

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrastRatio(first: string, second: string): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort(
    (a, b) => b - a
  );
  return (lighter + 0.05) / (darker + 0.05);
}

describe("switch track contrast tokens", () => {
  it.each(["light", "dark"] as const)(
    "meets 3:1 contrast against surface and background in %s mode",
    (scheme) => {
      const colors = palettes[scheme];
      expect(
        contrastRatio(colors.borderStrong, colors.surface)
      ).toBeGreaterThanOrEqual(3);
      expect(
        contrastRatio(colors.borderStrong, colors.background)
      ).toBeGreaterThanOrEqual(3);
    }
  );

  it.each(["light", "dark"] as const)(
    "uses borderStrong for the disabled track in %s mode",
    (scheme) => {
      expect(getSwitchTrackColors(palettes[scheme])).toEqual({
        false: palettes[scheme].borderStrong,
        true: palettes[scheme].accent,
      });
    }
  );
});

describe("destructive solid button tokens", () => {
  it.each(["light", "dark"] as const)(
    "meets 4.5:1 contrast between textOnPrimary and dangerSolid in %s mode",
    (scheme) => {
      const colors = palettes[scheme];
      expect(colors.dangerSolid).toBe("#B91C1C");
      expect(
        contrastRatio(colors.textOnPrimary, colors.dangerSolid)
      ).toBeGreaterThanOrEqual(4.5);
    }
  );
});
