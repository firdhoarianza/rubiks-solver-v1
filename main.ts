// A deterministic two-phase Rubik's Cube solver for the make.fun 3x3 competition.
// It uses Kociemba's phase decomposition: first enter the U/D-turn + half-turn
// subgroup, then solve inside that subgroup.  All search limits are node counts.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const U = 0, R = 1, F = 2, D = 3, L = 4, B = 5;
const FACES = 'URFDLB';
const CLOCK = [0, 1, 2];
const HALF = [1];
const CW = [0], CCW = [2];

const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_NAMES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Cubie permutations for the six clockwise quarter turns, in U R F D L B order.
const TURN_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const TURN_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const TURN_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const TURN_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function identity(): Cubie {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

function cornerMul(c: Cubie, face: number): void {
  const cp = new Array<number>(8), co = new Array<number>(8);
  const p = TURN_CP[face], o = TURN_CO[face];
  for (let to = 0; to < 8; to++) {
    const from = p[to];
    cp[to] = c.cp[from];
    co[to] = (c.co[from] + o[to]) % 3;
  }
  c.cp = cp; c.co = co;
}

function edgeMul(c: Cubie, face: number): void {
  const ep = new Array<number>(12), eo = new Array<number>(12);
  const p = TURN_EP[face], o = TURN_EO[face];
  for (let to = 0; to < 12; to++) {
    const from = p[to];
    ep[to] = c.ep[from];
    eo[to] = (c.eo[from] + o[to]) & 1;
  }
  c.ep = ep; c.eo = eo;
}

function turn(c: Cubie, move: number): void {
  const f = (move / 3) | 0;
  const times = (move % 3) + 1;
  for (let i = 0; i < times; i++) { cornerMul(c, f); edgeMul(c, f); }
}

function apply(c: Cubie, moves: number[]): void {
  for (const m of moves) turn(c, m);
}

function fromFacelets(s: string): Cubie | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let f = 0; f < 6; f++) if (s[9 * f + 4] !== FACES[f]) return null;
  const c = identity();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    const f0 = CORNER_FACELET[i][0], f1 = CORNER_FACELET[i][1], f2 = CORNER_FACELET[i][2];
    let found = -1, ori = 0;
    for (let j = 0; j < 8; j++) {
      const n = CORNER_NAMES[j];
      for (let r = 0; r < 3; r++) {
        if (s[f0] === n[r] && s[f1] === n[(r + 1) % 3] && s[f2] === n[(r + 2) % 3]) { found = j; ori = (3 - r) % 3; break; }
      }
      if (found >= 0) break;
    }
    if (found < 0 || seenC.has(found)) return null;
    seenC.add(found); c.cp[i] = found; c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let found = -1, ori = 0;
    for (let j = 0; j < 12; j++) {
      if (EDGE_NAMES[j][0] === a && EDGE_NAMES[j][1] === b) { found = j; ori = 0; break; }
      if (EDGE_NAMES[j][1] === a && EDGE_NAMES[j][0] === b) { found = j; ori = 1; break; }
    }
    if (found < 0 || seenE.has(found)) return null;
    seenE.add(found); c.ep[i] = found; c.eo[i] = ori;
  }
  return c;
}

function toFacelets(c: Cubie): string {
  const out = new Array<string>(54);
  for (let f = 0; f < 6; f++) out[9 * f + 4] = FACES[f];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_NAMES[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) & 1]] = EDGE_NAMES[c.ep[i]][n];
  return out.join('');
}

function solved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

const choose = (n: number, k: number): number => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let v = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) { v *= i; v /= j; }
  return v;
};
const factorial = (n: number): number => { let v = 1; for (let i = 2; i <= n; i++) v *= i; return v; };
const rotL = (a: number[], l: number, r: number): void => { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; };
const rotR = (a: number[], l: number, r: number): void => { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; };

type Coord = { set(c: Cubie, x: number): void; get(c: Cubie): number };
function permCoord(corners: boolean, lo: number, hi: number, fromEnd = false): Coord {
  const count = hi - lo;
  const maxB = factorial(count + 1);
  const maxAll = corners ? 7 : 11;
  const key = corners ? 'cp' : 'ep';
  const work = new Array<number>(count + 1).fill(0);
  return {
    set(c, index) {
      for (let i = 0; i <= count; i++) work[i] = i + lo;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const p = (c as any)[key] as number[];
      for (let i = 0; i <= maxAll; i++) p[i] = -1;
      for (let j = 1; j <= count; j++) {
        let k = b % (j + 1); b = (b / (j + 1)) | 0;
        while (k-- > 0) rotR(work, 0, j);
      }
      let x = count;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const q = choose(maxAll - j, x + 1);
          if (a >= q) { p[j] = work[count - x]; a -= q; x--; }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const q = choose(j, x + 1);
          if (a >= q) { p[j] = work[x]; a -= q; x--; }
        }
      }
    },
    get(c) {
      const p = (c as any)[key] as number[];
      for (let i = 0; i <= count; i++) work[i] = -1;
      let a = 0, b = 0, x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) if (p[j] >= lo && p[j] <= hi) { a += choose(maxAll - j, x + 1); work[count - x] = p[j]; x++; }
      } else {
        for (let j = 0; j <= maxAll; j++) if (p[j] >= lo && p[j] <= hi) { a += choose(j, x + 1); work[x] = p[j]; x++; }
      }
      for (let j = count; j >= 0; j--) {
        let k = 0;
        while (work[j] !== lo + j) { rotL(work, 0, j); k++; }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const TWIST = {
  set(c: Cubie, v: number): void {
    let sum = 0;
    for (let i = 6; i >= 0; i--) { const o = v % 3; v = (v / 3) | 0; c.co[i] = o; sum += o; }
    c.co[7] = (3 - sum % 3) % 3;
  },
  get(c: Cubie): number { let v = 0; for (let i = 0; i < 7; i++) v = 3 * v + c.co[i]; return v; },
};
const FLIP = {
  set(c: Cubie, v: number): void {
    let sum = 0;
    for (let i = 10; i >= 0; i--) { const o = v & 1; v >>= 1; c.eo[i] = o; sum += o; }
    c.eo[11] = (2 - sum % 2) % 2;
  },
  get(c: Cubie): number { let v = 0; for (let i = 0; i < 11; i++) v = (v << 1) | c.eo[i]; return v; },
};
const URF_DLF = permCoord(true, 0, 5);
const UR_UL = permCoord(false, 0, 2);
const UB_DF = permCoord(false, 3, 5);
const UR_DF = permCoord(false, 0, 5);
const FR_BR = permCoord(false, 8, 11, true);

const N_TWIST = 2187, N_FLIP = 2048, N_FR = 11880, N_SLICE1 = 495, N_SLICE2 = 24;
const N_PCORNER = 20160, N_PEDGE = 20160, N_URUL = 1320, N_UBDF = 1320;
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IS2 = new Uint8Array(18);
for (const m of MOVES2) IS2[m] = 1;

// A fixed ordering gives the search a deterministic tie-break.  Opposite faces
// are allowed only in one order to avoid duplicate sequences.
const ORDER1 = [0, 1, 2, 3, 4, 5];
function nextMoves(onlyPhase2: boolean): Int8Array[] {
  const out: Int8Array[] = [];
  for (let last = 0; last <= 6; last++) {
    const row: number[] = [];
    for (const face of ORDER1) {
      if (last !== 6 && (face === last || (face === last - 3 && face > last - 3))) continue;
      for (let p = 0; p < 3; p++) {
        const m = face * 3 + p;
        if (!onlyPhase2 || IS2[m]) row.push(m);
      }
    }
    out.push(Int8Array.from(row));
  }
  return out;
}
const NEXT1 = nextMoves(false);
const NEXT2 = nextMoves(true);

const tables: any = {};
function moveTable(which: Coord, size: number, corners: boolean): Int32Array {
  const t = new Int32Array(size * 18);
  const c = identity();
  for (let i = 0; i < size; i++) {
    which.set(c, i);
    for (let f = 0; f < 6; f++) {
      for (let p = 0; p < 3; p++) {
        if (corners) cornerMul(c, f); else edgeMul(c, f);
        t[i * 18 + f * 3 + p] = which.get(c);
      }
      if (corners) cornerMul(c, f); else edgeMul(c, f);
    }
  }
  return t;
}

function pruneTable(size: number, moves: readonly number[], next: (i: number, m: number) => number): Uint8Array {
  const t = new Uint8Array(size).fill(255);
  t[0] = 0;
  let filled = 1;
  for (let d = 0; filled < size; d++) {
    for (let i = 0; i < size; i++) if (t[i] === d) for (const m of moves) {
      const j = next(i, m);
      if (t[j] === 255) { t[j] = d + 1; filled++; }
    }
  }
  return t;
}

function buildTables(): void {
  if (tables.ready) return;
  const allMoves = Array.from({ length: 18 }, (_, i) => i);
  const T = tables;
  T.twist = moveTable(TWIST, N_TWIST, true);
  T.flip = moveTable(FLIP, N_FLIP, false);
  T.fr = moveTable(FR_BR, N_FR, false);
  T.pc = moveTable(URF_DLF, N_PCORNER, true);
  T.pe = moveTable(UR_DF, N_PEDGE, false);
  T.urul = moveTable(UR_UL, N_URUL, false);
  T.ubdf = moveTable(UB_DF, N_UBDF, false);

  // Build the pair tables directly by BFS to avoid one value at a time.
  T.sliceTwist = pruneTable(N_SLICE1 * N_TWIST, allMoves, (i, m) => {
    const s = (i / N_TWIST) | 0, t = i % N_TWIST;
    return (((T.fr[s * 24 * 18 + m] / 24) | 0) * N_TWIST + T.twist[t * 18 + m]);
  });
  T.sliceFlip = pruneTable(N_SLICE1 * N_FLIP, allMoves, (i, m) => {
    const s = (i / N_FLIP) | 0, f = i % N_FLIP;
    return (((T.fr[s * 24 * 18 + m] / 24) | 0) * N_FLIP + T.flip[f * 18 + m]);
  });
  T.twistFlip = pruneTable(N_TWIST * N_FLIP, allMoves, (i, m) => {
    const f = (i / N_TWIST) | 0, t = i % N_TWIST;
    return T.flip[f * 18 + m] * N_TWIST + T.twist[t * 18 + m];
  });

  T.merge = new Int32Array(336 * 336);
  const a = identity(), b = identity();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      UR_UL.set(a, x); UB_DF.set(b, y);
      let ok = true;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { ok = false; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = ok ? UR_DF.get(b) : -1;
    }
  }

  T.sliceCornerParity = pruneTable(N_SLICE2 * N_PCORNER * 2, MOVES2, (i, m) => {
    const p = i % 2, s = ((i / 2) | 0) % N_SLICE2, c = (i / (2 * N_SLICE2)) | 0;
    return (T.pc[c * 18 + m] * N_SLICE2 + T.fr[s * 18 + m]) * 2 + PARITY_MOVE[p][m];
  });
  T.sliceEdgeParity = pruneTable(N_SLICE2 * N_PEDGE * 2, MOVES2, (i, m) => {
    const p = i % 2, s = ((i / 2) | 0) % N_SLICE2, c = (i / (2 * N_SLICE2)) | 0;
    return (T.pe[c * 18 + m] * N_SLICE2 + T.fr[s * 18 + m]) * 2 + PARITY_MOVE[p][m];
  });
  T.ready = true;
}

function cornerParity(c: Cubie): number {
  let p = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) p++;
  return p & 1;
}

type Result = { moves: number[] | null; nodes: number };

function solveCube(start: Cubie, maxLength: number, nodeBudget: number): Result {
  buildTables();
  const T = tables;
  const c = { cp: start.cp.slice(), co: start.co.slice(), ep: start.ep.slice(), eo: start.eo.slice() };
  const flip0 = FLIP.get(c), twist0 = TWIST.get(c), fr0 = FR_BR.get(c);
  const slice0 = (fr0 / 24) | 0, par0 = cornerParity(c);
  const pc0 = URF_DLF.get(c), urul0 = UR_UL.get(c), ubdf0 = UB_DF.get(c);
  const path = new Int8Array(64);
  let best: number[] | null = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let halted = false;

  const h1 = (flip: number, twist: number, slice: number): number =>
    Math.max(T.sliceFlip[slice * N_FLIP + flip], T.sliceTwist[slice * N_TWIST + twist], T.twistFlip[flip * N_TWIST + twist]);
  const h2 = (edge: number, corner: number, fr: number, par: number): number =>
    Math.max(T.sliceEdgeParity[(N_SLICE2 * edge + fr) * 2 + par], T.sliceCornerParity[(N_SLICE2 * corner + fr) * 2 + par]);

  function phase2(depth: number, left: number, edge: number, corner: number, fr: number, par: number, last: number): boolean {
    if (++spent > nodeBudget) { halted = true; return false; }
    if (h2(edge, corner, fr, par) > left) return false;
    if (left === 0) return h2(edge, corner, fr, par) === 0;
    for (const m of NEXT2[last]) {
      path[depth] = m;
      if (phase2(depth + 1, left - 1, T.pe[edge * 18 + m], T.pc[corner * 18 + m], T.fr[fr * 18 + m], PARITY_MOVE[par][m], (m / 3) | 0)) return true;
      if (halted) return false;
    }
    return false;
  }

  function startPhase2(d1: number): void {
    let corner = pc0, fr = fr0, par = par0, urul = urul0, ubdf = ubdf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      corner = T.pc[corner * 18 + m];
      fr = T.fr[fr * 18 + m];
      par = PARITY_MOVE[par][m];
      urul = T.urul[urul * 18 + m];
      ubdf = T.ubdf[ubdf * 18 + m];
    }
    const edge = T.merge[urul * 336 + ubdf];
    if (edge < 0) return;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const low = h2(edge, corner, fr, par);
    for (let d2 = low; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, edge, corner, fr, par, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (halted) return;
    }
  }

  function phase1(depth: number, left: number, flip: number, twist: number, slice: number, last: number): void {
    if (++spent > nodeBudget) { halted = true; return; }
    const h = h1(flip, twist, slice);
    if (h > left) return;
    if (left === 0) {
      if (h === 0 && (depth === 0 || !IS2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    for (const m of NEXT1[last]) {
      path[depth] = m;
      phase1(depth + 1, left - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.fr[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (halted) return;
    }
  }

  for (let d = 0; d < bestLen && !halted; d++) phase1(0, d, flip0, twist0, slice0, 6);
  return { moves: best, nodes: spent };
}

function moveName(m: number): string {
  return FACES[(m / 3) | 0] + (m % 3 === 0 ? '' : m % 3 === 1 ? '2' : "'");
}

function main(): void {
  const input = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildTables();
  for (const id of readdirSync(input).sort()) {
    const text = readFileSync(join(input, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(text);
    if (cube === null) throw new Error(`${id}: invalid cube`);
    let result = solveCube(cube, 22, 22000000);
    if (result.moves === null) result = solveCube(cube, 22, 40000000);
    const out = (result.moves ?? []).map(moveName).join(' ') + '\n';
    mkdirSync(join(output, id), { recursive: true });
    writeFileSync(join(output, id, 'solution.txt'), out);
  }
}

main();
