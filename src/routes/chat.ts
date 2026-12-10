import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth, AuthRequest } from '../middleware/auth';
import { pool } from '../db/pool';
import { retrieveChunks } from '../services/retrieval';
import { generateAnswer, ChatMessage } from '../services/chat';

const router = Router();

const chatSchema = z.object({
  question: z.string().min(1).max(2000),
  documentId: z.string().uuid().optional(),
});

// POST /api/chat — ask a question
router.post('/', requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthRequest).userId;

  const result = chatSchema.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ error: result.error.errors[0].message });
    return;
  }

  const { question, documentId } = result.data;

  // If a documentId is provided, verify the user owns it and it's ready
  if (documentId) {
    const { rows } = await pool.query(
      `SELECT id, status FROM documents WHERE id = $1 AND user_id = $2`,
      [documentId, userId]
    );

    if (rows.length === 0) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }

    if (rows[0].status !== 'ready') {
      res.status(422).json({ error: 'Document is still being processed. Please try again shortly.' });
      return;
    }
  }

  // Load recent conversation history for this user+document scope
  const historyRows = await pool.query(
    `SELECT role, content FROM messages
     WHERE user_id = $1
       AND (document_id = $2 OR ($2::uuid IS NULL AND document_id IS NULL))
     ORDER BY created_at DESC
     LIMIT 10`,
    [userId, documentId ?? null]
  );

  const history: ChatMessage[] = historyRows.rows.reverse().map((r) => ({
    role: r.role as 'user' | 'assistant',
    content: r.content,
  }));

  // Retrieve relevant chunks
  const chunks = await retrieveChunks(question, userId, documentId ?? null);

  // Generate answer
  const { answer, sources } = await generateAnswer(question, chunks, history);

  // Persist both the user message and the assistant response
  await pool.query(
    `INSERT INTO messages (user_id, document_id, role, content) VALUES ($1, $2, 'user', $3)`,
    [userId, documentId ?? null, question]
  );

  const { rows: msgRows } = await pool.query(
    `INSERT INTO messages (user_id, document_id, role, content, sources)
     VALUES ($1, $2, 'assistant', $3, $4)
     RETURNING id, created_at`,
    [userId, documentId ?? null, answer, JSON.stringify(sources)]
  );

  res.json({
    id: msgRows[0].id,
    answer,
    sources,
    createdAt: msgRows[0].created_at,
  });
});

// GET /api/chat/history — get chat history
router.get('/history', requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthRequest).userId;
  const documentId = req.query.documentId as string | undefined;

  const { rows } = await pool.query(
    `SELECT id, role, content, sources, created_at, document_id
     FROM messages
     WHERE user_id = $1
       AND (document_id = $2 OR ($2::uuid IS NULL AND document_id IS NULL))
     ORDER BY created_at ASC
     LIMIT 100`,
    [userId, documentId ?? null]
  );

  res.json(
    rows.map((r) => ({
      id: r.id,
      role: r.role,
      content: r.content,
      sources: r.sources,
      createdAt: r.created_at,
      documentId: r.document_id,
    }))
  );
});

// DELETE /api/chat/history — clear chat history
router.delete('/history', requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthRequest).userId;
  const documentId = req.query.documentId as string | undefined;

  await pool.query(
    `DELETE FROM messages
     WHERE user_id = $1
       AND (document_id = $2 OR ($2::uuid IS NULL AND document_id IS NULL))`,
    [userId, documentId ?? null]
  );

  res.status(204).send();
});

export default router;
