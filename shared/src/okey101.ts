export type Okey101Color = 'red' | 'black' | 'blue' | 'yellow' | 'fake';
export type Okey101RegularColor = Exclude<Okey101Color, 'fake'>;

export interface Okey101Tile {
  id: string;
  color: Okey101Color;
  number: number; // 1..13 for regular tiles, 0 for fake okey
  isFake?: boolean;
}

export interface Okey101Def {
  color: Okey101RegularColor;
  number: number; // 1..13
}

export type Okey101MeldKind = 'run' | 'set' | 'pair';

export interface Okey101TableMeld {
  id: string;
  ownerSeat: number;
  ownerName: string;
  kind: Okey101MeldKind;
  tiles: Okey101Tile[];
  points: number;
}

export interface Okey101MeldValidation {
  valid: boolean;
  kind: 'run' | 'set' | null;
  points: number;
  orderedTiles: Okey101Tile[];
}

export interface Okey101LayoffResult {
  valid: boolean;
  updatedTiles: Okey101Tile[];
  points: number;
  stolenOkey?: Okey101Tile;
}

export interface Okey101SeriesPlan {
  melds: Array<{
    kind: 'run' | 'set';
    tiles: Okey101Tile[];
    points: number;
  }>;
  totalPoints: number;
  leftovers: Okey101Tile[];
  canOpen101: boolean;
}

export interface Okey101PairsPlan {
  pairs: Array<{
    tiles: [Okey101Tile, Okey101Tile];
    points: number;
  }>;
  pairCount: number;
  leftovers: Okey101Tile[];
  canOpenPairs: boolean;
}

export const OKEY101_REGULAR_COLORS: readonly Okey101RegularColor[] = [
  'red',
  'black',
  'blue',
  'yellow',
];

export const OKEY101_COLOR_ORDER: Record<Okey101Color, number> = {
  red: 0,
  black: 1,
  blue: 2,
  yellow: 3,
  fake: 4,
};

export const OKEY101_OPEN_THRESHOLD = 101;
export const OKEY101_PAIRS_THRESHOLD = 5;
export const OKEY101_PENALTY_POINTS = 101;
export const OKEY101_UNOPENED_PENALTY = 202;

export function isRealOkeyTile(
  tile: Pick<Okey101Tile, 'color' | 'number' | 'isFake'>,
  okeyDef: Okey101Def | null | undefined
): boolean {
  if (!okeyDef) return false;
  if (tile.isFake || tile.color === 'fake') return false;
  return tile.color === okeyDef.color && tile.number === okeyDef.number;
}

export function getEffectiveTile(
  tile: Pick<Okey101Tile, 'color' | 'number' | 'isFake'>,
  okeyDef: Okey101Def | null | undefined
): { color: Okey101RegularColor; number: number; isWild: boolean } {
  if (tile.isFake || tile.color === 'fake') {
    return {
      color: okeyDef?.color ?? 'red',
      number: okeyDef?.number ?? 1,
      isWild: false,
    };
  }
  if (isRealOkeyTile(tile, okeyDef)) {
    return {
      color: okeyDef!.color,
      number: okeyDef!.number,
      isWild: true,
    };
  }
  return {
    color: tile.color,
    number: tile.number,
    isWild: false,
  };
}

/**
 * Validates a single 101 Okey run (same color, 3..13 consecutive, allowing 12-13-1 wrap, disallowing 13-1-2)
 * or set (same number, 3..4 distinct colors), ordering wildcards cleanly into the exact slots they fill
 * and computing exact 101 Okey point value.
 */
export function validateMeld101(
  tiles: Okey101Tile[],
  okeyDef: Okey101Def | null | undefined
): Okey101MeldValidation {
  if (!Array.isArray(tiles) || tiles.length < 3 || tiles.length > 13) {
    return { valid: false, kind: null, points: 0, orderedTiles: [] };
  }

  const wilds: Okey101Tile[] = [];
  const reals: Array<{ tile: Okey101Tile; color: Okey101RegularColor; number: number }> = [];

  for (const t of tiles) {
    const eff = getEffectiveTile(t, okeyDef);
    if (eff.isWild) {
      wilds.push(t);
    } else {
      if (eff.number < 1 || eff.number > 13) {
        return { valid: false, kind: null, points: 0, orderedTiles: [] };
      }
      reals.push({ tile: t, color: eff.color, number: eff.number });
    }
  }

  // Must have at least 1 real tile in 101 Okey (max 2 wildcards exist in a 106-tile deck anyway)
  if (reals.length === 0) {
    return { valid: false, kind: null, points: 0, orderedTiles: [] };
  }

  // 1) Try Set (Aynı Sayı Per: 3 or 4 distinct colors)
  if (tiles.length <= 4) {
    const targetNum = reals[0].number;
    const seenColors = new Set<Okey101RegularColor>();
    let setOk = true;
    for (const r of reals) {
      if (r.number !== targetNum || seenColors.has(r.color)) {
        setOk = false;
        break;
      }
      seenColors.add(r.color);
    }
    if (setOk && seenColors.size + wilds.length <= 4) {
      const sortedReals = [...reals].sort(
        (a, b) => OKEY101_COLOR_ORDER[a.color] - OKEY101_COLOR_ORDER[b.color]
      );
      const orderedTiles = [...sortedReals.map((r) => r.tile), ...wilds];
      return {
        valid: true,
        kind: 'set',
        points: targetNum * tiles.length,
        orderedTiles,
      };
    }
  }

  // 2) Try Run (Sıralı Seri Per: same color, consecutive 1..13 or wrap ending with 12-13-1)
  const targetColor = reals[0].color;
  const numToTile = new Map<number, Okey101Tile>();
  let runColorOk = true;
  for (const r of reals) {
    if (r.color !== targetColor || numToTile.has(r.number)) {
      runColorOk = false;
      break;
    }
    numToTile.set(r.number, r.tile);
  }
  if (!runColorOk) {
    return { valid: false, kind: null, points: 0, orderedTiles: [] };
  }

  const len = tiles.length;
  let bestRun: { seq: number[]; points: number } | null = null;

  const trySequence = (seq: number[]): void => {
    if (seq.length !== len) return;
    let matched = 0;
    for (const v of seq) {
      if (numToTile.has(v)) matched += 1;
    }
    if (matched !== reals.length) return;
    // All non-wild tiles fit inside seq, and remaining slots === wilds.length
    const pts = seq.reduce((sum, v) => sum + v, 0);
    if (!bestRun || pts > bestRun.points) {
      bestRun = { seq, points: pts };
    }
  };

  // Straight runs 1..13 (choose highest-scoring placement for wildcards, e.g. 8-9-OKEY -> 8-9-10 = 27p over 7-8-9 = 24p!)
  for (let start = 1; start <= 14 - len; start++) {
    const seq: number[] = [];
    for (let k = 0; k < len; k++) seq.push(start + k);
    trySequence(seq);
  }

  // Wrap-around runs ending with 1: [start, ..., 13, 1] where start >= 2 (12-13-1 valid; 13-1-2 NEVER generated!)
  const wrapStart = 15 - len; // e.g., len=3 -> start=12 ([12,13,1]); len=4 -> start=11 ([11,12,13,1])
  if (wrapStart >= 2 && wrapStart <= 12) {
    const seq: number[] = [];
    for (let v = wrapStart; v <= 13; v++) seq.push(v);
    seq.push(1);
    trySequence(seq);
  }

  if (bestRun !== null) {
    const chosen = bestRun as { seq: number[]; points: number };
    const orderedTiles: Okey101Tile[] = [];
    let wi = 0;
    for (const v of chosen.seq) {
      const realTile = numToTile.get(v);
      if (realTile) {
        orderedTiles.push(realTile);
      } else {
        orderedTiles.push(wilds[wi++]);
      }
    }
    return {
      valid: true,
      kind: 'run',
      points: chosen.points,
      orderedTiles,
    };
  }

  return { valid: false, kind: null, points: 0, orderedTiles: [] };
}

export function validatePair101(
  tiles: Okey101Tile[],
  okeyDef: Okey101Def | null | undefined
): { valid: boolean; points: number } {
  if (!Array.isArray(tiles) || tiles.length !== 2) {
    return { valid: false, points: 0 };
  }
  const a = getEffectiveTile(tiles[0], okeyDef);
  const b = getEffectiveTile(tiles[1], okeyDef);
  if (a.isWild && b.isWild) {
    return { valid: true, points: (okeyDef?.number ?? 1) * 2 };
  }
  if (a.isWild && !b.isWild) {
    return { valid: true, points: b.number * 2 };
  }
  if (!a.isWild && b.isWild) {
    return { valid: true, points: a.number * 2 };
  }
  if (a.color === b.color && a.number === b.number) {
    return { valid: true, points: a.number * 2 };
  }
  return { valid: false, points: 0 };
}

/**
 * Checks whether `newTile` can be legally laid off onto an opened table meld (run or set).
 * Supports both direct extension (e.g. adding 10 to 7-8-9 or 4th color to a 3-set)
 * AND authentic 101 Okey Joker Stealing (replacing an Okey wildcard inside the meld with the exact tile it represents).
 */
export function canAddTileToMeld101(
  meld: Pick<Okey101TableMeld, 'kind' | 'tiles'>,
  newTile: Okey101Tile,
  okeyDef: Okey101Def | null | undefined
): Okey101LayoffResult {
  if (meld.kind === 'pair') {
    return { valid: false, updatedTiles: [], points: 0 };
  }

  // 1) Check Joker Steal (Okey Çalma): if meld contains a real Okey and newTile is non-wild
  const newEff = getEffectiveTile(newTile, okeyDef);
  if (!newEff.isWild) {
    for (let i = 0; i < meld.tiles.length; i++) {
      const candidate = meld.tiles[i];
      if (!isRealOkeyTile(candidate, okeyDef)) continue;
      const swapped = meld.tiles.map((t, idx) => (idx === i ? newTile : t));
      const check = validateMeld101(swapped, okeyDef);
      if (check.valid && check.kind === meld.kind) {
        return {
          valid: true,
          updatedTiles: check.orderedTiles,
          points: check.points,
          stolenOkey: candidate,
        };
      }
    }
  }

  // 2) Standard layoff extension (e.g. adding a tile to either end of a run, or 4th color to a 3-set)
  const extended = [...meld.tiles, newTile];
  const check = validateMeld101(extended, okeyDef);
  if (check.valid && check.kind === meld.kind) {
    return {
      valid: true,
      updatedTiles: check.orderedTiles,
      points: check.points,
    };
  }

  return { valid: false, updatedTiles: [], points: 0 };
}

/**
 * Returns true if `tile` (non-wild) could legally be added to ANY opened run/set on the table.
 * Throwing such a tile to discard incurs the authentic 101 Okey +101 İşlek Taş penalty!
 */
export function isTileWorkableOnTable101(
  tile: Okey101Tile,
  tableMelds: ReadonlyArray<Pick<Okey101TableMeld, 'kind' | 'tiles'>>,
  okeyDef: Okey101Def | null | undefined
): boolean {
  if (isRealOkeyTile(tile, okeyDef)) return false;
  for (const meld of tableMelds) {
    if (meld.kind === 'pair') continue;
    if (canAddTileToMeld101(meld, tile, okeyDef).valid) {
      return true;
    }
  }
  return false;
}

/**
 * Computes the optimal disjoint set of 101 Okey runs & sets maximizing total point value.
 * Used by BOTH the client ("Seri Diz" / "101 Aç") and the server so sorting and opening are 100% consistent.
 */
export function findBestSeriesPlan101(
  hand: Okey101Tile[],
  okeyDef: Okey101Def | null | undefined
): Okey101SeriesPlan {
  if (hand.length === 0) {
    return { melds: [], totalPoints: 0, leftovers: [], canOpen101: false };
  }

  // Map each tile to index 0..hand.length-1
  const n = hand.length;
  const effs = hand.map((t) => getEffectiveTile(t, okeyDef));
  const wildIndices: number[] = [];
  const byColorNum = new Map<string, number[]>();

  for (let i = 0; i < n; i++) {
    const e = effs[i];
    if (e.isWild) {
      wildIndices.push(i);
    } else {
      const k = `${e.color}:${e.number}`;
      let list = byColorNum.get(k);
      if (!list) {
        list = [];
        byColorNum.set(k, list);
      }
      list.push(i);
    }
  }

  interface CandidateMeld {
    kind: 'run' | 'set';
    indices: number[];
    mask: number; // bitmask for indices (n <= 24 fits cleanly in 32-bit int)
    points: number;
  }

  const candidates: CandidateMeld[] = [];
  const seenMasks = new Set<string>();

  const pushCandidate = (kind: 'run' | 'set', indices: number[], points: number): void => {
    let mask = 0;
    for (const idx of indices) mask |= 1 << idx;
    const sig = `${kind}:${mask}`;
    if (seenMasks.has(sig)) return;
    seenMasks.add(sig);
    candidates.push({ kind, indices, mask, points });
  };

  // 1) Generate all valid Sets (3 or 4 distinct colors, 0..2 wildcards)
  for (let num = 1; num <= 13; num++) {
    const availColors: Array<{ c: Okey101RegularColor; indices: number[] }> = [];
    for (const c of OKEY101_REGULAR_COLORS) {
      const list = byColorNum.get(`${c}:${num}`);
      if (list && list.length > 0) availColors.push({ c, indices: list });
    }
    if (availColors.length === 0) continue;

    // 3-color & 4-color real combinations (use copy 0, and if duplicate exists also allow copy 1!)
    const colorChoices: Array<number[]> = [];
    for (let mask = 1; mask < 16; mask++) {
      const chosenCols: Okey101RegularColor[] = [];
      for (let b = 0; b < 4; b++) {
        if (mask & (1 << b)) chosenCols.push(OKEY101_REGULAR_COLORS[b]);
      }
      if (chosenCols.length < 3) continue;
      // Build real tile indices + wilds needed
      const present: number[][] = [];
      let missing = 0;
      for (const c of chosenCols) {
        const list = byColorNum.get(`${c}:${num}`);
        if (list && list.length > 0) present.push(list);
        else missing += 1;
      }
      if (present.length === 0 || missing > wildIndices.length) continue;

      // Generate combinations across copies (max 2 copies per color -> tiny)
      const combos: number[][] = [[]];
      for (const list of present) {
        const nextCombos: number[][] = [];
        for (const base of combos) {
          for (const idx of list) {
            nextCombos.push([...base, idx]);
          }
        }
        combos.length = 0;
        combos.push(...nextCombos);
      }

      for (const realPart of combos) {
        if (missing === 0) {
          colorChoices.push(realPart);
        } else if (missing === 1) {
          for (const wi of wildIndices) colorChoices.push([...realPart, wi]);
        } else if (missing === 2 && wildIndices.length >= 2) {
          colorChoices.push([...realPart, wildIndices[0], wildIndices[1]]);
        }
      }
    }

    for (const idxs of colorChoices) {
      pushCandidate('set', idxs, num * idxs.length);
    }
  }

  // 2) Generate all valid Runs (same color, length 3..13 including 12-13-1 wrap, 0..2 wildcards)
  for (const c of OKEY101_REGULAR_COLORS) {
    const sequences: number[][] = [];
    for (let start = 1; start <= 11; start++) {
      for (let end = start + 2; end <= 13; end++) {
        const seq: number[] = [];
        for (let v = start; v <= end; v++) seq.push(v);
        sequences.push(seq);
      }
    }
    for (let start = 2; start <= 12; start++) {
      const seq: number[] = [];
      for (let v = start; v <= 13; v++) seq.push(v);
      seq.push(1);
      sequences.push(seq);
    }

    for (const seq of sequences) {
      let missing = 0;
      const presentCopies: number[][] = [];
      for (const v of seq) {
        const list = byColorNum.get(`${c}:${v}`);
        if (list && list.length > 0) presentCopies.push(list);
        else {
          missing += 1;
          if (missing > wildIndices.length) break;
        }
      }
      if (missing > wildIndices.length || presentCopies.length === 0) continue;

      // Avoid combinatorial explosion on long runs with many duplicates: pick copy 0 (and copy 1 variant if all single-copy)
      const pickFirst = presentCopies.map((list) => list[0]);
      const pts = seq.reduce((s, v) => s + v, 0);
      const variants: number[][] = [pickFirst];
      // Also include an alternate variant using copy 1 where available so two parallel runs (e.g. two 4-5-6 of red) both form!
      if (presentCopies.some((list) => list.length > 1)) {
        const pickSecond = presentCopies.map((list) => list[list.length - 1]);
        variants.push(pickSecond);
      }

      for (const realPart of variants) {
        if (missing === 0) {
          pushCandidate('run', realPart, pts);
        } else if (missing === 1) {
          for (const wi of wildIndices) pushCandidate('run', [...realPart, wi], pts);
        } else if (missing === 2 && wildIndices.length >= 2) {
          pushCandidate('run', [...realPart, wildIndices[0], wildIndices[1]], pts);
        }
      }
    }
  }

  // Sort candidates by points descending for rapid branch-and-bound pruning
  candidates.sort((a, b) => b.points - a.points || b.indices.length - a.indices.length);

  // Suffix optimistic upper bound isn't tight enough for hundreds of overlapping candidates, so bound by remaining tile value
  const tileMaxVal = effs.map((e) => (e.isWild ? 13 : e.number));
  let bestPoints = 0;
  let bestTileCount = 0;
  let bestChoice: CandidateMeld[] = [];
  const chosen: CandidateMeld[] = [];
  let nodesVisited = 0;
  const MAX_NODES = 18_000;

  const remainingMaxPoints = (usedMask: number): number => {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      if ((usedMask & (1 << i)) === 0) sum += tileMaxVal[i];
    }
    return sum;
  };

  const dfs = (startIdx: number, usedMask: number, curPoints: number, curTiles: number): void => {
    if (
      curPoints > bestPoints ||
      (curPoints === bestPoints && curTiles > bestTileCount)
    ) {
      bestPoints = curPoints;
      bestTileCount = curTiles;
      bestChoice = [...chosen];
    }

    if (nodesVisited >= MAX_NODES) return;
    if (curPoints + remainingMaxPoints(usedMask) < bestPoints) return;

    for (let i = startIdx; i < candidates.length; i++) {
      const c = candidates[i];
      if ((usedMask & c.mask) !== 0) continue;
      nodesVisited += 1;
      if (nodesVisited > MAX_NODES) return;
      chosen.push(c);
      dfs(i + 1, usedMask | c.mask, curPoints + c.points, curTiles + c.indices.length);
      chosen.pop();
    }
  };

  dfs(0, 0, 0, 0);

  const usedSet = new Set<number>();
  const melds: Okey101SeriesPlan['melds'] = [];
  let totalPoints = 0;
  for (const c of bestChoice) {
    const rawTiles = c.indices.map((idx) => {
      usedSet.add(idx);
      return hand[idx];
    });
    const validated = validateMeld101(rawTiles, okeyDef);
    if (validated.valid && validated.kind) {
      melds.push({
        kind: validated.kind,
        tiles: validated.orderedTiles,
        points: validated.points,
      });
      totalPoints += validated.points;
    }
  }

  // Order melds nicely: runs first by color/number, then sets by number
  melds.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'run' ? -1 : 1;
    const ea = getEffectiveTile(a.tiles[0], okeyDef);
    const eb = getEffectiveTile(b.tiles[0], okeyDef);
    const cd = OKEY101_COLOR_ORDER[ea.color] - OKEY101_COLOR_ORDER[eb.color];
    if (cd !== 0) return cd;
    return ea.number - eb.number;
  });

  const leftovers = hand
    .filter((_, idx) => !usedSet.has(idx))
    .sort((a, b) => {
      const ea = getEffectiveTile(a, okeyDef);
      const eb = getEffectiveTile(b, okeyDef);
      if (ea.isWild !== eb.isWild) return ea.isWild ? 1 : -1;
      const cd = OKEY101_COLOR_ORDER[ea.color] - OKEY101_COLOR_ORDER[eb.color];
      if (cd !== 0) return cd;
      return ea.number - eb.number;
    });

  return {
    melds,
    totalPoints,
    leftovers,
    canOpen101: totalPoints >= OKEY101_OPEN_THRESHOLD,
  };
}

/**
 * Finds all disjoint identical pairs (plus wildcard-completed pairs) for 101 Okey "Çift Diz" & "Çift Aç" (>= 5 pairs).
 */
export function findBestPairsPlan101(
  hand: Okey101Tile[],
  okeyDef: Okey101Def | null | undefined
): Okey101PairsPlan {
  const wilds: Okey101Tile[] = [];
  const buckets = new Map<string, Okey101Tile[]>();

  for (const t of hand) {
    const eff = getEffectiveTile(t, okeyDef);
    if (eff.isWild) {
      wilds.push(t);
    } else {
      const key = `${eff.color}:${eff.number}`;
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
      }
      list.push(t);
    }
  }

  const pairs: Okey101PairsPlan['pairs'] = [];
  const singles: Okey101Tile[] = [];

  for (const list of buckets.values()) {
    let i = 0;
    while (i + 1 < list.length) {
      const t1 = list[i];
      const t2 = list[i + 1];
      const eff = getEffectiveTile(t1, okeyDef);
      pairs.push({ tiles: [t1, t2], points: eff.number * 2 });
      i += 2;
    }
    if (i < list.length) {
      singles.push(list[i]);
    }
  }

  // Sort singles highest-number first so wildcards pair with high-value tiles (reduces remaining hand penalty!)
  singles.sort((a, b) => {
    const ea = getEffectiveTile(a, okeyDef);
    const eb = getEffectiveTile(b, okeyDef);
    if (eb.number !== ea.number) return eb.number - ea.number;
    return OKEY101_COLOR_ORDER[ea.color] - OKEY101_COLOR_ORDER[eb.color];
  });

  const wildQueue = [...wilds];
  const remainingSingles: Okey101Tile[] = [];
  for (const s of singles) {
    if (wildQueue.length > 0) {
      const w = wildQueue.shift()!;
      const eff = getEffectiveTile(s, okeyDef);
      pairs.push({ tiles: [s, w], points: eff.number * 2 });
    } else {
      remainingSingles.push(s);
    }
  }
  while (wildQueue.length >= 2) {
    const w1 = wildQueue.shift()!;
    const w2 = wildQueue.shift()!;
    pairs.push({ tiles: [w1, w2], points: (okeyDef?.number ?? 1) * 2 });
  }

  // Sort pairs neatly by number then color
  pairs.sort((a, b) => {
    const ea = getEffectiveTile(a.tiles[0], okeyDef);
    const eb = getEffectiveTile(b.tiles[0], okeyDef);
    if (ea.number !== eb.number) return ea.number - eb.number;
    return OKEY101_COLOR_ORDER[ea.color] - OKEY101_COLOR_ORDER[eb.color];
  });

  const leftovers = [...remainingSingles, ...wildQueue].sort((a, b) => {
    const ea = getEffectiveTile(a, okeyDef);
    const eb = getEffectiveTile(b, okeyDef);
    if (ea.number !== eb.number) return ea.number - eb.number;
    return OKEY101_COLOR_ORDER[ea.color] - OKEY101_COLOR_ORDER[eb.color];
  });

  return {
    pairs,
    pairCount: pairs.length,
    leftovers,
    canOpenPairs: pairs.length >= OKEY101_PAIRS_THRESHOLD,
  };
}

/**
 * Calculates remaining hand penalty points at the end of a 101 Okey round:
 * - Real Okey left in hand = +101 each!
 * - Regular tiles (and fake okeys using okeyDef.number) = face value (1..13)
 * - Doubled if the player opened with pairs (`openedAsPairs === true`)
 * - Multiplied by `roundMultiplier` (2x if winner finished with Okey, Pairs, or Elden!).
 */
export function calculateRemainingHandPenalty101(
  hand: ReadonlyArray<Okey101Tile>,
  okeyDef: Okey101Def | null | undefined,
  openedAsPairs: boolean,
  roundMultiplier = 1
): number {
  let base = 0;
  for (const t of hand) {
    const eff = getEffectiveTile(t, okeyDef);
    base += eff.isWild ? OKEY101_PENALTY_POINTS : eff.number;
  }
  const pairMult = openedAsPairs ? 2 : 1;
  return base * pairMult * Math.max(1, roundMultiplier);
}
