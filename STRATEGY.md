# Strategy note

## Problem shape

Each cube is a 16–18 move scramble scored against par = scramble length
minus two (14–16), with points falling off quadratically above par.
The house baseline is a first-solution two-phase solver capped at 22
moves (mean 21.7 on the practice set), so the qualifying bar is simply
"shorter than a first solution"; ranking then rewards every move saved
across the ten cubes. Optimal solving is out of reach in 60 s of
JavaScript, so the strategy is to spend the whole wall budget making a
two-phase search find shorter-than-first solutions, deterministically.

## Approach

1. **Two-phase core from scratch.** Coordinates twist/flip/slice for
   phase 1, corner/UD-edge/slice-edge permutation for phase 2. Move
   tables are generated at startup from representative cubies, so the
   repository ships no lookup files.
2. **Stronger pruning than the textbook pair.** BFS pruning tables over
   twist×flip, twist×slice and flip×slice (phase 1) and
   corner×slice-perm, UD-edge×slice-perm (phase 2). The twist×flip
   table (4.48M entries, generated in ~2 s) measurably cuts phase-1
   enumeration at depth 11–12, which profiling showed is the bottleneck.
3. **Enumerate endpoints, don't stop at the first.** Phase-1 endpoints
   are enumerated at increasing depth; each is phase-2-solved by
   iterative deepening under a bound that must beat the incumbent.
   A per-endpoint node cap (30k) stops one hard phase-2 proof from
   eating the budget — early profiling showed a single endpoint burning
   1.3M nodes.
4. **Ten views of the cube.** Plain, inverse, rotations putting the R/L
   or F/B axis (or a relabelled U/D axis) in the U/D role, each with
   its inverse. Different views reach different phase-1 endpoints, so
   under a node budget they diversify the search far more cheaply than
   enumerating one view deeper. Solutions are mapped back through the
   rotation/inverse and simplified (same-face merges, including across
   a commuting opposite face).
5. **Deterministic node budget.** 15M search nodes per cube, split
   evenly across views; the clock is never read, so the two graded
   executions write byte-identical output. Locally the full set runs
   in ~27 s including table generation, leaving roughly 2× headroom
   against the 60 s wall on a slower grader CPU.

## What was tried and dropped

- Move ordering by child heuristic in phase 1: ~5× slower per node,
  not worth it.
- Rounds of increasing phase-1 depth across views: slightly worse
  (19.2 vs 19.1 mean) due to repeated shallow enumeration.
- Larger budgets (20M nodes/cube): mean improved only 19.1 → 19.0 on
  practice while pushing runtime toward the wall; 15M keeps the safety
  margin.

## Local results

- Practice set: 10/10 solved, mean 19.1 moves (baseline 21.7).
- Self-generated 16–18 move scrambles (mean 17.0): 10/10 solved,
  mean solution 16.9 moves, repeat run byte-identical.
