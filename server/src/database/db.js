
import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolve the database location relative to this file
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.resolve(__dirname, '../../database.sqlite');

// Create or open the SQLite database
const db = new Database(dbPath);

// Enable foreign key enforcement
db.pragma('foreign_keys = ON');

// Create database tables
db.exec(`
  CREATE TABLE IF NOT EXISTS rooms (
    roomId TEXT PRIMARY KEY,
    gameId TEXT UNIQUE NOT NULL,
    status TEXT NOT NULL DEFAULT 'waiting',
    winner INTEGER,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
    endedAt DATETIME
  );

  CREATE TABLE IF NOT EXISTS player_roots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    roomId TEXT NOT NULL,
    playerIndex INTEGER NOT NULL,
    merkleRoot TEXT NOT NULL,
    verified INTEGER NOT NULL DEFAULT 0,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (roomId) REFERENCES rooms(roomId),
    UNIQUE (roomId, playerIndex)
  );

  CREATE TABLE IF NOT EXISTS turns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    roomId TEXT NOT NULL,
    turnNumber INTEGER NOT NULL,
    attackerIndex INTEGER NOT NULL,
    defenderIndex INTEGER NOT NULL,
    cell INTEGER NOT NULL,
    answer INTEGER,
    verified INTEGER NOT NULL DEFAULT 0,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (roomId) REFERENCES rooms(roomId),
    UNIQUE (roomId, turnNumber)
  );

  CREATE TABLE IF NOT EXISTS game_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    roomId TEXT NOT NULL,
    eventType TEXT NOT NULL,
    playerIndex INTEGER,
    details TEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (roomId) REFERENCES rooms(roomId)
  );

  CREATE TABLE IF NOT EXISTS banlist (
    publicKey TEXT PRIMARY KEY,
    reason TEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

export default db;
