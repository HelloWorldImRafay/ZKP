
import assert from "node:assert/strict";
import { generateSetupProof } from "./lib/setupProof.js";

const ships = Array.from(
  { length: 16 },
  (_, i) => i < 5 ? 1 : 0
);

const salts = Array.from(
  { length: 16 },
  (_, i) => 100 + i
);

console.log("Generating setup proof through utility...");

const result = await generateSetupProof(ships, salts, {
  wasmPath: "./public/zk/setup.wasm",
  zkeyPath: "./public/zk/setup_final.zkey"
});

console.log("Proof generated!");
console.log("Merkle root:", result.root);
console.log("Public signals:", result.publicSignals);

assert.equal(result.publicSignals.length, 1);
assert.equal(result.publicSignals[0], result.root);

assert.equal(result.tree.levels.length, 5);
assert.equal(result.tree.levels[0].length, 16);

console.log("SETUP PROOF PASSED");

// Test invalid board rejection.
const invalidShips = [...ships];
invalidShips[0] = 0;

await assert.rejects(
  () => generateSetupProof(invalidShips, salts, {
    wasmPath: "./public/zk/setup.wasm",
    zkeyPath: "./public/zk/setup_final.zkey"
  }),
  /exactly 5 ship cells/
);

console.log("INVALID BOARD REJECTION PASSED");

console.log("\nALL SETUP PROOF TESTS PASSED");
