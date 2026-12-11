# DocChat Backend

Express and TypeScript API for the DocChat RAG application.

## Requirements

- Node.js 20+
- PostgreSQL 16 with the pgvector extension
- OpenAI API key

## Local setup

```bash
cp .env.example .env
npm install
npx ts-node src/db/migrate.ts
npm run dev
```

The API starts on `http://localhost:4000` by default.

## Environment variables

| Variable | Description |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Secret used to sign authentication tokens |
| `GEMINI_API_KEY` | Gemini API key |
| `OPENAI_API_KEY` | Legacy alias for the Gemini API key |
| `PORT` | API port; defaults to `4000` |
| `NODE_ENV` | Runtime environment |
| `FRONTEND_URL` | Allowed frontend origin |
| `AI_BASE_URL` | Optional OpenAI-compatible API base URL |
| `AI_CHAT_MODEL` | Optional chat model override; defaults to `gemini-3.5-flash-lite` |
| `AI_EMBED_MODEL` | Optional embedding model override |

## Commands

```bash
npm run dev        # Start with automatic reload
npm run build      # Compile TypeScript
npm start          # Run compiled output
npm run db:migrate # Run migrations from compiled output
```

## Docker

```bash
docker build -t virallens-backend .
docker run --env-file .env -p 4000:4000 virallens-backend
```

The image runs database migrations before starting the API.
