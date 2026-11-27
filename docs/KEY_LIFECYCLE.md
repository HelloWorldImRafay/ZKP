# Key Lifecycle and Protection

## 1. Overview

ZK-Battleship uses Schnorr identification over the secp256k1 elliptic curve to authenticate players.

Each player has:
- A private key (secret key), which must remain confidential.
- A public key, which identifies the player to the server.

The private key is generated and stored on the client side. It is encrypted before being persisted in browser IndexedDB.

## 2. Key Generation

Wallet generation is implemented in `client/lib/schnorr.js`.

The application generates a cryptographically random private key using the Noble secp256k1 library.

The corresponding public key is derived from the private key using elliptic-curve multiplication.

The private key is never intentionally transmitted to the server.

## 3. Password-Based Encryption

Wallet encryption is implemented in `client/lib/wallet.js`.

The application uses:

| Parameter | Value |
|---|---|
| Key derivation | PBKDF2 |
| Hash function | SHA-256 |
| Iterations | 310,000 |
| Salt | 16 random bytes |
| Encryption | AES-256-GCM |
| Initialization vector | 12 random bytes |

The user's password is used to derive an AES-256 encryption key through PBKDF2.

The private key is converted into hexadecimal text and encrypted using AES-GCM.

The encrypted record, salt, IV, and public key are stored in IndexedDB.

The password and plaintext private key are not intentionally persisted.

## 4. Wallet Unlocking

When the player unlocks the wallet:

1. The encrypted wallet record is retrieved from IndexedDB.
2. The encryption key is derived again from the supplied password and stored salt.
3. AES-GCM decrypts the private-key ciphertext.
4. The private key is converted back into bytes.
5. The public key is independently derived from the decrypted private key.
6. The derived public key is compared with the stored public key.

If the keys do not match, wallet unlocking is rejected.

Incorrect passwords and corrupted ciphertext are also rejected.

## 5. Authentication

Authentication is implemented using Schnorr identification.

The client requests a fresh nonce from the server.

The client generates a Schnorr proof using its private key and the server-provided nonce.

The server receives:
- Public key
- Nonce
- Schnorr proof

The server verifies that the player knows the private key corresponding to the supplied public key.

The private key itself is not transmitted.

The challenge includes the domain separator `zk-battleship-schnorr-v1`, the public key, commitment point, and server nonce.

## 6. Wallet Locking

The application provides a wallet-locking operation.

When the player locks the wallet:
- Decrypted wallet credentials are cleared from React state.
- Password state is cleared.
- In-memory private board data is cleared.
- The encrypted wallet remains in IndexedDB.
- The encrypted private board remains in IndexedDB.

The player must enter the password again to unlock the wallet.

Clearing JavaScript references does not guarantee immediate physical erasure of sensitive data from memory.

## 7. Wallet Deletion

Wallet deletion removes the wallet record from the IndexedDB `wallets` object store.

This operation does not guarantee secure physical erasure from browser storage, backups, or storage snapshots.

## 8. Security Considerations and Limitations

- Password strength affects resistance to offline password guessing.
- PBKDF2 is not memory-hard.
- A compromised browser or malicious JavaScript could access decrypted key material while the wallet is unlocked.
- JavaScript does not guarantee immediate memory erasure.
- The public key is stored separately from the encrypted private key; consistency is checked during unlocking.
- Wallet and board data are protected by separate encrypted storage operations.
- Production deployment must use HTTPS and WSS rather than local development HTTP and WS endpoints.
- Production security also depends on secure dependency management, browser security, and server-side authentication controls.

## 9. Conclusion

The wallet lifecycle keeps the player's private key encrypted at rest, decrypts it only when needed, verifies public/private key consistency during unlocking, and uses Schnorr identification to authenticate without transmitting the private key.

These mechanisms reduce exposure of cryptographic credentials but do not eliminate risks from browser compromise, weak passwords, or insecure deployment.
