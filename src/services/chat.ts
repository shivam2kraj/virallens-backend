import OpenAI from 'openai';
import { RetrievedChunk } from './retrieval';

let _client: OpenAI | null = null;

function getClient(): OpenAI {
  if (!_client) {
    if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY not configured');
    _client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return _client;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  answer: string;
  sources: Array<{
    documentId: string;
    documentName: string;
    pageNumber: number | null;
    excerpt: string;
  }>;
}

const SYSTEM_PROMPT = `You are a helpful assistant that answers questions based strictly on the provided document excerpts.

Rules:
1. Only use information from the provided excerpts to answer. Do not use outside knowledge.
2. If the excerpts do not contain enough information to answer, say so clearly — do not guess.
3. When you use information from an excerpt, cite it using the format [Source N].
4. Be concise and direct. Answer the question asked, nothing more.
5. If the question is ambiguous, answer the most likely interpretation and note it.`;

export async function generateAnswer(
  question: string,
  chunks: RetrievedChunk[],
  history: ChatMessage[]
): Promise<ChatResult> {
  const client = getClient();

  if (chunks.length === 0) {
    return {
      answer:
        "I couldn't find any relevant content in your documents to answer this question. Try rephrasing or uploading a document that covers this topic.",
      sources: [],
    };
  }

  // Build context block from retrieved chunks
  const contextBlock = chunks
    .map(
      (c, i) =>
        `[Source ${i + 1}] From "${c.documentName}"${c.pageNumber ? ` (page ${c.pageNumber})` : ''}:\n${c.content}`
    )
    .join('\n\n---\n\n');

  const userMessageWithContext = `Document excerpts:\n\n${contextBlock}\n\n---\n\nQuestion: ${question}`;

  // Build messages array: system + recent history + current question with context
  const recentHistory = history.slice(-6); // keep last 3 turns for context
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...recentHistory.map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: userMessageWithContext },
  ];

  const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    messages,
    temperature: 0.1, // low temperature for factual retrieval
    max_tokens: 1000,
  });

  const answer = response.choices[0]?.message?.content ?? 'No response generated.';

  // Deduplicate sources by document+page, keeping the highest-similarity chunk
  const seen = new Set<string>();
  const sources: ChatResult['sources'] = [];

  for (const chunk of chunks) {
    const key = `${chunk.documentId}:${chunk.pageNumber ?? 'null'}`;
    if (!seen.has(key)) {
      seen.add(key);
      sources.push({
        documentId: chunk.documentId,
        documentName: chunk.documentName,
        pageNumber: chunk.pageNumber,
        excerpt: chunk.content.slice(0, 200) + (chunk.content.length > 200 ? '…' : ''),
      });
    }
  }

  return { answer, sources };
}
