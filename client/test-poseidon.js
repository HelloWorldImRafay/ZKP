import assert from "node:assert/strict";
import { hashPoseidon } from "./lib/poseidon.js";

const hash = await hashPoseidon([1n, 100n]);

console.log("Poseidon hash:", hash);

assert.match(hash, /^\d+$/);

console.log("POSEIDON TEST PASSED");
