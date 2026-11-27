
import assert from "node:assert/strict";
import {
  createWallet,
  unlockWallet,
  walletExists,
  getWalletPublicKey,
  deleteWallet
} from "./lib/wallet.js";

const password = "TestPassword123!";

console.log("Starting wallet tests...");

// Clean up any previous test wallet.
if (await walletExists()) {
  await deleteWallet();
}

// 1. Create wallet.
console.log("Creating wallet...");

const created = await createWallet(password);

assert.ok(created.pk);
assert.equal(typeof created.pk, "string");
console.log("WALLET CREATION PASSED");

// 2. Check wallet exists.
assert.equal(await walletExists(), true);
console.log("WALLET EXISTENCE CHECK PASSED");

// 3. Check public key retrieval.
const publicKey = await getWalletPublicKey();

assert.equal(publicKey, created.pk);
console.log("PUBLIC KEY RETRIEVAL PASSED");

// 4. Unlock with correct password.
console.log("Unlocking wallet...");

const unlocked = await unlockWallet(password);

assert.equal(unlocked.pk, created.pk);
assert.equal(unlocked.sk.length, 32);
console.log("CORRECT PASSWORD UNLOCK PASSED");

// 5. Reject incorrect password.
console.log("Testing incorrect password...");

await assert.rejects(
  () => unlockWallet("WrongPassword123!"),
  /Incorrect password or corrupted wallet/
);

console.log("INCORRECT PASSWORD REJECTION PASSED");

// 6. Delete wallet.
await deleteWallet();

assert.equal(await walletExists(), false);
console.log("WALLET DELETION PASSED");

console.log("\nALL WALLET TESTS PASSED");
