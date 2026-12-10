import pdfParse from 'pdf-parse';
import { pool } from '../db/pool';
import { chunkText } from './chunker';
import { embedBatch } from './embeddings';

const EMBED_BATCH_SIZE = 100; // OpenAI allows up to 2048, but keep batches small

export async function ingestDocument(
  documentId: string,
  userId: string,
  fileBuffer: Buffer,
  mimeType: string
): Promise<void> {
  let text: string;

  try {
    if (mimeType === 'application/pdf') {
      const parsed = await pdfParse(fileBuffer);
      text = parsed.text;
    } else {
      // Plain text / markdown
      text = fileBuffer.toString('utf-8');
    }
  } catch (err) {
    await pool.query(
      `UPDATE documents SET status = 'failed', updated_at = NOW() WHERE id = $1`,
      [documentId]
    );
    throw err;
  }

  if (!text.trim()) {
    await pool.query(
      `UPDATE documents SET status = 'failed', updated_at = NOW() WHERE id = $1`,
      [documentId]
    );
    throw new Error('Could not extract text from document');
  }

  const chunks = chunkText(text);

  if (chunks.length === 0) {
    await pool.query(
      `UPDATE documents SET status = 'failed', updated_at = NOW() WHERE id = $1`,
      [documentId]
    );
    throw new Error('Document produced no usable text chunks');
  }

  // Embed in batches
  for (let i = 0; i < chunks.length; i += EMBED_BATCH_SIZE) {
    const batch = chunks.slice(i, i + EMBED_BATCH_SIZE);
    const embeddings = await embedBatch(batch.map((c) => c.content));

    // Insert all chunks in this batch
    for (let j = 0; j < batch.length; j++) {
      const chunk = batch[j];
      const embedding = embeddings[j];
      const pgVector = `[${embedding.join(',')}]`;

      await pool.query(
        `INSERT INTO chunks (document_id, user_id, content, chunk_index, page_number, embedding)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [documentId, userId, chunk.content, chunk.chunkIndex, chunk.pageNumber ?? null, pgVector]
      );
    }
  }

  await pool.query(
    `UPDATE documents SET status = 'ready', updated_at = NOW() WHERE id = $1`,
    [documentId]
  );
}
