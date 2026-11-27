
const usePostgres = Boolean(process.env.DATABASE_URL);

let db;

if (usePostgres) {
  const { default: pool, initializePostgres } =
    await import('./postgres.js');

  await initializePostgres();

  function convertPlaceholders(sql) {
    let index = 0;
    return sql.replace(/\?/g, () => `$${++index}`);
  }

  db = {
    prepare(sql) {
      const query = convertPlaceholders(sql);

      return {
        async run(...params) {
          const result = await pool.query(query, params);
          return { changes: result.rowCount };
        },

        async get(...params) {
          const result = await pool.query(query, params);
          return result.rows[0];
        }
      };
    },

    async close() {
      await pool.end();
    }
  };

} else {
  const { default: sqlite } = await import('./db.js');

  db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);

      return {
        async run(...params) {
          const result = statement.run(...params);
          return { changes: result.changes };
        },

        async get(...params) {
          return statement.get(...params);
        }
      };
    },

    async close() {
      sqlite.close();
    }
  };
}

export default db;
