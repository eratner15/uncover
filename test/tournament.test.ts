import { describe, expect, it } from "vitest";
import { matchCap, nextPair, ranking, standings, type Match } from "../src/shared/tournament";

/** Plays the whole tournament with a hidden true order (lower id = better). */
function playOut(ids: number[], better = (a: number, b: number) => (a < b ? a : b)) {
  const matches: Match[] = [];
  for (let pair = nextPair(ids, matches); pair; pair = nextPair(ids, matches)) {
    matches.push({ a: pair[0], b: pair[1], winner: better(pair[0], pair[1]) });
  }
  return matches;
}

describe("tournament", () => {
  it("caps matches near 2 x N and never repeats a pair", () => {
    expect(matchCap(1)).toBe(0);
    expect(matchCap(3)).toBe(3);
    expect(matchCap(20)).toBe(40);
    const ids = Array.from({ length: 20 }, (_, i) => i + 1);
    const m = playOut(ids);
    expect(m).toHaveLength(40);
    expect(new Set(m.map((x) => [x.a, x.b].sort().join(":"))).size).toBe(40);
  });

  it("finds a stable order close to the true order", () => {
    const ids = [7, 3, 12, 1, 9, 5, 2, 10, 4, 8, 6, 11];
    const order = ranking(ids, playOut(ids));
    expect(order[0]).toBe(1);
    // The true top 3 all land in the top 5.
    for (const id of [1, 2, 3]) expect(order.indexOf(id)).toBeLessThan(5);
  });

  it("puts the higher-ranked thread first, so 'too close' keeps the leader", () => {
    const ids = [1, 2, 3];
    const pair = nextPair(ids, [{ a: 2, b: 3, winner: 3 }])!;
    const s = standings(ids, [{ a: 2, b: 3, winner: 3 }]);
    expect(s.get(3)!.rating).toBeGreaterThan(s.get(2)!.rating);
    expect(s.get(pair[0])!.rating).toBeGreaterThanOrEqual(s.get(pair[1])!.rating);
  });

  it("handles 0 and 1 entrants", () => {
    expect(nextPair([], [])).toBeNull();
    expect(nextPair([4], [])).toBeNull();
    expect(ranking([4], [])).toEqual([4]);
  });
});
