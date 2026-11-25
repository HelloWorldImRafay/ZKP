
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildPoseidon } from "circomlibjs";
import { groth16 } from "snarkjs";

// Initialize Poseidon
const poseidon = await buildPoseidon();
const F = poseidon.F;

// 1. Create 16 leaves
const leaves = [];

for (let i = 0; i < 16; i++) {
    const ship = i === 5 ? 1n : 0n;
    const salt = BigInt(100 + i);

    const hash = poseidon([ship, salt]);

    leaves.push({
        ship,
        salt,
        hash
    });
}

console.log("16 Merkle leaves created");

// 2. Build Merkle tree
const levels = [
    leaves.map(leaf => leaf.hash)
];

while (levels.at(-1).length > 1) {
    const current = levels.at(-1);
    const next = [];

    for (let i = 0; i < current.length; i += 2) {
        next.push(
            poseidon([current[i], current[i + 1]])
        );
    }

    levels.push(next);
}

const root = F.toString(levels[4][0]);

console.log("Merkle root:", root);

// 3. Select cell 5
const cell = 5;
const selected = leaves[cell];

// 4. Generate Merkle siblings
const siblings = [];
let index = cell;

for (let level = 0; level < 4; level++) {
    siblings.push(
        F.toString(levels[level][index ^ 1])
    );

    index = Math.floor(index / 2);
}

// 5. Prepare circuit inputs
const input = {
    root,
    cell: String(cell),
    turn: "1",
    gameId: "123",
    answer: String(selected.ship),

    // Private inputs
    ship: String(selected.ship),
    salt: String(selected.salt),
    siblings
};

// 6. Generate Groth16 proof
console.log("Generating Groth16 proof...");

const { proof, publicSignals } =
    await groth16.fullProve(
        input,
        "build/shot_js/shot.wasm",
        "build/shot_final.zkey"
    );

console.log("Proof generated successfully");

// 7. Load verification key
const vkey = JSON.parse(
    await readFile("build/shot_vkey.json", "utf8")
);

// 8. Verify valid proof
const valid = await groth16.verify(
    vkey,
    publicSignals,
    proof
);

assert.equal(valid, true);

console.log("VALID PROOF: PASSED");

// 9. Tamper with public answer
console.log("Testing tampered answer...");

const tamperedSignals = [...publicSignals];

// Public signal order:
// root, cell, turn, gameId, answer
tamperedSignals[4] =
    tamperedSignals[4] === "1" ? "0" : "1";

const tampered = await groth16.verify(
    vkey,
    tamperedSignals,
    proof
);

assert.equal(tampered, false);

console.log("TAMPERED ANSWER: REJECTED");

console.log("\nALL TASK 6 TESTS PASSED!");
