
import assert from "node:assert/strict";
import { prepareBoard } from "./lib/boardSetup.js";

const ships = [
  1, 1, 1, 0,
  0, 0, 0, 0,
  1, 1, 0, 0,
  0, 0, 0, 0
];

console.log("Preparing complete player board...");

const result = await prepareBoard(ships, {
  wasmPath: "./public/zk/setup.wasm",
  zkeyPath: "./public/zk/setup_final.zkey"
});

// Check board.
assert.deepEqual(result.ships, ships);

// Check salts.
assert.equal(result.salts.length, 16);
assert.equal(new Set(result.salts).size, 16);

// Check Merkle tree.
assert.equal(result.tree.levels.length, 5);
assert.equal(result.tree.levels[0].length, 16);

// Check root and proof.
assert.ok(result.root);
assert.ok(result.proof);
assert.deepEqual(result.publicSignals, [result.root]);

console.log("PASS: Private board created");
console.log("PASS: Sixteen unique salts generated");
console.log("PASS: Merkle tree constructed");
console.log("PASS: Setup proof generated");
console.log("PASS: Public root verified");

console.log("\nBOARD SETUP PIPELINE PASSED");
