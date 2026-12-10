import { Router, Request, Response } from 'express';
import multer from 'multer';
import { requireAuth, AuthRequest } from '../middleware/auth';
import { pool } from '../db/pool';
import { ingestDocument } from '../services/ingest';

const router = Router();

// Store files in memory (max 20 MB)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['application/pdf', 'text/plain', 'text/markdown'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only PDF, plain text, and markdown files are supported'));
    }
  },
});

// POST /api/documents — upload a document
router.post('/', requireAuth, upload.single('file'), async (req: Request, res: Response) => {
  const userId = (req as AuthRequest).userId;

  if (!req.file) {
    res.status(400).json({ error: 'No file uploaded' });
    return;
  }

  const { originalname, buffer, mimetype, size } = req.file;

  // Create document record immediately so the user sees it in the list
  const { rows } = await pool.query(
    `INSERT INTO documents (user_id, name, size_bytes, status)
     VALUES ($1, $2, $3, 'processing')
     RETURNING id, name, size_bytes, status, created_at`,
    [userId, originalname, size]
  );

  const doc = rows[0];

  // Ingest asynchronously — don't block the HTTP response
  setImmediate(async () => {
    try {
      await ingestDocument(doc.id, userId, buffer, mimetype);
    } catch (err) {
      console.error(`Ingestion failed for document ${doc.id}:`, err);
    }
  });

  res.status(201).json({
    id: doc.id,
    name: doc.name,
    sizeBytes: doc.size_bytes,
    status: doc.status,
    createdAt: doc.created_at,
  });
});

// GET /api/documents — list user's documents
router.get('/', requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthRequest).userId;

  const { rows } = await pool.query(
    `SELECT id, name, size_bytes, status, created_at, updated_at
     FROM documents
     WHERE user_id = $1
     ORDER BY created_at DESC`,
    [userId]
  );

  res.json(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      sizeBytes: r.size_bytes,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }))
  );
});

// GET /api/documents/:id — get a single document's status
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthRequest).userId;
  const { id } = req.params;

  const { rows } = await pool.query(
    `SELECT id, name, size_bytes, status, created_at, updated_at
     FROM documents
     WHERE id = $1 AND user_id = $2`,
    [id, userId]
  );

  if (rows.length === 0) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }

  const r = rows[0];
  res.json({
    id: r.id,
    name: r.name,
    sizeBytes: r.size_bytes,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });
});

// DELETE /api/documents/:id — delete a document and all its chunks/messages
router.delete('/:id', requireAuth, async (req: Request, res: Response) => {
  const userId = (req as AuthRequest).userId;
  const { id } = req.params;

  const { rowCount } = await pool.query(
    `DELETE FROM documents WHERE id = $1 AND user_id = $2`,
    [id, userId]
  );

  if (rowCount === 0) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }

  // Chunks and messages are cascade-deleted by FK constraints
  res.status(204).send();
});

export default router;
