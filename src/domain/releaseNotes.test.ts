import { describe, expect, it } from "vitest";
import manifest from "../../public/manifest.json";
import { RELEASE_NOTES, unseenReleaseNotes, type ReleaseNotes } from "./releaseNotes";

const notes = (version: string, count = 1): ReleaseNotes => ({ version, items: Array.from({ length: count }, () => ({ title: "א", text: "ב" })) });
const all = [notes("0.1.10"), notes("0.1.9", 0), notes("0.1.8")];
const versions = (seen?: string) => unseenReleaseNotes(seen, all).map((item) => item.version);

describe("release notes (D-170)", () => {
  it("starts with the version that is packed", () => {
    expect(RELEASE_NOTES[0]!.version).toBe(manifest.version);
  });

  it("shows every version since the last one seen, and skips versions with nothing to tell", () => {
    expect(versions("0.1.8")).toEqual(["0.1.10"]);
    expect(versions("0.1.7")).toEqual(["0.1.10", "0.1.8"]);
    expect(versions("0.1.10")).toEqual([]);
    expect(versions("0.2")).toEqual([]);
  });

  it("shows only the newest version when nothing was seen yet", () => {
    expect(versions()).toEqual(["0.1.10"]);
    expect(versions("garbage")).toEqual(["0.1.10"]);
  });
});
