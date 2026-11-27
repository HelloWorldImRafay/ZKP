
import { keygen, publicKeyFromPrivateKey } from "./schnorr.js";

const DB_NAME = "zkBattleshipWallet";
const STORE_NAME = "wallets";
const WALLET_ID = "primary";
const ITERATIONS = 310000;

// Convert the private key bytes into a hexadecimal string.
function bytesToHex(bytes) {
  return Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

// Convert a hexadecimal string back into bytes.
function hexToBytes(hex) {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) {
    throw new Error("Invalid private key format");
  }

  return new Uint8Array(
    hex.match(/.{2}/g).map(byte => parseInt(byte, 16))
  );
}

// Open the IndexedDB database.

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


// Save an encrypted wallet record.
async function saveWallet(record) {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");

    transaction.objectStore(STORE_NAME).put(record);

    transaction.oncomplete = () => {
      db.close();
      resolve();
    };

    transaction.onerror = () => {
      db.close();
      reject(transaction.error);
    };

    transaction.onabort = () => {
      db.close();
      reject(transaction.error);
    };
  });
}

// Retrieve the wallet record.
async function readWallet() {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).get(WALLET_ID);

    request.onsuccess = () => {
      db.close();
      resolve(request.result ?? null);
    };

    request.onerror = () => {
      db.close();
      reject(request.error);
    };
  });
}

// Derive an AES encryption key from the user's password.
async function deriveEncryptionKey(password, salt) {
  const passwordBytes = new TextEncoder().encode(password);

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    passwordBytes,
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
    keyMaterial,
    {
      name: "AES-GCM",
      length: 256
    },
    false,
    ["encrypt", "decrypt"]
  );
}

// Generate a wallet and encrypt its private key.
export async function createWallet(password) {
  if (typeof window === "undefined" || !window.crypto?.subtle) {
    throw new Error("Secure browser cryptography is unavailable");
  }

  if (typeof password !== "string" || password.length < 8) {
    throw new Error("Password must contain at least 8 characters");
  }

  if (await readWallet()) {
    throw new Error("A wallet already exists in this browser");
  }

  const { sk, pk } = keygen();

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const encryptionKey = await deriveEncryptionKey(password, salt);

  const privateKeyHex = bytesToHex(sk);
  const privateKeyBytes = new TextEncoder().encode(privateKeyHex);

  const encryptedPrivateKey = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    encryptionKey,
    privateKeyBytes
  );

  await saveWallet({
    id: WALLET_ID,
    publicKey: pk,
    salt: Array.from(salt),
    iv: Array.from(iv),
    ciphertext: Array.from(new Uint8Array(encryptedPrivateKey)),
    iterations: ITERATIONS,
    version: 1
  });

  return { pk };
}

// Unlock the wallet and decrypt its private key.
export async function unlockWallet(password) {
  if (typeof window === "undefined" || !window.crypto?.subtle) {
    throw new Error("Secure browser cryptography is unavailable");
  }

  const record = await readWallet();

  if (!record) {
    throw new Error("No wallet exists in this browser");
  }

  try {
    const salt = new Uint8Array(record.salt);
    const iv = new Uint8Array(record.iv);
    const ciphertext = new Uint8Array(record.ciphertext);

    const encryptionKey = await deriveEncryptionKey(password, salt);

    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      encryptionKey,
      ciphertext
    );

    const privateKeyHex = new TextDecoder().decode(decrypted);
const sk = hexToBytes(privateKeyHex);

// Verify that the decrypted private key matches the stored public key.
const derivedPublicKey = publicKeyFromPrivateKey(sk);

if (
  typeof record.publicKey !== "string" ||
  derivedPublicKey !== record.publicKey.toLowerCase()
) {
  throw new Error("Wallet public/private key mismatch");
}

return {
  sk,
  pk: record.publicKey
};
  } catch {
    throw new Error("Incorrect password or corrupted wallet");
  }
}

// Check whether a wallet exists without unlocking it.
export async function walletExists() {
  return Boolean(await readWallet());
}

// Retrieve the public key without decrypting the private key.
export async function getWalletPublicKey() {
  const record = await readWallet();
  return record?.publicKey ?? null;
}

// Delete the wallet stored in this browser.
export async function deleteWallet() {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");

    transaction.objectStore(STORE_NAME).delete(WALLET_ID);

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
