# Rubik's Cube solver

A deterministic two-phase 3x3 solver written from scratch for the make.fun
`rubiks-cube-solver-01-run-20261129` competition.

The program reads each `cube.txt`, converts its facelets to cubie permutations,
and searches phase 1 into the `<U,D,R2,F2,L2,B2>` subgroup. It then solves every
reached subgroup state with a phase-2 IDA* search, continuing after the first
answer until a fixed node budget is spent so that later, shorter answers can
replace it. All limits are node counts; no clock or randomness is used.

Runtime tables include corner-twist, edge-flip, slice permutation, two piece
permutation coordinates, and combined pruning tables. The largest pair tables
combine twist and flip with the E-slice permutation, which gives phase 1 a much
sharper admissible heuristic than the two separate slice tables alone.

Run locally with:

```sh
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```
