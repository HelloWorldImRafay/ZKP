
import assert from "node:assert/strict";
import { keygen, prove, verify } from "../schnorr.js";

// Test 1: Generate keys
console.log("Test 1: Generating Schnorr keys...");
const { sk, pk } = keygen();

assert.ok(sk);
assert.ok(pk);
console.log("KEY GENERATION: PASSED");

// Test 2: Generate and verify a valid proof
console.log("\nTest 2: Generating valid proof...");
const nonce = "battleship-game-123";
const proof = prove(sk, nonce);

assert.ok(proof.R);
assert.ok(proof.s);

const valid = verify(pk, nonce, proof);
assert.equal(valid, true);
console.log("VALID PROOF: PASSED");

// Test 3: Verify with wrong nonce
console.log("\nTest 3: Testing wrong nonce...");
const wrongNonce = "different-game-456";
const wrongNonceResult = verify(pk, wrongNonce, proof);

assert.equal(wrongNonceResult, false);
console.log("WRONG NONCE: REJECTED");

// Test 4: Tamper with proof response
console.log("\nTest 4: Testing tampered proof...");
const tamperedProof = {
  ...proof,
  s: "1"
};

const tamperedResult = verify(pk, nonce, tamperedProof);
assert.equal(tamperedResult, false);
console.log("TAMPERED PROOF: REJECTED");

console.log("\nALL SCHNORR TESTS PASSED!");
