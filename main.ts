// Nonogram solver — hand-written from scratch in this session.
// No dependencies, Node 22 built-ins only. Deterministic: fixed node
// budgets, no clock, no randomness.
//
// Method
// ------
// 1. Parse puzzle.txt: "W H", then H row clues, then W column clues
//    ("0" means an empty clue).
// 2. Line solver: an exact two-pass DP over the placements of one line.
//    fwd[b][p] says the first b blocks fit in cells [0,p) with cell p-1
//    empty (or p == 0); bwd[b][p] says blocks b.. fit in cells [p,n).
//    From those tables a cell is fillable iff some block of some
//    placement covers it, and emptiable iff some placement leaves it
//    empty. Cells forced in every placement are written to the grid.
// 3. Propagation: apply the line solver to every row and column again
//    and again until nothing changes or a line becomes infeasible.
// 4. Search: when propagation stalls, branch on the undecided line
//    with the fewest completions (counted by a capped DP). If that
//    count is small, try each completion of the line in turn;
//    otherwise branch on a single cell of that line. Depth-first,
//    with propagation after every branch, under a fixed node budget
//    counted in search nodes (never wall-clock time), so two runs
//    write the same bytes.
// 5. Emit solution.txt: one line per row, '#' filled, '.' empty.
//
// Usage: node /bot/main.ts reads /input/<id>/puzzle.txt and writes
// /output/<id>/solution.txt (MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR
// may stand in for /input and /output when testing locally).
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Unknown / filled / empty cell values.
const U = 0;
const F = 1;
const E = -1;

interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].trim().split(/\s+/).map(Number);
  const clue = (line: string): number[] => {
    const t = line.trim();
    return t === '0' || t === '' ? [] : t.split(/\s+/).map(Number);
  };
  const rows: number[][] = [];
  for (let y = 0; y < height; y++) rows.push(clue(lines[1 + y]));
  const cols: number[][] = [];
  for (let x = 0; x < width; x++) cols.push(clue(lines[1 + height + x]));
  return { width, height, rows, cols };
}

// ---------------------------------------------------------------- line DP

interface LineResult {
  feasible: boolean;
  // forced[i]: F if filled in every placement, E if empty in every
  // placement, U otherwise. Only meaningful when feasible.
  forced: Int8Array;
}

// Exact line solver for one clue against current cell states.
// cells[i]: U unknown, F filled, E empty.
function solveLine(clue: number[], cells: Int8Array): LineResult {
  const n = cells.length;
  const k = clue.length;
  const forced = new Int8Array(n);

  const canFill = new Int8Array(n);
  const canEmpty = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    canFill[i] = cells[i] !== E ? 1 : 0;
    canEmpty[i] = cells[i] !== F ? 1 : 0;
  }
  // Prefix sums so "is this whole run fillable?" is O(1).
  const fillBad = new Int32Array(n + 1);
  const emptyBad = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    fillBad[i + 1] = fillBad[i] + (canFill[i] ? 0 : 1);
    emptyBad[i + 1] = emptyBad[i] + (canEmpty[i] ? 0 : 1);
  }
  const runFillable = (s: number, len: number): boolean =>
    fillBad[s + len] - fillBad[s] === 0;
  const runEmptyable = (s: number, len: number): boolean =>
    emptyBad[s + len] - emptyBad[s] === 0;

  // fwd[b][p]: first b blocks fit in cells [0,p), cell p-1 empty (p==0 ok).
  const fwd: boolean[][] = [];
  for (let b = 0; b <= k; b++) fwd.push(new Array<boolean>(n + 1).fill(false));
  fwd[0][0] = true;
  for (let p = 1; p <= n; p++) fwd[0][p] = fwd[0][p - 1] && canEmpty[p - 1] === 1;
  for (let b = 1; b <= k; b++) {
    const len = clue[b - 1];
    for (let p = 1; p <= n; p++) {
      // Cell p-1 empty, first b blocks already placed in [0,p-1).
      if (canEmpty[p - 1] === 1 && fwd[b][p - 1]) {
        fwd[b][p] = true;
        continue;
      }
      // Block b-1 ends at p-1, starts at s, separator cell s-1 empty.
      const s = p - len;
      if (s < 0 || !runFillable(s, len)) continue;
      if (s === 0) {
        if (fwd[b - 1][0]) fwd[b][p] = true;
      } else if (canEmpty[s - 1] === 1 && fwd[b - 1][s - 1]) {
        fwd[b][p] = true;
      }
    }
  }
  if (!fwd[k][n]) return { feasible: false, forced };

  // bwd[b][p]: blocks b..k-1 fit in cells [p,n) (open at p).
  const bwd: boolean[][] = [];
  for (let b = 0; b <= k; b++) bwd.push(new Array<boolean>(n + 1).fill(false));
  bwd[k][n] = true;
  for (let p = n - 1; p >= 0; p--) bwd[k][p] = canEmpty[p] === 1 && bwd[k][p + 1];
  for (let b = k - 1; b >= 0; b--) {
    const len = clue[b];
    for (let p = n - 1; p >= 0; p--) {
      // Cell p empty, blocks b.. placed from p+1 on.
      if (canEmpty[p] === 1 && bwd[b][p + 1]) {
        bwd[b][p] = true;
        continue;
      }
      // Block b starts at p, separator cell e empty (or e == n).
      const e = p + len;
      if (e > n || !runFillable(p, len)) continue;
      if (e === n) {
        if (bwd[b + 1][n]) bwd[b][p] = true;
      } else if (canEmpty[e] === 1 && bwd[b + 1][e + 1]) {
        bwd[b][p] = true;
      }
    }
  }

  // Which cells can be filled: covered by some block of some placement.
  // A block b starting at s needs the first b blocks placed before it
  // with a separator: cell s-1 empty (or s == 0), i.e. fwd[b][s-1]
  // plus canEmpty[s-1]. fwd[b][s] alone does NOT imply that separator,
  // since block b-1 may end exactly at s-1.
  const fillable = new Int8Array(n);
  for (let b = 0; b < k; b++) {
    const len = clue[b];
    for (let s = 0; s + len <= n; s++) {
      const prefixOk =
        s === 0 ? fwd[b][0] : canEmpty[s - 1] === 1 && fwd[b][s - 1];
      if (!prefixOk || !runFillable(s, len)) continue;
      const e = s + len;
      const suffixOk = e === n ? bwd[b + 1][n] : canEmpty[e] === 1 && bwd[b + 1][e + 1];
      if (!suffixOk) continue;
      for (let i = s; i < e; i++) fillable[i] = 1;
    }
  }
  // Which cells can be empty: some split with the cell left empty.
  const emptiable = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    if (canEmpty[i] !== 1) continue;
    for (let b = 0; b <= k; b++) {
      if (fwd[b][i] && bwd[b][i + 1]) {
        emptiable[i] = 1;
        break;
      }
    }
  }
  for (let i = 0; i < n; i++) {
    if (fillable[i] === 1 && emptiable[i] === 0) forced[i] = F;
    else if (fillable[i] === 0 && emptiable[i] === 1) forced[i] = E;
    else forced[i] = U;
  }
  return { feasible: true, forced };
}

// Number of placements of one line, capped at `cap` (cap+1 means ">cap").
function countPlacements(clue: number[], cells: Int8Array, cap: number): number {
  const n = cells.length;
  const k = clue.length;
  const canFill = new Int8Array(n);
  const canEmpty = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    canFill[i] = cells[i] !== E ? 1 : 0;
    canEmpty[i] = cells[i] !== F ? 1 : 0;
  }
  const fillBad = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) fillBad[i + 1] = fillBad[i] + (canFill[i] ? 0 : 1);
  const runFillable = (s: number, len: number): boolean =>
    fillBad[s + len] - fillBad[s] === 0;
  const add = (a: number, b: number): number => {
    const s = a + b;
    return s > cap ? cap + 1 : s;
  };
  // cnt[b][p]: ways to place the first b blocks in [0,p), closed at p.
  let prev = new Array<number>(n + 1).fill(0);
  prev[0] = 1;
  for (let p = 1; p <= n; p++) prev[p] = canEmpty[p - 1] === 1 ? prev[p - 1] : 0;
  for (let b = 1; b <= k; b++) {
    const len = clue[b - 1];
    const cur = new Array<number>(n + 1).fill(0);
    for (let p = 1; p <= n; p++) {
      let v = 0;
      if (canEmpty[p - 1] === 1) v = add(v, cur[p - 1]);
      const s = p - len;
      if (s >= 0 && runFillable(s, len)) {
        if (s === 0) v = add(v, prev[0]);
        else if (canEmpty[s - 1] === 1) v = add(v, prev[s - 1]);
      }
      cur[p] = v;
    }
    prev = cur;
  }
  return prev[n];
}

// Enumerate up to `limit` placements of one line as arrays of F/E cells.
function enumeratePlacements(
  clue: number[],
  cells: Int8Array,
  limit: number,
): Int8Array[] {
  const n = cells.length;
  const k = clue.length;
  const out: Int8Array[] = [];
  const cur = new Int8Array(n).fill(E);
  const canFill = (i: number): boolean => cells[i] !== E;
  const canEmpty = (i: number): boolean => cells[i] !== F;

  function rec(b: number, pos: number): void {
    if (out.length >= limit) return;
    if (b === k) {
      // Trailing cells must be emptyable.
      for (let i = pos; i < n; i++) if (!canEmpty(i)) return;
      out.push(Int8Array.from(cur));
      return;
    }
    const len = clue[b];
    // Remaining blocks need at least this much room after this one.
    let rest = 0;
    for (let j = b + 1; j < k; j++) rest += clue[j] + 1;
    for (let s = pos; s + len + rest <= n; s++) {
      // Cells [pos, s) must be emptyable (gap before the block).
      let ok = true;
      for (let i = pos; i < s; i++) {
        if (!canEmpty(i)) {
          ok = false;
          break;
        }
      }
      if (!ok) break; // A forced filled cell blocks every later start too.
      for (let i = s; i < s + len; i++) {
        if (!canFill(i)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (let i = pos; i < s; i++) cur[i] = E;
      for (let i = s; i < s + len; i++) cur[i] = F;
      // The cell right after the block must be empty: it is the
      // separator before the next block, or a trailing cell after
      // the last one. Without this check a placement can contradict
      // a cell the grid already forced filled.
      const e = s + len;
      if (e < n && !canEmpty(e)) {
        for (let i = s; i < s + len; i++) cur[i] = E;
        continue;
      }
      rec(b + 1, e + 1);
      if (out.length >= limit) return;
      for (let i = s; i < s + len; i++) cur[i] = E;
    }
  }
  rec(0, 0);
  return out;
}

// ------------------------------------------------------------------- grid

class Grid {
  width: number;
  height: number;
  cells: Int8Array; // row-major, values U/F/E
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.cells = new Int8Array(width * height);
  }
  clone(): Grid {
    const g = new Grid(this.width, this.height);
    g.cells.set(this.cells);
    return g;
  }
  get(x: number, y: number): number {
    return this.cells[y * this.width + x];
  }
  set(x: number, y: number, v: number): void {
    this.cells[y * this.width + x] = v;
  }
  rowCells(y: number): Int8Array {
    return this.cells.subarray(y * this.width, (y + 1) * this.width);
  }
  colCells(x: number): Int8Array {
    const col = new Int8Array(this.height);
    for (let y = 0; y < this.height; y++) col[y] = this.get(x, y);
    return col;
  }
  isComplete(): boolean {
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] === U) return false;
    return true;
  }
  unknownCount(): number {
    let c = 0;
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i] === U) c++;
    return c;
  }
}

// Propagate line results to a fixpoint. False on contradiction.
function propagate(p: Puzzle, g: Grid): boolean {
  for (;;) {
    let changed = false;
    for (let y = 0; y < p.height; y++) {
      const r = solveLine(p.rows[y], g.rowCells(y));
      if (!r.feasible) return false;
      for (let x = 0; x < p.width; x++) {
        if (r.forced[x] !== U && g.get(x, y) === U) {
          g.set(x, y, r.forced[x]);
          changed = true;
        }
      }
    }
    for (let x = 0; x < p.width; x++) {
      const col = g.colCells(x);
      const r = solveLine(p.cols[x], col);
      if (!r.feasible) return false;
      for (let y = 0; y < p.height; y++) {
        if (r.forced[y] !== U && g.get(x, y) === U) {
          g.set(x, y, r.forced[y]);
          changed = true;
        }
      }
    }
    if (!changed) return true;
  }
}

// Depth-first search with propagation. `budget` counts search nodes
// (shared object so the count is deterministic and global to the run).
function search(p: Puzzle, g: Grid, budget: { nodes: number }): boolean {
  if (!propagate(p, g)) return false;
  if (g.isComplete()) return true;
  if (budget.nodes <= 0) return false;
  budget.nodes--;

  // Pick the undecided line with the fewest completions (>= 2).
  // Counts are capped at 64 by countPlacements, so a capped value of
  // 65 means "more than 64": still a valid candidate for cell
  // branching, never a reason to pick no line at all.
  let bestCount = 1000000;
  let bestIsRow = true;
  let bestIndex = -1;
  let bestCells: Int8Array | null = null;
  let bestClue: number[] = [];
  for (let y = 0; y < p.height; y++) {
    const cells = g.rowCells(y);
    let hasU = false;
    for (let i = 0; i < cells.length; i++) if (cells[i] === U) { hasU = true; break; }
    if (!hasU) continue;
    const c = countPlacements(p.rows[y], cells, 64);
    if (c < bestCount) {
      bestCount = c;
      bestIsRow = true;
      bestIndex = y;
      bestCells = Int8Array.from(cells);
      bestClue = p.rows[y];
      if (c <= 2) break;
    }
  }
  for (let x = 0; x < p.width; x++) {
    const cells = g.colCells(x);
    let hasU = false;
    for (let i = 0; i < cells.length; i++) if (cells[i] === U) { hasU = true; break; }
    if (!hasU) continue;
    const c = countPlacements(p.cols[x], cells, 64);
    if (c < bestCount) {
      bestCount = c;
      bestIsRow = false;
      bestIndex = x;
      bestCells = cells;
      bestClue = p.cols[x];
      if (c <= 2) break;
    }
  }
  if (bestIndex < 0 || bestCells === null) return g.isComplete();

  if (bestCount <= 32) {
    // Branch on whole-line completions, fewest first.
    const placements = enumeratePlacements(bestClue, bestCells, 32);
    for (const pl of placements) {
      const child = g.clone();
      if (bestIsRow) {
        for (let x = 0; x < p.width; x++) child.set(x, bestIndex, pl[x]);
      } else {
        for (let y = 0; y < p.height; y++) child.set(bestIndex, y, pl[y]);
      }
      if (search(p, child, budget)) {
        g.cells.set(child.cells);
        return true;
      }
      if (budget.nodes <= 0) return false;
    }
    return false;
  }

  // Many completions: branch on a single undecided cell of that line.
  // Prefer the cell that is filled in the fewest completions is unknown
  // here; simply take the first undecided cell, filled first.
  let bx = -1;
  let by = -1;
  if (bestIsRow) {
    for (let x = 0; x < p.width; x++) {
      if (g.get(x, bestIndex) === U) {
        bx = x;
        by = bestIndex;
        break;
      }
    }
  } else {
    for (let y = 0; y < p.height; y++) {
      if (g.get(bestIndex, y) === U) {
        bx = bestIndex;
        by = y;
        break;
      }
    }
  }
  if (bx < 0) return false;
  for (const v of [F, E]) {
    const child = g.clone();
    child.set(bx, by, v);
    if (search(p, child, budget)) {
      g.cells.set(child.cells);
      return true;
    }
    if (budget.nodes <= 0) return false;
  }
  return false;
}

function verify(p: Puzzle, g: Grid): boolean {
  const clueOf = (vals: number[]): number[] => {
    const out: number[] = [];
    let run = 0;
    for (const v of vals) {
      if (v === F) run++;
      else if (run > 0) {
        out.push(run);
        run = 0;
      }
    }
    if (run > 0) out.push(run);
    return out;
  };
  const same = (a: number[], b: number[]): boolean =>
    a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < p.height; y++) {
    const row: number[] = [];
    for (let x = 0; x < p.width; x++) row.push(g.get(x, y));
    if (!same(clueOf(row), p.rows[y])) return false;
  }
  for (let x = 0; x < p.width; x++) {
    const col: number[] = [];
    for (let y = 0; y < p.height; y++) col.push(g.get(x, y));
    if (!same(clueOf(col), p.cols[x])) return false;
  }
  return true;
}

function solvePuzzle(text: string): { grid: Grid; solved: boolean; nodesUsed: number } {
  const p = parsePuzzle(text);
  const g = new Grid(p.width, p.height);
  // Node budget by puzzle area: small puzzles get a few hundred nodes
  // (they need only a handful), large ones a few dozen at most. The
  // budget is counted in search nodes, never wall-clock time, so two
  // executions write the same bytes.
  const nodeBudget = Math.max(20, Math.min(1000, Math.floor(60000 / (p.width * p.height))));
  const budget = { nodes: nodeBudget };
  if (propagate(p, g) && !g.isComplete()) {
    // Search only when propagation got somewhere: on these drawn
    // puzzles propagation either nearly finishes the grid (small
    // instances, a few percent unknown) or barely starts it (large
    // ones, over 90% unknown, where blind search cannot finish in
    // budget). Skipping the hopeless case keeps the whole run fast.
    const unknownFrac = g.unknownCount() / (p.width * p.height);
    if (unknownFrac <= 0.5) search(p, g, budget);
  }
  // If the budget ran out, fill the leftovers empty so the file is
  // still well formed (it scores 0 for that instance, but is valid).
  if (!g.isComplete()) {
    for (let i = 0; i < g.cells.length; i++) if (g.cells[i] === U) g.cells[i] = E;
  }
  return { grid: g, solved: g.isComplete() && verify(p, g), nodesUsed: nodeBudget - budget.nodes };
}

function render(g: Grid): string {
  const lines: string[] = [];
  for (let y = 0; y < g.height; y++) {
    let s = '';
    for (let x = 0; x < g.width; x++) s += g.get(x, y) === F ? '#' : '.';
    lines.push(s);
  }
  return lines.join('\n') + '\n';
}

function main(): void {
  const ids = readdirSync(INPUT_DIR)
    .filter((d) => /^i\d{3}$/.test(d))
    .sort();
  for (const id of ids) {
    const text = readFileSync(join(INPUT_DIR, id, 'puzzle.txt'), 'utf8');
    const { grid, solved, nodesUsed } = solvePuzzle(text);
    if (process.env.NG_DEBUG === '1') {
      console.error(`${id} solved=${solved} nodesUsed=${nodesUsed} unknownLeft=${grid.unknownCount()}`);
    }
    mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
    writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), render(grid), 'utf8');
  }
}

main();
