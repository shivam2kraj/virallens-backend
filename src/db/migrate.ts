import { pool } from './pool';

async function migrate() {
  const client = await pool.connect();
  try {
    console.log('Running migrations...');

    await client.query(`CREATE EXTENSION IF NOT EXISTS vector;`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        email       TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS documents (
        id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name        TEXT NOT NULL,
        size_bytes  BIGINT NOT NULL DEFAULT 0,
        status      TEXT NOT NULL DEFAULT 'processing',
        created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS chunks (
        id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        document_id  UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content      TEXT NOT NULL,
        chunk_index  INTEGER NOT NULL,
        page_number  INTEGER,
        embedding    vector(1536),
        created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // IVFFlat index for fast approximate nearest-neighbor search
    await client.query(`
      CREATE INDEX IF NOT EXISTS chunks_embedding_idx
        ON chunks
        USING ivfflat (embedding vector_cosine_ops)
        WITH (lists = 100);
    `);

    // Index for fast per-user chunk lookup
    await client.query(`
      CREATE INDEX IF NOT EXISTS chunks_user_id_idx ON chunks(user_id);
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS messages (
        id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        document_id  UUID REFERENCES documents(id) ON DELETE CASCADE,
        role         TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
        content      TEXT NOT NULL,
        sources      JSONB,
        created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    console.log('Migrations complete.');
  } finally {
    client.release();
    await pool.end();
  }
}

// Only run when invoked directly (not when imported)
if (require.main === module) {
  migrate().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}

export { migrate };
