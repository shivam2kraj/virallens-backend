const EMBEDDING_MODEL =
  process.env.AI_EMBED_MODEL || 'gemini-embedding-001';

const EMBEDDING_DIMENSIONS = 1536;

const BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta';

const BATCH_SIZE = 32;

export { EMBEDDING_DIMENSIONS };

type TaskType =
  | 'RETRIEVAL_DOCUMENT'
  | 'RETRIEVAL_QUERY';

interface GeminiEmbedding {
  values: number[];
}

interface GeminiEmbeddingResponse {
  embedding: GeminiEmbedding;
}

interface GeminiBatchResponse {
  embeddings: GeminiEmbedding[];
}

function getApiKey(): string {
  const apiKey =
    process.env.GEMINI_API_KEY ||
    process.env.OPENAI_API_KEY;

  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY or OPENAI_API_KEY environment variable is required'
    );
  }

  return apiKey;
}

async function request<T>(
  endpoint: string,
  body: object
): Promise<T> {
  const response = await fetch(
    `${BASE_URL}/${endpoint}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': getApiKey(),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    }
  );

  if (!response.ok) {
    console.error('Gemini embedding error:', {
      status: response.status,
      statusText: response.statusText,
    });

    if (response.status === 429) {
      throw new Error(
        'Gemini API rate limit exceeded. Please try again later.'
      );
    }

    throw new Error(
      `Gemini embedding request failed: ${response.status}`
    );
  }

  return (await response.json()) as T;
}

function normalizeEmbedding(values: number[]): number[] {
  if (
    !Array.isArray(values) ||
    values.length !== EMBEDDING_DIMENSIONS ||
    !values.every(Number.isFinite)
  ) {
    throw new Error('Invalid embedding dimensions');
  }

  const norm = Math.hypot(...values);

  if (!norm || !Number.isFinite(norm)) {
    throw new Error('Invalid embedding norm');
  }

  return values.map((value) => value / norm);
}

/**
 * Embed a single text string.
 * Used primarily for user question retrieval.
 */
export async function embedText(
  text: string,
  taskType: TaskType = 'RETRIEVAL_QUERY'
): Promise<number[]> {
  const cleanText = text.replace(/\n+/g, ' ').trim();

  if (!cleanText) {
    throw new Error('Cannot embed empty text');
  }

  const response = await request<GeminiEmbeddingResponse>(
    `models/${EMBEDDING_MODEL}:embedContent`,
    {
      model: `models/${EMBEDDING_MODEL}`,
      content: {
        parts: [
          {
            text: cleanText,
          },
        ],
      },
      taskType,
      outputDimensionality: EMBEDDING_DIMENSIONS,
    }
  );

  return normalizeEmbedding(response.embedding?.values);
}

/**
 * Embed multiple document chunks.
 * Preserves the original order of the inputs.
 */
export async function embedBatch(
  texts: string[]
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const result: number[][] = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);

    const response = await request<GeminiBatchResponse>(
      `models/${EMBEDDING_MODEL}:batchEmbedContents`,
      {
        requests: batch.map((text) => {
          const cleanText = text.replace(/\n+/g, ' ').trim();

          if (!cleanText) {
            throw new Error('Cannot embed empty document chunk');
          }

          return {
            model: `models/${EMBEDDING_MODEL}`,
            content: {
              parts: [
                {
                  text: cleanText,
                },
              ],
            },
            taskType: 'RETRIEVAL_DOCUMENT',
            outputDimensionality: EMBEDDING_DIMENSIONS,
          };
        }),
      }
    );

    if (response.embeddings?.length !== batch.length) {
      throw new Error('Embedding response count mismatch');
    }

    for (const embedding of response.embeddings) {
      result.push(normalizeEmbedding(embedding.values));
    }
  }

  return result;
}