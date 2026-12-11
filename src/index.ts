import 'express-async-errors';
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

import authRoutes from './routes/auth';
import documentRoutes from './routes/documents';
import chatRoutes from './routes/chat';

const app = express();

const configuredFrontendUrl = process.env.FRONTEND_URL?.trim();
const frontendOrigin = (
  configuredFrontendUrl ||
  'https://virallens-frontend-three.vercel.app'
).replace(/\/+$/, '');

// CORS — only allow the configured frontend origin
app.use(
  cors({
    origin: frontendOrigin,
    credentials: true,
  })
);

app.use(express.json());

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/chat', chatRoutes);

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Global error handler
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled error:', err);

  if (err.message?.includes('Only PDF')) {
    res.status(415).json({ error: err.message });
    return;
  }

  if (err.message?.includes('File too large')) {
    res.status(413).json({ error: 'File exceeds the 20 MB limit' });
    return;
  }

  res.status(500).json({ error: 'Internal server error' });
});

const PORT = parseInt(process.env.PORT ?? '4000', 10);

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
});

export default app;
