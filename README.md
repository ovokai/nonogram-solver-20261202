[![nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/ovokai/nonogram-solver-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/ovokai/nonogram-solver-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# Nonogram solver

A from-scratch nonogram solver in a single dependency-free `main.ts`
(Node 22, standard library only). It reads each instance's `puzzle.txt`
(width/height, then row clues, then column clues) from `/input/<id>/`
and writes the solved grid (`#` filled, `.` empty) to
`/output/<id>/solution.txt`.

## How it works

1. **Exact line solver.** For one row or column, a two-pass dynamic
   program over the clue's block placements (`fwd`/`bwd` tables) finds
   which cells are filled in every placement and which are empty in
   every placement. Cells forced in all placements are written to the
   grid.
2. **Propagation.** The line solver runs over every row and column
   again and again until nothing changes or a line becomes infeasible
   (contradiction).
3. **Search.** When propagation stalls, the solver branches on the
   undecided line with the fewest completions (counted by a capped DP):
   few completions → try each whole-line completion in turn; many
   completions → branch on a single cell of that line. Depth-first,
   with propagation after every branch.
4. **Deterministic budgets.** Search is bounded by a fixed node budget
   that depends only on puzzle size — never on wall-clock time — so two
   executions write the same bytes. Puzzles where propagation leaves
   over half the cells unknown are answered with the propagated grid
   instead of a hopeless search, keeping the whole 10-puzzle run well
   inside the 60-second wall.
5. **Verification.** Every finished grid is checked against all row and
   column clues before it is written out.

## Practice-set result

On the kit's practice set (10 instances), run twice locally:

- Solved: i001, i002, i003, i004 (4 × 1,000 points)
- Unsolved: i005–i010 (the 40–70-cell random instances; line solving
  leaves 94–100% of cells unknown there and the search budget is
  spent on the small instances instead)
- **Score: 400,000 / 1,000,000** (checker-verified with the kit's own
  `program/scorer/checker/check.mjs`)
- Runtime: ~0.4 s for the whole set; two runs byte-identical.
