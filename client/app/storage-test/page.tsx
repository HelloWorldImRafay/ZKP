
"use client";

import { useState } from "react";
import {
  savePrivateBoard,
  loadPrivateBoard,
  deletePrivateBoard
} from "../../lib/boardStorage.js";
import { buildMerkleTree } from "../../lib/merkle.js";

export default function StorageTest() {
  const [password, setPassword] = useState("BoardPassword123!");
  const [results, setResults] = useState<string[]>([]);
  const [running, setRunning] = useState(false);

  function log(message: string) {
    setResults(previous => [...previous, message]);
  }

  async function runTests() {
    setResults([]);
    setRunning(true);

    try {
      log("Starting board storage tests...");

      const ships = [
        1, 1, 1, 0,
        0, 0, 0, 0,
        1, 1, 0, 0,
        0, 0, 0, 0
      ];

      const salts = Array.from(
        { length: 16 },
        (_, i) => String(100 + i)
      );

      const tree = await buildMerkleTree(ships, salts);

      const board = {
        ships,
        salts,
        root: tree.root,
        proof: { testProof: "example" },
        publicSignals: [tree.root]
      };

      // Test 1: Save.
      await savePrivateBoard(board, password);
      log("PASS: Board encrypted and saved");

      // Test 2: Restore.
      const restored = await loadPrivateBoard(password);

      if (
        JSON.stringify(restored.ships) !== JSON.stringify(ships) ||
        JSON.stringify(restored.salts) !== JSON.stringify(salts) ||
        restored.root !== tree.root
      ) {
        throw new Error("Restored board does not match");
      }

      log("PASS: Board restored correctly");

      // Test 3: Reconstruct Merkle tree.
      if (
        restored.tree.levels.length !== 5 ||
        restored.tree.root !== tree.root
      ) {
        throw new Error("Merkle tree reconstruction failed");
      }

      log("PASS: Merkle tree reconstructed");

      // Test 4: Reject incorrect password.
      let rejected = false;

      try {
        await loadPrivateBoard("WrongPassword123!");
      } catch {
        rejected = true;
      }

      if (!rejected) {
        throw new Error("Incorrect password was accepted");
      }

      log("PASS: Incorrect password rejected");

      // Test 5: Delete.
      await deletePrivateBoard();

      try {
        await loadPrivateBoard(password);
        throw new Error("Deleted board was still accessible");
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "Deleted board was still accessible"
        ) {
          throw error;
        }
      }

      log("PASS: Board deletion");

      log("ALL BOARD STORAGE TESTS PASSED!");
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
          Private Board Storage Test
        </p>

        <label className="block text-sm mb-2">
          Encryption password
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
          {running ? "Running tests..." : "Run Storage Tests"}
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
