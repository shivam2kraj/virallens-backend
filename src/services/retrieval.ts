import { pool } from '../db/pool';
import { embedText } from './embeddings';

export interface RetrievedChunk {
  id: string;
  content: string;
  chunkIndex: number;
  pageNumber: number | null;
  documentId: string;
  documentName: string;
  similarity: number;
}

/**
 * Find the top-k most similar chunks to a query,
 * scoped to a specific user (and optionally a specific document).
 */
export async function retrieveChunks(
  query: string,
  userId: string,
  documentId: string | null,
  topK = 6
): Promise<RetrievedChunk[]> {
  const embedding = await embedText(query);
  const pgVector = `[${embedding.join(',')}]`;

  let queryText: string;
  let params: unknown[];

  if (documentId) {
    queryText = `
      SELECT
        c.id,
        c.content,
        c.chunk_index,
        c.page_number,
        c.document_id,
        d.name AS document_name,
        1 - (c.embedding <=> $1::vector) AS similarity
      FROM chunks c
      JOIN documents d ON d.id = c.document_id
      WHERE c.user_id = $2
        AND c.document_id = $3
        AND d.status = 'ready'
      ORDER BY c.embedding <=> $1::vector
      LIMIT $4
    `;
    params = [pgVector, userId, documentId, topK];
  } else {
    queryText = `
      SELECT
        c.id,
        c.content,
        c.chunk_index,
        c.page_number,
        c.document_id,
        d.name AS document_name,
        1 - (c.embedding <=> $1::vector) AS similarity
      FROM chunks c
      JOIN documents d ON d.id = c.document_id
      WHERE c.user_id = $2
        AND d.status = 'ready'
      ORDER BY c.embedding <=> $1::vector
      LIMIT $3
    `;
    params = [pgVector, userId, topK];
  }

  const { rows } = await pool.query(queryText, params);

  return rows.map((row) => ({
    id: row.id,
    content: row.content,
    chunkIndex: row.chunk_index,
    pageNumber: row.page_number,
    documentId: row.document_id,
    documentName: row.document_name,
    similarity: parseFloat(row.similarity),
  }));
}
