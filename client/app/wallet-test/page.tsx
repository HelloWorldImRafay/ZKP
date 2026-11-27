
"use client";

import { useState } from "react";
import {
  createWallet,
  unlockWallet,
  walletExists,
  getWalletPublicKey,
  deleteWallet
} from "../../lib/wallet.js";

export default function WalletTest() {
  const [password, setPassword] = useState("TestPassword123!");
  const [results, setResults] = useState<string[]>([]);
  const [running, setRunning] = useState(false);

  function log(message: string) {
    setResults(previous => [...previous, message]);
  }

  async function runTests() {
    setResults([]);
    setRunning(true);

    try {
      log("Starting wallet tests...");

      // Never overwrite an existing wallet.
      if (await walletExists()) {
        throw new Error(
          "A wallet already exists. Use a fresh Incognito browser window for testing."
        );
      }

      // Test 1: Create wallet.
      const created = await createWallet(password);

      if (!created.pk) {
        throw new Error("Wallet creation failed");
      }

      log("PASS: Wallet creation");

      // Test 2: Check wallet existence.
      if (!(await walletExists())) {
        throw new Error("Wallet was not saved");
      }

      log("PASS: Wallet existence");

      // Test 3: Retrieve public key.
      const publicKey = await getWalletPublicKey();

      if (publicKey !== created.pk) {
        throw new Error("Public key retrieval failed");
      }

      log("PASS: Public key retrieval");

      // Test 4: Unlock and verify key consistency.
      const unlocked = await unlockWallet(password);

      if (
        unlocked.pk !== created.pk ||
        unlocked.sk.length !== 32
      ) {
        throw new Error("Wallet unlock or key consistency failed");
      }

      log("PASS: Correct password and key consistency");

      // Test 5: Reject incorrect password.
      let rejected = false;

      try {
        await unlockWallet("WrongPassword123!");
      } catch {
        rejected = true;
      }

      if (!rejected) {
        throw new Error("Incorrect password was accepted");
      }

      log("PASS: Incorrect password rejected");

      // Test 6: Delete wallet.
      await deleteWallet();

      if (await walletExists()) {
        throw new Error("Wallet deletion failed");
      }

      log("PASS: Wallet deletion");

      log("ALL WALLET TESTS PASSED!");
    } catch (error) {
      log(
        `FAILED: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    } finally {
      setRunning(false);
    }
  }

  return (
    <main className="min-h-screen bg-zinc-950 text-white flex items-center justify-center p-6">
      <section className="w-full max-w-xl rounded-2xl border border-zinc-800 bg-zinc-900 p-8">
        <h1 className="text-2xl font-bold mb-2">
          ZK-Battleship
        </h1>

        <p className="text-zinc-400 mb-6">
          Wallet Security Tests
        </p>

        <label className="block text-sm mb-2">
          Test password
        </label>

        <input
          type="password"
          value={password}
          onChange={event => setPassword(event.target.value)}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-3 mb-4"
        />

        <button
          onClick={runTests}
          disabled={running || password.length < 8}
          className="w-full rounded-lg bg-blue-600 px-4 py-3 font-semibold disabled:opacity-40"
        >
          {running ? "Running tests..." : "Run Wallet Tests"}
        </button>

        <div className="mt-8">
          <h2 className="font-semibold mb-3">Test Results</h2>

          <div className="rounded-lg bg-black p-4 min-h-32 font-mono text-sm space-y-2">
            {results.length === 0 ? (
              <p className="text-zinc-500">
                Tests have not started yet.
              </p>
            ) : (
              results.map((result, index) => (
                <p
                  key={index}
                  className={
                    result.startsWith("PASS") ||
                    result.startsWith("ALL")
                      ? "text-green-400"
                      : result.startsWith("FAILED")
                        ? "text-red-400"
                        : "text-zinc-300"
                  }
                >
                  {result}
                </p>
              ))
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
