// Chapter 4 "Rank (the tournament)": Swiss-style pairing with an Elo-like score (MASTER_PROMPT.md 7.3).
// Pure functions. The match list is the only state, so the tournament resumes from the database.

export interface Match {
  a: number;
  b: number;
  winner: number;
}

export interface Standing {
  id: number;
  rating: number;
  games: number;
  wins: number;
}

export const START_RATING = 1000;
export const K = 32;

/** Match cap: about 2 x N, never more than every possible pair. */
export function matchCap(n: number): number {
  if (n < 2) return 0;
  return Math.min(2 * n, (n * (n - 1)) / 2);
}

export function standings(ids: number[], matches: Match[]): Map<number, Standing> {
  const s = new Map<number, Standing>(ids.map((id) => [id, { id, rating: START_RATING, games: 0, wins: 0 }]));
  for (const m of matches) {
    const a = s.get(m.a);
    const b = s.get(m.b);
    if (!a || !b) continue;
    const expA = 1 / (1 + 10 ** ((b.rating - a.rating) / 400));
    const scoreA = m.winner === m.a ? 1 : 0;
    a.rating += K * (scoreA - expA);
    b.rating += K * (1 - scoreA - (1 - expA));
    a.games++;
    b.games++;
    if (m.winner === m.a) a.wins++;
    else b.wins++;
  }
  return s;
}

const pairKey = (x: number, y: number) => (x < y ? `${x}:${y}` : `${y}:${x}`);

/** Order used for ties: input order (ids are given in sweep order). */
function byRank(ids: number[], s: Map<number, Standing>) {
  const pos = new Map(ids.map((id, i) => [id, i]));
  return (x: number, y: number) => {
    const a = s.get(x)!;
    const b = s.get(y)!;
    return b.rating - a.rating || b.wins - a.wins || pos.get(x)! - pos.get(y)!;
  };
}

/**
 * Next pair, or null when the cap is reached or every pair has played.
 * The first id is the current leader of the pair (higher rank), so "too close" keeps it.
 */
export function nextPair(ids: number[], matches: Match[]): [number, number] | null {
  if (matches.length >= matchCap(ids.length)) return null;
  const s = standings(ids, matches);
  const played = new Set(matches.map((m) => pairKey(m.a, m.b)));
  const rank = byRank(ids, s);
  const pos = new Map([...ids].sort(rank).map((id, i) => [id, i]));
  const candidates = [...ids].sort((x, y) => s.get(x)!.games - s.get(y)!.games || pos.get(x)! - pos.get(y)!);
  for (const p of candidates) {
    const opponents = ids
      .filter((o) => o !== p && !played.has(pairKey(p, o)))
      .sort(
        (x, y) =>
          Math.abs(pos.get(x)! - pos.get(p)!) - Math.abs(pos.get(y)! - pos.get(p)!) ||
          s.get(x)!.games - s.get(y)!.games ||
          pos.get(x)! - pos.get(y)!,
      );
    const o = opponents[0];
    if (o !== undefined) return pos.get(p)! <= pos.get(o)! ? [p, o] : [o, p];
  }
  return null;
}

/** Final order, best first. */
export function ranking(ids: number[], matches: Match[]): number[] {
  const s = standings(ids, matches);
  return [...ids].sort(byRank(ids, s));
}
