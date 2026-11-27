
import pg from 'pg';

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL
    ? { rejectUnauthorized: false }
    : false
});

export async function initializePostgres() {
  try {
    await pool.query('SELECT 1');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS rooms (
        "roomId" TEXT PRIMARY KEY,
        "gameId" TEXT UNIQUE NOT NULL,
        status TEXT NOT NULL DEFAULT 'waiting',
        winner INTEGER,
        "createdAt" TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        "endedAt" TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS player_roots (
        id SERIAL PRIMARY KEY,
        "roomId" TEXT NOT NULL REFERENCES rooms("roomId"),
        "playerIndex" INTEGER NOT NULL,
        "merkleRoot" TEXT NOT NULL,
        verified INTEGER NOT NULL DEFAULT 0,
        "createdAt" TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE ("roomId", "playerIndex")
      );

      CREATE TABLE IF NOT EXISTS turns (
        id SERIAL PRIMARY KEY,
        "roomId" TEXT NOT NULL REFERENCES rooms("roomId"),
        "turnNumber" INTEGER NOT NULL,
        "attackerIndex" INTEGER NOT NULL,
        "defenderIndex" INTEGER NOT NULL,
        cell INTEGER NOT NULL,
        answer INTEGER,
        verified INTEGER NOT NULL DEFAULT 0,
        "createdAt" TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE ("roomId", "turnNumber")
      );

      CREATE TABLE IF NOT EXISTS game_logs (
        id SERIAL PRIMARY KEY,
        "roomId" TEXT NOT NULL REFERENCES rooms("roomId"),
        "eventType" TEXT NOT NULL,
        "playerIndex" INTEGER,
        details TEXT,
        "createdAt" TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS banlist (
        "publicKey" TEXT PRIMARY KEY,
        reason TEXT,
        "createdAt" TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    console.log('PostgreSQL connected and tables initialized.');
  } catch (error) {
    console.error('PostgreSQL initialization failed:', error);
    throw error;
  }
}

export default pool;
