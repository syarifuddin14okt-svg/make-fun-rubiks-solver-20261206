// Rubik's Cube solver: Kociemba two-phase search, implemented from scratch.
//
// Phase 1 drives twist, flip and slice coordinates to the subgroup
// <U,D,R2,L2,F2,B2>; phase 2 solves inside that subgroup. Unlike a
// first-solution solver, this program keeps enumerating phase-1
// endpoints at increasing depth and re-solving phase 2 under a
// shrinking bound, over several views of the cube (rotations and the
// inverse cube), keeping the shortest solution found. Work is budgeted
// by node count, never by the clock, so two runs write identical bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
// Corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB FR FL BL BR.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
// The six clockwise quarter turns as cubie permutations + orientation deltas.
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

function parseFacelets(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const cols = CORNER_FACELET[i].map((j) => s[j]);
    let ori = 0;
    while (ori < 3 && cols[ori] !== 'U' && cols[ori] !== 'D') ori++;
    const c1 = cols[(ori + 1) % 3], c2 = cols[(ori + 2) % 3];
    for (let j = 0; j < 8; j++) {
      if (CORNER_COLOR[j].includes(cols[ori]) && CORNER_COLOR[j].includes(c1) && CORNER_COLOR[j].includes(c2)) {
        cp[i] = j; co[i] = ori % 3; break;
      }
    }
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    for (let j = 0; j < 12; j++) {
      if (EDGE_COLOR[j][0] === a && EDGE_COLOR[j][1] === b) { ep[i] = j; eo[i] = 0; break; }
      if (EDGE_COLOR[j][0] === b && EDGE_COLOR[j][1] === a) { ep[i] = j; eo[i] = 1; break; }
    }
  }
  return { cp, co, ep, eo };
}

function applyMove(c, m) {
  const b = BASIC[(m / 3) | 0];
  for (let k = 0; k <= m % 3; k++) {
    const cp = c.cp.slice(), co = c.co.slice(), ep = c.ep.slice(), eo = c.eo.slice();
    for (let to = 0; to < 8; to++) { const f = b.cp[to]; c.cp[to] = cp[f]; c.co[to] = (co[f] + b.co[to]) % 3; }
    for (let to = 0; to < 12; to++) { const f = b.ep[to]; c.ep[to] = ep[f]; c.eo[to] = (eo[f] + b.eo[to]) % 2; }
  }
  return c;
}
const clone = (c) => ({ cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() });

// ---- coordinates ----
const Cnk = [];
for (let n = 0; n < 13; n++) { Cnk.push([1]); for (let k = 1; k <= n; k++) Cnk[n].push((Cnk[n - 1][k - 1] || 0) + (Cnk[n - 1][k] || 0)); }
const twistOf = (co) => { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; };
const flipOf = (eo) => { let t = 0; for (let i = 0; i < 11; i++) t = t * 2 + eo[i]; return t; };
function sliceOf(ep) {
  let rank = 0, k = 1;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { rank += Cnk[i][k] || 0; k++; }
  return rank;
}
const SOLVED_SLICE = sliceOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
function permRank(p) {
  let r = 0;
  for (let i = 0; i < p.length; i++) {
    let cnt = 0;
    for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) cnt++;
    r = r * (p.length - i) + cnt;
  }
  return r;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function permUnrank(r, n) {
  const avail = Array.from({ length: n }, (_, i) => i), p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (r / f) | 0; r -= idx * f;
    p[i] = avail[idx];
    for (let j = idx; j < n - 1 - i; j++) avail[j] = avail[j + 1];
  }
  return p;
}

// Representative cubie for a coordinate value, for move-table generation.
function repTwist(t) {
  const co = new Array(8); let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; t = (t / 3) | 0; sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3;
  return { cp: [0,1,2,3,4,5,6,7], co, ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo: new Array(12).fill(0) };
}
function repFlip(t) {
  const eo = new Array(12); let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = t % 2; t = (t / 2) | 0; sum += eo[i]; }
  eo[11] = sum % 2;
  return { cp: [0,1,2,3,4,5,6,7], co: new Array(8).fill(0), ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo };
}
function repSlice(rank) {
  const pos = [];
  let k = 4;
  for (let i = 11; i >= 0 && k > 0; i--) {
    if ((Cnk[i][k] || 0) <= rank) { rank -= Cnk[i][k] || 0; pos.unshift(i); k--; }
  }
  const ep = new Array(12); let sliceEdge = 8, udEdge = 0;
  for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? sliceEdge++ : udEdge++;
  return { cp: [0,1,2,3,4,5,6,7], co: new Array(8).fill(0), ep, eo: new Array(12).fill(0) };
}

const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U U2 U' D D2 D' R2 F2 L2 B2

function moveTable(size, rep, encode, moves) {
  const tab = new Int32Array(size * moves.length);
  for (let v = 0; v < size; v++) {
    const base = rep(v);
    for (let mi = 0; mi < moves.length; mi++) tab[v * moves.length + mi] = encode(applyMove(clone(base), moves[mi]));
  }
  return tab;
}
const ALL18 = Array.from({ length: 18 }, (_, i) => i);
const twistMove = moveTable(2187, repTwist, (c) => twistOf(c.co), ALL18);
const flipMove = moveTable(2048, repFlip, (c) => flipOf(c.eo), ALL18);
const sliceMove = moveTable(495, repSlice, (c) => sliceOf(c.ep), ALL18);
const cornerMove = moveTable(40320, (v) => ({ cp: permUnrank(v, 8), co: new Array(8).fill(0), ep: [0,1,2,3,4,5,6,7,8,9,10,11], eo: new Array(12).fill(0) }), (c) => permRank(c.cp), P2MOVES);
const udEdgeMove = moveTable(40320, (v) => ({ cp: [0,1,2,3,4,5,6,7], co: new Array(8).fill(0), ep: [...permUnrank(v, 8), 8, 9, 10, 11], eo: new Array(12).fill(0) }), (c) => permRank(c.ep.slice(0, 8)), P2MOVES);
const slicePermMove = moveTable(24, (v) => ({ cp: [0,1,2,3,4,5,6,7], co: new Array(8).fill(0), ep: [0,1,2,3,4,5,6,7, ...permUnrank(v, 4).map((x) => x + 8)], eo: new Array(12).fill(0) }), (c) => permRank(c.ep.slice(8).map((x) => x - 8)), P2MOVES);

// ---- pruning tables (BFS over coordinate pairs) ----
function pruneTable(sizeA, sizeB, moveA, moveB, nMoves, originA, originB) {
  const tab = new Uint8Array(sizeA * sizeB).fill(255);
  const qa = new Int32Array(sizeA * sizeB), qb = new Int32Array(sizeA * sizeB);
  let head = 0, tail = 0;
  tab[originA * sizeB + originB] = 0;
  qa[tail] = originA; qb[tail] = originB; tail++;
  while (head < tail) {
    const a = qa[head], b = qb[head]; head++;
    const d = tab[a * sizeB + b] + 1;
    const aBase = a * nMoves, bBase = b * nMoves;
    for (let mi = 0; mi < nMoves; mi++) {
      const na = moveA[aBase + mi], nb = moveB[bBase + mi];
      const nxt = na * sizeB + nb;
      if (tab[nxt] === 255) { tab[nxt] = d; qa[tail] = na; qb[tail] = nb; tail++; }
    }
  }
  return tab;
}
const pruneTwistFlip = pruneTable(2187, 2048, twistMove, flipMove, 18, 0, 0);
const pruneTwistSlice = pruneTable(2187, 495, twistMove, sliceMove, 18, 0, SOLVED_SLICE);
const pruneFlipSlice = pruneTable(2048, 495, flipMove, sliceMove, 18, 0, SOLVED_SLICE);
const pruneCornerSlice = pruneTable(40320, 24, cornerMove, slicePermMove, 10, 0, 0);
const pruneUdSlice = pruneTable(40320, 24, udEdgeMove, slicePermMove, 10, 0, 0);

// ---- search ----
// Global incumbent shared across views of one cube.
let best = 99, bestSol = null;
let nodes = 0, nodeCap = 0, aborted = false;
let endpointCap = 0, endpointAborted = false;
const path1 = new Int32Array(24), path2 = new Int32Array(24);

// Simplify a move list: merge same-face neighbours (also across a
// commuting opposite face), drop cancellations. Returns a new array.
function simplify(moves) {
  const out = [];
  for (const m of moves) {
    let cur = m;
    for (;;) {
      const n = out.length;
      if (n === 0) { out.push(cur); break; }
      const last = out[n - 1], lf = (last / 3) | 0, cf = (cur / 3) | 0;
      if (lf === cf) {
        const power = ((last % 3) + 1 + (cur % 3) + 1) % 4;
        out.pop();
        if (power === 0) break;
        cur = cf * 3 + power - 1;
        continue;
      }
      if (n >= 2 && lf % 3 === cf % 3) {
        // cur commutes with last; try merging with the one before.
        const prev = out[n - 2], pf = (prev / 3) | 0;
        if (pf === cf) {
          const power = ((prev % 3) + 1 + (cur % 3) + 1) % 4;
          out.splice(n - 2, 1);
          if (power === 0) break;
          cur = cf * 3 + power - 1;
          continue;
        }
      }
      out.push(cur); break;
    }
  }
  return out;
}

// Phase 2: iterative-deepening DFS. The first solution found for an
// endpoint is its shortest phase 2; the limit never exceeds `bound`,
// the length that would beat the incumbent.
function search2dfs(corner, ud, slicePerm, limit, depth, prevFace, d1, toOriginal) {
  if (aborted || endpointAborted) return false;
  if (++nodes > nodeCap) { aborted = true; return false; }
  if (nodes > endpointCap) { endpointAborted = true; return false; }
  if (corner === 0 && ud === 0 && slicePerm === 0) {
    const total = [];
    for (let i = 0; i < d1; i++) total.push(path1[i]);
    for (let i = 0; i < depth; i++) total.push(path2[i]);
    const simple = simplify(toOriginal(total));
    if (simple.length < best) { best = simple.length; bestSol = simple; }
    return true;
  }
  if (depth >= limit) return false;
  const h = Math.max(pruneCornerSlice[corner * 24 + slicePerm], pruneUdSlice[ud * 24 + slicePerm]);
  if (h > limit - depth) return false;
  for (let mi = 0; mi < 10; mi++) {
    const m = P2MOVES[mi], face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (prevFace >= 0 && face % 3 === prevFace % 3 && face < prevFace) continue;
    path2[depth] = m;
    if (search2dfs(cornerMove[corner * 10 + mi], udEdgeMove[ud * 10 + mi], slicePermMove[slicePerm * 10 + mi], limit, depth + 1, face, d1, toOriginal)) return true;
    if (aborted || endpointAborted) return false;
  }
  return false;
}
function search2(corner, ud, slicePerm, bound, d1, toOriginal) {
  const h = Math.max(pruneCornerSlice[corner * 24 + slicePerm], pruneUdSlice[ud * 24 + slicePerm]);
  // Cap the work spent proving one endpoint: other endpoints are
  // usually a better use of the budget than one hard phase 2.
  endpointCap = nodes + 30000;
  endpointAborted = false;
  for (let limit = h; limit <= bound && !aborted && !endpointAborted; limit++) {
    if (search2dfs(corner, ud, slicePerm, limit, 0, -1, d1, toOriginal)) return true;
  }
  return false;
}

// Corner/edge permutation of each of the 18 moves, as source indices:
// newCp[to] = oldCp[MOVE_CP[m][to]]. Phase 2 needs only permutations,
// so phase 1 maintains cp/ep in per-depth slots instead of cloning.
const MOVE_CP = [], MOVE_EP = [];
for (let m = 0; m < 18; m++) {
  let cpIdx = [0, 1, 2, 3, 4, 5, 6, 7], epIdx = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const b = BASIC[(m / 3) | 0];
  for (let k = 0; k <= m % 3; k++) {
    cpIdx = b.cp.map((f) => cpIdx[f]);
    epIdx = b.ep.map((f) => epIdx[f]);
  }
  MOVE_CP.push(cpIdx); MOVE_EP.push(epIdx);
}
const cpAt = Array.from({ length: 25 }, () => new Int8Array(8));
const epAt = Array.from({ length: 25 }, () => new Int8Array(12));

// Phase 1: enumerate every endpoint at exactly `d1` moves; at each,
// try phase 2 with a bound that would beat the incumbent.
function search1(twist, flip, slice, d1, depth, prevFace, toOriginal) {
  if (aborted) return;
  if (++nodes > nodeCap) { aborted = true; return; }
  if (depth === d1) {
    if (twist === 0 && flip === 0 && slice === SOLVED_SLICE) {
      const bound = best - 1 - d1;
      if (bound < 0) return;
      const corner = permRank(Array.from(cpAt[d1]));
      const ud = permRank(Array.from(epAt[d1].slice(0, 8)));
      const sp = permRank(Array.from(epAt[d1].slice(8)).map((x) => x - 8));
      search2(corner, ud, sp, bound, d1, toOriginal);
    }
    return;
  }
  const h = Math.max(pruneTwistSlice[twist * 495 + slice], pruneFlipSlice[flip * 495 + slice], pruneTwistFlip[twist * 2048 + flip]);
  if (h > d1 - depth) return;
  const cp = cpAt[depth], ep = epAt[depth], ncp = cpAt[depth + 1], nep = epAt[depth + 1];
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (prevFace >= 0 && face % 3 === prevFace % 3 && face < prevFace) continue;
    path1[depth] = m;
    const mcp = MOVE_CP[m], mep = MOVE_EP[m];
    for (let to = 0; to < 8; to++) ncp[to] = cp[mcp[to]];
    for (let to = 0; to < 12; to++) nep[to] = ep[mep[to]];
    search1(twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m], d1, depth + 1, face, toOriginal);
    if (aborted) return;
  }
}

// One view of the cube: enumerate phase-1 depths upward while the node
// budget for this view lasts and a shorter total is still possible.
function solveView(cubie, toOriginal, budget, maxD1) {
  nodeCap = nodes + budget;
  aborted = false;
  const twist = twistOf(cubie.co), flip = flipOf(cubie.eo), slice = sliceOf(cubie.ep);
  const h0 = Math.max(pruneTwistSlice[twist * 495 + slice], pruneFlipSlice[flip * 495 + slice], pruneTwistFlip[twist * 2048 + flip]);
  cpAt[0].set(cubie.cp); epAt[0].set(cubie.ep);
  for (let d1 = h0; d1 < best && d1 <= maxD1 && !aborted; d1++) {
    search1(twist, flip, slice, d1, 0, -1, toOriginal);
  }
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---- views: rotations (a different axis becomes U/D) and the inverse ----
// Facelet geometry: position and outward normal of each of the 54 facelets.
const POS = [], NORM = [];
for (let face = 0; face < 6; face++) {
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    let p, n;
    if (face === 0) { p = [c - 1, 1, r - 1]; n = [0, 1, 0]; }        // U
    else if (face === 1) { p = [1, 1 - r, 1 - c]; n = [1, 0, 0]; }   // R
    else if (face === 2) { p = [c - 1, 1 - r, 1]; n = [0, 0, 1]; }   // F
    else if (face === 3) { p = [c - 1, -1, 1 - r]; n = [0, -1, 0]; } // D
    else if (face === 4) { p = [-1, 1 - r, c - 1]; n = [-1, 0, 0]; } // L
    else { p = [1 - c, 1 - r, -1]; n = [0, 0, -1]; }                 // B
    POS.push(p); NORM.push(n);
  }
}
const FACE_NORMAL = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const faceOfNormal = (v) => FACE_NORMAL.findIndex((n) => n[0] === v[0] && n[1] === v[1] && n[2] === v[2]);

// A rotation view: M maps old vectors to new. Returns the rotated
// facelet string and a transform taking a solution of the rotated cube
// back to moves of the original.
function rotationView(facelets, M) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) {
    const p = M(POS[i]), n = M(NORM[i]);
    let j = 0;
    while (!(POS[j][0] === p[0] && POS[j][1] === p[1] && POS[j][2] === p[2] &&
             NORM[j][0] === n[0] && NORM[j][1] === n[1] && NORM[j][2] === n[2])) j++;
    out[j] = FACES[faceOfNormal(M(FACE_NORMAL[FACES.indexOf(facelets[i])]))];
  }
  // Solution face f' (normal v) is the original face with normal M^-1 v;
  // find it by testing which original face M sends to f'.
  const back = [];
  for (let f = 0; f < 6; f++) back[faceOfNormal(M(FACE_NORMAL[f]))] = f;
  return {
    cubie: parseFacelets(out.join('')),
    transform: (moves) => moves.map((m) => back[(m / 3) | 0] * 3 + (m % 3)),
  };
}
function inverseCubie(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}
const invertMoves = (moves) => moves.slice().reverse().map((m) => ((m / 3) | 0) * 3 + [2, 1, 0][m % 3]);

function solveCube(facelets, budgetPerCube) {
  best = 24; bestSol = null; nodes = 0;
  const views = [];
  const plain = parseFacelets(facelets);
  views.push({ cubie: plain, transform: (m) => m });
  views.push({ cubie: inverseCubie(plain), transform: invertMoves });
  // Rotate so the R/L axis, then the F/B axis, becomes the U/D axis;
  // the last two keep the U/D axis but relabel the search (flip U/D,
  // rotate about U/D), which diversifies endpoints under a budget cut.
  for (const M of [(v) => [-v[1], v[0], v[2]], (v) => [v[0], v[2], -v[1]], (v) => [-v[0], -v[1], v[2]], (v) => [v[2], v[1], -v[0]]]) {
    const view = rotationView(facelets, M);
    views.push(view);
    views.push({
      cubie: inverseCubie(view.cubie),
      transform: (moves) => view.transform(invertMoves(moves)),
    });
  }
  // Each view enumerates phase-1 depths upward under its own node
  // budget (deterministic: nodes, never the clock).
  const perView = Math.floor(budgetPerCube / views.length);
  for (const view of views) {
    if (best <= 14) break;
    solveView(view.cubie, view.transform, perView, 13);
  }
  if (bestSol === null) {
    // No solution under the initial cap within budget (should not
    // happen for a legal cube): retry the plain view uncapped.
    best = 99;
    solveView(plain, (m) => m, budgetPerCube, 14);
  }
  return bestSol;
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const ids = readdirSync(I).sort();
const BUDGET = 15000000;
for (const id of ids) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const sol = solveCube(facelets, BUDGET) ?? [];
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), sol.map(moveName).join(' ') + '\n');
}
