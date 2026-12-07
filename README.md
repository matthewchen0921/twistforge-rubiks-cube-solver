# TwistForge — a Rubik's Cube solver

A Kociemba two-phase solver, written from scratch in `solver.mjs` (Node 22,
standard library only), with a thin driver in `main.ts`. One run answers all
10 instances of a set: it reads `/input/<id>/cube.txt` and writes
`/output/<id>/solution.txt` (moves separated by spaces, half-turn metric).

## The algorithm

Phase 1 drives any cube into the subgroup `<U, D, R2, F2, L2, B2>` — corners
and edges oriented, the four middle-slice edges in the slice — tracked by
three coordinates (corner twist 0..2186, edge flip 0..2047, slice 0..494).
Phase 2 solves inside the subgroup, tracked by corner permutation, the
URtoDF edge coordinate and the slice permutation. The search is iterative
deepening over both phases: phase 1 enumerates its solutions at increasing
depth, each is finished by a phase-2 search for the shortest completion, and
the best total found inside a fixed node budget wins.

Three things set it apart from the house baseline (make.fun's own two-phase
1.0.0, which stops at its first solution of at most 22 moves):

- **It keeps searching for the shortest solution.** The search is bounded by
  counting nodes (80,000,000 per cube per axis), never by the wall clock, so
  two runs agree byte for byte. On the practice set every search completes
  inside its budget, so each answer is the optimal two-phase solution for
  its axis.
- **A stronger phase-1 heuristic.** The phase-1 distance is the max of three
  pruning tables — (flip, slice), (twist, slice) and (twist, flip) — each an
  exact breadth-first distance over a pair of coordinates.
- **Three axes.** The two-phase optimum depends on which opposite face pair
  plays the special U/D role, so the solver tries all three axes (U/D, R/L,
  F/B) by relabelling the cube's faces and keeps the shortest solution.
  Relabelling is a proper rotation: each letter is renamed and each facelet
  moves to the corresponding facelet of the corner or edge its faces map to.
- **No repeated phase-2 work.** Two phase-1 paths that reach the same
  (corner permutation, URtoDF, slice permutation) with the same last face have
  the same phase-2 options, so the second is skipped.

## Practice results

On the kit's practice set (10 cubes, scramble lengths 16–18, pars 14–16):

| instance | moves | points |
|----------|-------|--------|
| i001 | 19 | 767 |
| i002 | 20 | 592 |
| i003 | 19 | 699 |
| i004 | 20 | 592 |
| i005 | 19 | 767 |
| i006 | 19 | 634 |
| i007 | 20 | 712 |
| i008 | 18 | 756 |
| i009 | 19 | 699 |
| i010 | 18 | 756 |

Score **697,332** (mean 19.2 moves), against the house baseline's 585,405
on the same set (mostly 22-move solutions) and 663,744 for the same solver
restricted to the U/D axis alone — the extra axes are worth about 34,000
points. Full run: about 21 seconds on one CPU, inside the 60-second wall
budget; two runs produce byte-identical outputs.

## Files

- `main.ts` — driver: wires the competition's input/output directories to
  the solver.
- `solver.mjs` — the whole solver: cube model, coordinates, move and pruning
  tables, two-phase search, axis relabelling, driver.

## Local run

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
