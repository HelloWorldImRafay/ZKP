
import assert from "node:assert/strict";
import { buildMerkleTree, getMerkleProof } from "./lib/merkle.js";

// Create a board with exactly 5 ship cells
const ships = Array.from(
  { length: 16 },
  (_, i) => i < 5 ? 1 : 0
);

const salts = Array.from(
  { length: 16 },
  (_, i) => 100 + i
);

// Build the Merkle tree
const tree = await buildMerkleTree(ships, salts);

console.log("Merkle root:", tree.root);
console.log("Tree levels:", tree.levels.map(level => level.length));

// Get proof for cell 5
const siblings = await getMerkleProof(tree.levels, 5);

console.log("Cell 5 siblings:", siblings);

assert.equal(tree.levels.length, 5);
assert.deepEqual(
  tree.levels.map(level => level.length),
  [16, 8, 4, 2, 1]
);
assert.equal(siblings.length, 4);
assert.equal(tree.leaves.length, 16);
assert.match(tree.root, /^\d+$/);

console.log("MERKLE TREE TEST PASSED");
