// TwistForge — driver: reads /input/<id>/cube.txt, writes
// /output/<id>/solution.txt for every instance of the set. The solver lives
// in solver.mjs; this file only wires the competition's directories to it.
// Run as: node /bot/main.ts (Node 22, standard library only, no network,
// no clock, no environment value influences the answers).
import { solveSet } from './solver.mjs';

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
solveSet(inputDir, outputDir);
