
import { buildMerkleTree } from "./merkle.js";

const DB_NAME = "zkBattleshipWallet";
const STORE_NAME = "boards";
const BOARD_ID = "primary";
const ITERATIONS = 310000;

// Open the existing wallet database and create a separate boards store.
function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 3);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains("wallets")) {
        db.createObjectStore("wallets", { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains("boards")) {
        db.createObjectStore("boards", { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Derive an AES-256 encryption key from the password.
async function deriveKey(password, salt) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: ITERATIONS,
      hash: "SHA-256"
    },
    material,
    {
      name: "AES-GCM",
      length: 256
    },
    false,
    ["encrypt", "decrypt"]
  );
}

// Save the encrypted board.
export async function savePrivateBoard(board, password) {
  if (!board || !Array.isArray(board.ships) ||
      !Array.isArray(board.salts) ||
      typeof board.root !== "string" ||
      !board.proof) {
    throw new Error("Invalid private board package");
  }

  if (typeof password !== "string" || password.length < 8) {
    throw new Error("Password must contain at least 8 characters");
  }

  if (!window.crypto?.subtle) {
    throw new Error("Secure browser cryptography is unavailable");
  }

  // Reconstruct the Merkle root before saving.
  const tree = await buildMerkleTree(board.ships, board.salts);

  if (tree.root !== board.root) {
    throw new Error("Board does not match its Merkle commitment");
  }

  const privateData = {
    ships: board.ships,
    salts: board.salts,
    root: board.root,
    proof: board.proof,
    publicSignals: board.publicSignals
  };

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const key = await deriveKey(password, salt);

  const plaintext = new TextEncoder().encode(
    JSON.stringify(privateData)
  );

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plaintext
  );

  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");

    transaction.objectStore(STORE_NAME).put({
      id: BOARD_ID,
      salt: Array.from(salt),
      iv: Array.from(iv),
      ciphertext: Array.from(new Uint8Array(encrypted)),
      iterations: ITERATIONS,
      version: 1
    });

    transaction.oncomplete = () => {
      db.close();
      resolve();
    };

    transaction.onerror = () => {
      db.close();
      reject(transaction.error);
    };
  });
}

// Restore and decrypt the private board.
export async function loadPrivateBoard(password) {
  if (!window.crypto?.subtle) {
    throw new Error("Secure browser cryptography is unavailable");
  }

  const db = await openDatabase();

  const record = await new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(BOARD_ID);

    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);

    transaction.oncomplete = () => db.close();
    transaction.onabort = () => db.close();
  });

  if (!record) {
    throw new Error("No saved board exists");
  }

  try {
    const key = await deriveKey(
      password,
      new Uint8Array(record.salt)
    );

    const decrypted = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: new Uint8Array(record.iv)
      },
      key,
      new Uint8Array(record.ciphertext)
    );

    const board = JSON.parse(
      new TextDecoder().decode(decrypted)
    );

    // Reconstruct the Merkle tree from private data.
    const tree = await buildMerkleTree(board.ships, board.salts);

    if (tree.root !== board.root) {
      throw new Error("Saved board commitment does not match");
    }

    return {
      ...board,
      tree
    };
  } catch {
    throw new Error("Incorrect password or corrupted board");
  }
}

// Delete the saved board.
export async function deletePrivateBoard() {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");

    transaction.objectStore(STORE_NAME).delete(BOARD_ID);

    transaction.oncomplete = () => {
      db.close();
      resolve();
    };

    transaction.onerror = () => {
      db.close();
      reject(transaction.error);
    };
  });
}
