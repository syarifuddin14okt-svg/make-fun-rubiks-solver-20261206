# Rubik's Cube solver (make.fun)

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/syarifuddin14okt-svg/make-fun-rubiks-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/syarifuddin14okt-svg/make-fun-rubiks-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A Kociemba two-phase solver written from scratch in a single `main.ts`
(Node 22, no dependencies, no network). It reads each instance's
`cube.txt` facelet string and writes a half-turn-metric move string to
`solution.txt`.

## Algorithm

- Cubie model (corner/edge permutation + orientation) parsed from the
  54-letter facelet string.
- Coordinates: twist (3^7), flip (2^11) and slice (C(12,4)) for phase 1;
  corner permutation, UD-edge permutation and slice-edge permutation for
  phase 2. All move tables are generated at startup from representative
  cubies; nothing is shipped as a lookup file.
- Pruning tables are BFS distances over coordinate pairs:
  twist×flip, twist×slice, flip×slice (phase 1) and
  corner×slice-perm, UD-edge×slice-perm (phase 2).
- Instead of stopping at the first solution, the search enumerates
  phase-1 endpoints at increasing depth and solves phase 2 by
  iterative deepening under a bound that must beat the incumbent,
  keeping the shortest solution found. Work spent proving a single
  endpoint is capped so hard endpoints cannot eat the whole budget.
- The cube is searched from ten views: the plain cube, its inverse, and
  rotations that put the R/L or F/B axis (or a relabelled U/D axis) in
  the U/D role, each with its inverse; solutions are mapped back to the
  original orientation and simplified (same-face merges, including
  across a commuting opposite face).
- Work is budgeted by node count (15M nodes per cube), never by the
  clock, so two executions write byte-identical output.

## Local test results

Verified by replaying the output moves with the kit's checker cube:

- Practice set (10 cubes, scramble length 16–18, par 14–16):
  10/10 solved, mean solution length 19.1 moves
  (house two-phase baseline on the same set: mean 21.7), about 30 s
  total runtime locally including table generation.
- Self-generated random scrambles (10 cubes, 16–18 moves, mean 17.0):
  10/10 solved, mean solution length 16.9 moves; a repeat run produced
  byte-identical output.
- Already-solved cube: empty solution.
