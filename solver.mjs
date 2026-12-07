// TwistForge — a Rubik's Cube solver for make.fun's
// rubiks-cube-solver-01-run-20261206.
//
// Herbert Kociemba's two-phase algorithm, written from scratch for this run:
// phase 1 drives any cube into the subgroup <U, D, R2, F2, L2, B2> (corners and
// edges oriented, the four middle-slice edges in the slice), phase 2 solves
// inside that subgroup. Three things set this solver apart from the house
// baseline (which stops at its first solution of at most 22 moves): it keeps
// searching inside a fixed node budget for the shortest solution it can find;
// its phase-1 heuristic is the max of three pruning tables, adding a
// (twist, flip) table to the usual (flip, slice) and (twist, slice) pairs; and
// it never repeats a phase-2 search from the same endpoint coordinates at the
// same phase-1 depth.
//
// Everything is deterministic: tables are built from fixed arithmetic, the
// search is bounded by counting nodes (never the wall clock), and no clock,
// environment value or file outside /bot, /input, /output and /tmp influences
// the output. Node 22, standard library only.
//
// The cube model below (face turns, facelet order, move names) is the kit's
// own: generator/subject/cube.mjs in the kit defines the 18 moves and the
// 54-letter facelet string, and the checker replays answers with that file.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces U, R, F, D, L, B. A move number is face * 3 + power (0 quarter turn,
// 1 half turn, 2 counter-quarter); each counts one move in the half-turn
// metric. Move names: U, U2, U', R, R2, R', ... in that order.

export const FACE_NAMES = 'URFDLB';
const POWER_SUFFIX = ['', '2', "'"];
export const moveName = (m) => FACE_NAMES[(m / 3) | 0] + POWER_SUFFIX[m % 3];

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB and edges UR, UF, UL, UB,
// DR, DF, DL, DB, FR, FL, BL, BR, numbered so.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;

// The six face turns as cubie permutations and orientation changes. Applying
// a turn `f` to a cube sends the cubie at position f.cp[to] to position `to`
// and adds f.co[to] (mod 3) to a corner's orientation, f.eo[to] (mod 2) to an
// edge's. (The kit's cube.mjs BASIC, ported from cubejs 1.3.2.)
export const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

const faceletIndex = (face, n) => 9 * FACE_NAMES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [faceletIndex('U', 9), faceletIndex('R', 1), faceletIndex('F', 3)],
  [faceletIndex('U', 7), faceletIndex('F', 1), faceletIndex('L', 3)],
  [faceletIndex('U', 1), faceletIndex('L', 1), faceletIndex('B', 3)],
  [faceletIndex('U', 3), faceletIndex('B', 1), faceletIndex('R', 3)],
  [faceletIndex('D', 3), faceletIndex('F', 9), faceletIndex('R', 7)],
  [faceletIndex('D', 1), faceletIndex('L', 9), faceletIndex('F', 7)],
  [faceletIndex('D', 7), faceletIndex('B', 9), faceletIndex('L', 7)],
  [faceletIndex('D', 9), faceletIndex('R', 9), faceletIndex('B', 7)],
];
const EDGE_FACELET = [
  [faceletIndex('U', 6), faceletIndex('R', 2)], [faceletIndex('U', 8), faceletIndex('F', 2)],
  [faceletIndex('U', 4), faceletIndex('L', 2)], [faceletIndex('U', 2), faceletIndex('B', 2)],
  [faceletIndex('D', 6), faceletIndex('R', 8)], [faceletIndex('D', 2), faceletIndex('F', 8)],
  [faceletIndex('D', 4), faceletIndex('L', 8)], [faceletIndex('D', 8), faceletIndex('B', 8)],
  [faceletIndex('F', 6), faceletIndex('R', 4)], [faceletIndex('F', 4), faceletIndex('L', 6)],
  [faceletIndex('B', 6), faceletIndex('L', 4)], [faceletIndex('B', 4), faceletIndex('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** A cube in cubie form: cp, co (8 corners), ep, eo (12 edges). */
export class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }

  /** The facelet string: 54 letters, faces U, R, F, D, L, B, nine each. */
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACE_NAMES[i];
    for (let i = 0; i < 8; i++) {
      for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    }
    for (let i = 0; i < 12; i++) {
      for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    }
    return out.join('');
  }

  /** The cube a facelet string names, or null when it names no reachable cube. */
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACE_NAMES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }

  /** Applies move number m (face * 3 + power) to this cube. */
  apply(m) {
    const face = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) {
      const ncp = new Array(8);
      const nco = new Array(8);
      for (let to = 0; to < 8; to++) {
        const from = face.cp[to];
        ncp[to] = this.cp[from];
        nco[to] = (this.co[from] + face.co[to]) % 3;
      }
      const nep = new Array(12);
      const neo = new Array(12);
      for (let to = 0; to < 12; to++) {
        const from = face.ep[to];
        nep[to] = this.ep[from];
        neo[to] = (this.eo[from] + face.eo[to]) % 2;
      }
      this.cp = ncp; this.co = nco; this.ep = nep; this.eo = neo;
    }
    return this;
  }
}

// ---------------------------------------------------------------- coordinates
// Phase 1 tracks three coordinates: corner twist (0..2186), edge flip
// (0..2047) and the slice coordinate (0..494), the colex rank of the four
// positions holding middle-slice edges — the solved cube holds them at
// positions 8..11, rank 494. Phase 2 tracks the corner permutation (0..40319),
// the URtoDF edge coordinate (0..20159) and the slice permutation (0..23).
// Each coordinate is a plain number; move tables map (coordinate, move) to
// coordinate, so the search never touches cubie arrays.
//
// Phase 2's edge coordinates are threaded through phase 1 as three subset
// coordinates that stay defined under every move: URtoUL (edges 0..2,
// 0..1319), UBtoDF (edges 3..5, 0..1319) and FRtoBR (edges 8..11, 0..11879).
// At a phase-1 endpoint the slice edges sit at positions 8..11, so FRtoBR's
// combination part is the solved slice and its remainder is the slice
// permutation, and the two edge halves merge into URtoDF. (The corner
// permutation, twist and flip are defined for every cube, so their move
// tables cover all 18 moves directly.)

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const CNK = (n, k) => {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) s = (s * (n - i)) / (i + 1);
  return s;
};

/** Lehmer code of a permutation array (values 0..n-1). */
export function permCode(a) {
  let code = 0;
  for (let i = 0; i < a.length; i++) {
    let smaller = 0;
    for (let j = i + 1; j < a.length; j++) if (a[j] < a[i]) smaller++;
    code += smaller * FACT[a.length - 1 - i];
  }
  return code;
}

/** The permutation of 0..n-1 with a Lehmer code. */
export function permFrom(code, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const d = (code / FACT[n - 1 - i]) | 0;
    code %= FACT[n - 1 - i];
    out[i] = avail.splice(d, 1)[0];
  }
  return out;
}

/** Colex rank of sorted positions p[0] < ... < p[k-1]. */
export const colexRank = (p) => {
  let r = 0;
  for (let j = 0; j < p.length; j++) r += CNK(p[j], j + 1);
  return r;
};
/** The k sorted positions with a colex rank (positions below 12). */
export const colexDecode = (a, k) => {
  const p = new Array(k);
  for (let j = k - 1; j >= 0; j--) {
    p[j] = j;
    while (CNK(p[j] + 1, j + 1) <= a) p[j]++;
    a -= CNK(p[j], j + 1);
  }
  return p;
};

/**
 * The index of a subset of edges: the colex rank of the positions holding the
 * subset's values, times k!, plus the Lehmer code of those values in position
 * order. `values` must be sorted ascending. Defined for any cube, so these
 * coordinates survive every move.
 */
export const subsetIndex = (ep, values) => {
  const k = values.length;
  const set = new Set(values);
  const pos = [];
  const order = [];
  for (let i = 0; i < 12; i++) if (set.has(ep[i])) { pos.push(i); order.push(ep[i]); }
  const ranks = order.map((v) => values.indexOf(v));
  return colexRank(pos) * FACT[k] + permCode(ranks);
};
/** A full edge permutation holding the subset the index names. */
export const subsetDecode = (idx, values) => {
  const k = values.length;
  const a = (idx / FACT[k]) | 0;
  const b = idx % FACT[k];
  const pos = colexDecode(a, k);
  const ranks = permFrom(b, k);
  const ep = new Array(12);
  const rest = [];
  for (let v = 0; v < 12; v++) if (!values.includes(v)) rest.push(v);
  let r = 0;
  const inSubset = new Set(pos);
  for (let i = 0; i < 12; i++) if (!inSubset.has(i)) ep[i] = rest[r++];
  for (let j = 0; j < k; j++) ep[pos[j]] = values[ranks[j]];
  return ep;
};

/** Edges 0..5 among the eight U/D slots: index = colex rank * 720 + Lehmer. */
export const urtoDFOf = (ep) => {
  const pos = [];
  const order = [];
  for (let i = 0; i < 8; i++) if (ep[i] < 6) { pos.push(i); order.push(ep[i]); }
  return colexRank(pos) * 720 + permCode(order);
};
/** A full edge permutation with the URtoDF index, valid inside the subgroup. */
export const urtoDFFrom = (idx) => {
  const a = (idx / 720) | 0;
  const b = idx % 720;
  const pos = colexDecode(a, 6);
  const order = permFrom(b, 6);
  const ep = new Array(12);
  const rest = [6, 7, 8, 9, 10, 11];
  let r = 0;
  const inSet = new Set(pos);
  for (let i = 0; i < 12; i++) if (!inSet.has(i)) ep[i] = rest[r++];
  for (let j = 0; j < 6; j++) ep[pos[j]] = order[j];
  return ep;
};

/** Combine the 0..2-edge coordinate and the 3..5-edge coordinate into URtoDF. */
export const mergeURtoDF = (ul, df) => {
  const epUL = subsetDecode(ul, [0, 1, 2]);
  const epDF = subsetDecode(df, [3, 4, 5]);
  const ep = new Array(12);
  const rest = [6, 7, 8, 9, 10, 11];
  let r = 0;
  for (let i = 0; i < 12; i++) {
    if (epUL[i] < 3) ep[i] = epUL[i];
    else if (epDF[i] >= 3 && epDF[i] < 6) ep[i] = epDF[i];
    else ep[i] = rest[r++];
  }
  return urtoDFOf(ep);
};

export const twistOf = (co) => {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
};
export const coFromTwist = (t) => {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    t = (t / 3) | 0;
    sum += co[i];
  }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
};
export const flipOf = (eo) => {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
};
export const eoFromFlip = (t) => {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = t % 2;
    t = (t / 2) | 0;
    sum += eo[i];
  }
  eo[11] = sum % 2;
  return eo;
};

/** Colex rank of the four slice-edge positions p0 < p1 < p2 < p3 (0..494). */
export const sliceRankOf = (p) => CNK(p[0], 1) + CNK(p[1], 2) + CNK(p[2], 3) + CNK(p[3], 4);
export const sliceOf = (ep) => {
  const p = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) p.push(i);
  return sliceRankOf(p);
};
export const posFromSlice = (s) => {
  const p = new Array(4);
  p[3] = 3;
  while (CNK(p[3] + 1, 4) <= s) p[3]++;
  s -= CNK(p[3], 4);
  p[2] = 2;
  while (CNK(p[2] + 1, 3) <= s) p[2]++;
  s -= CNK(p[2], 3);
  p[1] = 1;
  while (CNK(p[1] + 1, 2) <= s) p[1]++;
  s -= CNK(p[1], 2);
  p[0] = s;
  return p;
};

export const cpermOf = (cp) => permCode(cp);
export const spermOf = (ep) => permCode(ep.slice(8).map((v) => v - 8));

// One quarter turn of face `face` applied to an orientation/permutation array.
const quarterCo = (co, face) => {
  const b = BASIC[face];
  const out = new Array(8);
  for (let to = 0; to < 8; to++) out[to] = (co[b.cp[to]] + b.co[to]) % 3;
  return out;
};
const quarterEo = (eo, face) => {
  const b = BASIC[face];
  const out = new Array(12);
  for (let to = 0; to < 12; to++) out[to] = (eo[b.ep[to]] + b.eo[to]) % 2;
  return out;
};
const quarterCp = (cp, face) => {
  const b = BASIC[face];
  const out = new Array(8);
  for (let to = 0; to < 8; to++) out[to] = cp[b.cp[to]];
  return out;
};
const quarterEp = (ep, face) => {
  const b = BASIC[face];
  const out = new Array(12);
  for (let to = 0; to < 12; to++) out[to] = ep[b.ep[to]];
  return out;
};
// One quarter turn of face `face` applied to a set of slice-edge positions.
const quarterSlicePos = (pos, face) => {
  const b = BASIC[face];
  const set = new Set(pos);
  const out = [];
  for (let to = 0; to < 12; to++) if (set.has(b.ep[to])) out.push(to);
  return out;
};

// ---------------------------------------------------------------- move tables
// twist, flip, slice, cperm and the three edge subsets cover all 18 moves;
// the phase-2 tables cover only the ten moves of the subgroup, in MOVES2
// order. A coordinate is described by how to decode it into an array, how a
// quarter turn steps that array, and how to encode the array back; each table
// entry is then computed from scratch, so a table never depends on the
// previous entry's arithmetic.

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_SLICE = 495;
const N_CPERM = 40320;
const N_EPERM = 20160;
const N_SPERM = 24;
const SLICE_SOLVED = 494;

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
export const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
export const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

const ALL18 = Array.from({ length: 18 }, (_, m) => m);

/**
 * Build a move table for one coordinate over `moves`: entry [i * width + k]
 * is the coordinate reached from i by moves[k]. `spec` is
 * { size, decode, step, encode } and `ArrayType` holds the values.
 */
function buildCoordTable(spec, moves, ArrayType) {
  const width = moves.length;
  const table = new ArrayType(spec.size * width);
  for (let i = 0; i < spec.size; i++) {
    for (let k = 0; k < width; k++) {
      const m = moves[k];
      const face = (m / 3) | 0;
      const times = (m % 3) + 1;
      let state = spec.decode(i);
      for (let p = 0; p < times; p++) state = spec.step(state, face);
      table[i * width + k] = spec.encode(state);
    }
  }
  return table;
}

const COORDS = {
  twist: { size: N_TWIST, decode: coFromTwist, step: quarterCo, encode: twistOf },
  flip: { size: N_FLIP, decode: eoFromFlip, step: quarterEo, encode: flipOf },
  slice: { size: N_SLICE, decode: posFromSlice, step: quarterSlicePos, encode: sliceRankOf },
  cperm: { size: N_CPERM, decode: (c) => permFrom(c, 8), step: quarterCp, encode: cpermOf },
  urtoUL: { size: 1320, decode: (u) => subsetDecode(u, [0, 1, 2]), step: quarterEp, encode: (ep) => subsetIndex(ep, [0, 1, 2]) },
  ubtoDF: { size: 1320, decode: (u) => subsetDecode(u, [3, 4, 5]), step: quarterEp, encode: (ep) => subsetIndex(ep, [3, 4, 5]) },
  frtoBR: { size: 11880, decode: (u) => subsetDecode(u, [8, 9, 10, 11]), step: quarterEp, encode: (ep) => subsetIndex(ep, [8, 9, 10, 11]) },
  urtoDF: { size: N_EPERM, decode: urtoDFFrom, step: quarterEp, encode: urtoDFOf },
  sperm: {
    size: N_SPERM,
    decode: (s) => [0, 1, 2, 3, 4, 5, 6, 7].concat(permFrom(s, 4).map((v) => v + 8)),
    step: quarterEp,
    encode: spermOf,
  },
};

export const T = {};
export function buildMoveTables() {
  T.twist = buildCoordTable(COORDS.twist, ALL18, Int16Array);
  T.flip = buildCoordTable(COORDS.flip, ALL18, Int16Array);
  T.slice = buildCoordTable(COORDS.slice, ALL18, Int16Array);
  T.cperm = buildCoordTable(COORDS.cperm, ALL18, Int32Array);
  T.urtoUL = buildCoordTable(COORDS.urtoUL, ALL18, Int16Array);
  T.ubtoDF = buildCoordTable(COORDS.ubtoDF, ALL18, Int16Array);
  T.frtoBR = buildCoordTable(COORDS.frtoBR, ALL18, Int16Array);
  T.urtoDF = buildCoordTable(COORDS.urtoDF, MOVES2, Int16Array);
  T.sperm = buildCoordTable(COORDS.sperm, MOVES2, Int8Array);
  return T;
}

// ---------------------------------------------------------------- pruning tables
// Each table holds, for a pair of coordinates, the fewest moves that reach
// the solved pair, found by breadth-first search from the solved state. A
// table value is an admissible heuristic for the true distance: the search
// never overestimates, so iterative deepening stays exact. Phase 1 uses
// three tables — (flip, slice), (twist, slice) and (twist, flip) — and takes
// their max; phase 2 uses (corner permutation, slice permutation) and
// (URtoDF, slice permutation).

function buildPrune(size, start, moves, next) {
  const table = new Int8Array(size).fill(-1);
  table[start] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 1;
  queue[0] = start;
  let done = 1;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i] + 1;
    for (let k = 0; k < moves.length; k++) {
      const j = next(i, moves[k]);
      if (table[j] < 0) {
        table[j] = d;
        queue[tail++] = j;
        done++;
      }
    }
  }
  if (done !== size) throw new Error(`pruning table covers ${done} of ${size}`);
  return table;
}

export function buildPruneTables() {
  const moves2idx = Array.from({ length: 10 }, (_, k) => k);
  // Phase 1: index = coordA * 495 + slice (solved slice is rank 494, so the
  // solved pair sits at index 494); (twist, flip) is indexed twist * 2048 +
  // flip with the solved pair at 0.
  T.pFlipSlice = buildPrune(N_FLIP * N_SLICE, SLICE_SOLVED, ALL18, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  });
  T.pTwistSlice = buildPrune(N_TWIST * N_SLICE, SLICE_SOLVED, ALL18, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  });
  T.pTwistFlip = buildPrune(N_TWIST * N_FLIP, 0, ALL18, (i, m) => {
    const flip = i % N_FLIP;
    const twist = (i / N_FLIP) | 0;
    return T.twist[twist * 18 + m] * N_FLIP + T.flip[flip * 18 + m];
  });
  // Phase 2: index = perm * 24 + sperm; moves are the ten of the subgroup,
  // addressed by their position in MOVES2.
  T.pCornerSlice = buildPrune(N_CPERM * N_SPERM, 0, moves2idx, (i, k) => {
    const sp = i % N_SPERM;
    const cp = (i / N_SPERM) | 0;
    return T.cperm[cp * 18 + MOVES2[k]] * N_SPERM + T.sperm[sp * 10 + k];
  });
  T.pEdgeSlice = buildPrune(N_EPERM * N_SPERM, 0, moves2idx, (i, k) => {
    const sp = i % N_SPERM;
    const u = (i / N_SPERM) | 0;
    return T.urtoDF[u * 10 + k] * N_SPERM + T.sperm[sp * 10 + k];
  });
  return T;
}

// ---------------------------------------------------------------- search
// Iterative deepening over the two phases. Phase 1 enumerates its solutions
// at increasing depth; every phase-1 solution is finished by a phase-2 search
// for the shortest completion, and the best total found inside the node
// budget wins. The budget is counted in nodes, never in seconds, so two runs
// agree byte for byte.

export const NODES_PER_CUBE = 80000000;

/** The moves allowed after a move of face `last` (6 means "no previous move"):
 * never the same face twice, and of an opposite pair only the first order
 * (U before D, R before L, F before B) — the other order reaches the same
 * cubes, so skipping it loses nothing. */
function allowedMoves(moves, last) {
  const out = [];
  for (const m of moves) {
    const face = (m / 3) | 0;
    if (last !== 6 && (face === last || face === last - 3)) continue;
    out.push(m);
  }
  return out;
}
const NEXT1 = Array.from({ length: 7 }, (_, last) => allowedMoves(ALL18, last));
const NEXT2 = Array.from({ length: 7 }, (_, last) => allowedMoves(MOVES2, last));
const P2IDX = new Int8Array(18).fill(-1);
MOVES2.forEach((m, k) => { P2IDX[m] = k; });

// One search's mutable state, kept in an object so a fresh cube starts clean.
function freshSearch() {
  return {
    spent: 0,
    budget: 0,
    stop: false,
    best: null,
    bestLen: 23,
    path: new Int8Array(32),
    tried2: new Set(),
  };
}

const h1 = (flip, twist, slice) => Math.max(
  T.pFlipSlice[flip * N_SLICE + slice],
  T.pTwistSlice[twist * N_SLICE + slice],
  T.pTwistFlip[twist * N_FLIP + flip],
);
const h2 = (cp, urtoDF, sp) => Math.max(
  T.pCornerSlice[cp * N_SPERM + sp],
  T.pEdgeSlice[urtoDF * N_SPERM + sp],
);

function phase2(S, depth, togo, cp, urtoDF, sp, last) {
  if (++S.spent > S.budget) {
    S.stop = true;
    return false;
  }
  if (togo === 0) return h2(cp, urtoDF, sp) === 0;
  if (h2(cp, urtoDF, sp) > togo) return false;
  const next = NEXT2[last];
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    const ki = P2IDX[m];
    S.path[depth] = m;
    if (phase2(S, depth + 1, togo - 1, T.cperm[cp * 18 + m], T.urtoDF[urtoDF * 10 + ki], T.sperm[sp * 10 + ki], (m / 3) | 0)) return true;
    if (S.stop) return false;
  }
  return false;
}

function tryPhase2(S, d1, cp, ul, df, fr) {
  // The coordinates arrive already at the phase-1 endpoint (phase 1 threads
  // them): inside the subgroup the slice edges sit at positions 8..11, so
  // FRtoBR's combination part is the solved slice and its remainder is the
  // slice permutation; the two edge halves merge into URtoDF. Two phase-1
  // paths that reach the same (cp, URtoDF, sperm) with the same last face
  // have the same phase-2 options, so the second one is skipped — and it is
  // safe to skip, because the first attempt already searched every phase-2
  // depth the current best length allows, and the best length only shrinks.
  const urtoDF = mergeURtoDF(ul, df);
  const sp = fr % 24;
  const last = d1 === 0 ? 6 : (S.path[d1 - 1] / 3) | 0;
  const key = ((cp * N_EPERM + urtoDF) * N_SPERM + sp) * 6 + last;
  if (S.tried2.has(key)) return;
  S.tried2.add(key);
  const d2min = h2(cp, urtoDF, sp);
  for (let d2 = d2min; d1 + d2 < S.bestLen; d2++) {
    if (phase2(S, d1, d2, cp, urtoDF, sp, last)) {
      S.best = Array.from(S.path.subarray(0, d1 + d2));
      S.bestLen = d1 + d2;
      return;
    }
    if (S.stop) return;
  }
}

function phase1(S, depth, togo, flip, twist, slice, cperm, urtoUL, ubtoDF, frtoBR, last) {
  if (++S.spent > S.budget) {
    S.stop = true;
    return;
  }
  if (togo === 0) {
    // In the subgroup, and the last phase-1 move is not itself a phase-2 move
    // (that solution is found at a shorter phase-1 depth instead).
    if (h1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[S.path[depth - 1]])) {
      tryPhase2(S, depth, cperm, urtoUL, ubtoDF, frtoBR);
    }
    return;
  }
  if (h1(flip, twist, slice) > togo) return;
  const next = NEXT1[last];
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    S.path[depth] = m;
    phase1(S, depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], T.slice[slice * 18 + m], T.cperm[cperm * 18 + m], T.urtoUL[urtoUL * 18 + m], T.ubtoDF[ubtoDF * 18 + m], T.frtoBR[frtoBR * 18 + m], (m / 3) | 0);
    if (S.stop) return;
  }
}

/**
 * The shortest solution of `cube` the search finds inside its node budget:
 * phase 1 by iterative deepening (at most 12 moves, the subgroup's diameter),
 * then for each phase-1 solution the shortest phase-2 completion. A first
 * solution is always found quickly; the budget then buys shorter ones. If
 * the budget runs out before any solution, the search restarts with a larger
 * one — still node-counted, still deterministic.
 */
export function solve(cube) {
  const flip0 = flipOf(cube.eo);
  const twist0 = twistOf(cube.co);
  const slice0 = sliceOf(cube.ep);
  const cperm0 = cpermOf(cube.cp);
  const urtoUL0 = subsetIndex(cube.ep, [0, 1, 2]);
  const ubtoDF0 = subsetIndex(cube.ep, [3, 4, 5]);
  const frtoBR0 = subsetIndex(cube.ep, [8, 9, 10, 11]);
  const h1min = h1(flip0, twist0, slice0);
  for (const nodes of [NODES_PER_CUBE, NODES_PER_CUBE * 2]) {
    const S = freshSearch();
    S.budget = nodes;
    for (let d1 = h1min; d1 <= 12 && d1 < S.bestLen && !S.stop; d1++) {
      S.tried2 = new Set();
      phase1(S, 0, d1, flip0, twist0, slice0, cperm0, urtoUL0, ubtoDF0, frtoBR0, 6);
    }
    if (S.best !== null) {
      solve.lastNodes = S.spent;
      return S.best;
    }
  }
  throw new Error('no solution found within the node budget');
}

// ---------------------------------------------------------------- driver
// One run answers every instance of the set: /input/<id>/cube.txt in,
// /output/<id>/solution.txt out, a move string in the checker's format.

export const lastRunStats = { nodesPerCube: [] };

export function solveSet(inputDir, outputDir) {
  buildMoveTables();
  buildPruneTables();
  for (const id of readdirSync(inputDir).sort()) {
    const cube = Cube.fromFacelets(readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim());
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    const moves = solveWithAxes(cube);
    lastRunStats.nodesPerCube.push({ id, moves: moves.length, nodes: solveWithAxes.lastNodes });
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
  return lastRunStats;
}

// ---------------------------------------------------------------- other axes
// The two-phase optimum depends on which opposite face pair plays the
// special U/D role (the twist/flip/slice coordinates are all defined against
// it), so the solver tries all three axes and keeps the shortest solution.
// An axis change is a face permutation pi (a proper rotation: pi1 turns
// about the F/B axis, pi2 about the R/L axis). Relabelling the faces by pi
// transforms a facelet string in two parts: each letter is renamed by pi,
// and each facelet moves to the position of the corresponding facelet of the
// corner/edge whose faces pi maps — the position permutation sigma is read
// off the kit's own CORNER_FACELET / EDGE_FACELET tables, so no 3D geometry
// is assumed. A move on new face Y is a move on old face pi^-1(Y), same
// power (pi is a proper rotation, so clockwise stays clockwise).

const AXIS_PERMS = [
  [0, 1, 2, 3, 4, 5], // identity: U/D axis
  [1, 3, 2, 4, 0, 5], // U->R, R->D, D->L, L->U: R/L axis
  [2, 1, 3, 5, 4, 0], // U->F, F->D, D->B, B->U: F/B axis
];

const faceOfPos = (i) => (i / 9) | 0;
/** The corner/edge position whose faces are exactly `faces` (a sorted list). */
function positionWithFaces(table, faces) {
  const want = faces.slice().sort((a, b) => a - b).join(',');
  for (let p = 0; p < table.length; p++) {
    const got = table[p].map(faceOfPos).sort((a, b) => a - b).join(',');
    if (got === want) return p;
  }
  throw new Error(`no position with faces ${want}`);
}

/** The facelet-position permutation sigma for face permutation pi. */
function sigmaFor(pi) {
  const sigma = new Array(54);
  const mapFacelets = (table) => {
    for (let p = 0; p < table.length; p++) {
      const oldFaces = table[p].map(faceOfPos);
      const newFaces = oldFaces.map((f) => pi[f]);
      const q = positionWithFaces(table, newFaces);
      for (let n = 0; n < table[p].length; n++) {
        const oldFace = oldFaces[n];
        const newFace = pi[oldFace];
        const n2 = table[q].findIndex((pos) => faceOfPos(pos) === newFace);
        sigma[table[p][n]] = table[q][n2];
      }
    }
  };
  mapFacelets(CORNER_FACELET);
  mapFacelets(EDGE_FACELET);
  for (let f = 0; f < 6; f++) sigma[9 * f + 4] = 9 * pi[f] + 4;
  // sigma must be a permutation of 0..53.
  const seen = new Set(sigma);
  if (seen.size !== 54 || sigma.some((v) => v === undefined)) throw new Error('sigma is not a permutation');
  return sigma;
}

/** The facelet string of the cube with its faces relabelled by pi. */
export function relabeledFacelets(s, pi) {
  const sigma = sigmaFor(pi);
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[sigma[i]] = FACE_NAMES[pi[FACE_NAMES.indexOf(s[i])]];
  return out.join('');
}

/** Inverse of a face permutation. */
const invertPerm = (pi) => {
  const inv = new Array(6);
  for (let f = 0; f < 6; f++) inv[pi[f]] = f;
  return inv;
};

/**
 * The shortest solution over the three axes: solve the cube as-is and with
 * its faces relabelled onto each other axis, map the winning moves back to
 * the original faces, and return them. Ties keep the earliest axis, so the
 * choice is deterministic.
 */
export function solveWithAxes(cube) {
  const base = cube.toFacelets();
  let best = null;
  let nodes = 0;
  for (const pi of AXIS_PERMS) {
    const relabeled = pi === AXIS_PERMS[0] ? base : relabeledFacelets(base, pi);
    const target = Cube.fromFacelets(relabeled);
    if (target === null) throw new Error('relabeled cube names no cube');
    const moves = solve(target);
    nodes += solve.lastNodes;
    if (best === null || moves.length < best.length) {
      const inv = invertPerm(pi);
      best = moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
    }
  }
  solveWithAxes.lastNodes = nodes;
  return best;
}
