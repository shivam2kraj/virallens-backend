export interface Chunk {
  content: string;
  chunkIndex: number;
  pageNumber?: number;
}

const CHUNK_SIZE = 800;      // characters (~200 tokens)
const CHUNK_OVERLAP = 150;   // characters overlap between consecutive chunks

/**
 * Split text into overlapping chunks, preserving paragraph boundaries where possible.
 * Page numbers are tracked by counting form-feed characters (\f) which pdf-parse inserts.
 */
export function chunkText(text: string): Chunk[] {
  // Normalise line endings
  const normalised = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // Split into pages by form-feed
  const pages = normalised.split('\f');

  const chunks: Chunk[] = [];
  let globalIndex = 0;

  for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
    const pageText = pages[pageIdx].trim();
    if (!pageText) continue;

    const pageNumber = pageIdx + 1;
    const pageChunks = splitIntoChunks(pageText, CHUNK_SIZE, CHUNK_OVERLAP);

    for (const content of pageChunks) {
      if (content.trim().length < 20) continue; // skip tiny fragments
      chunks.push({ content: content.trim(), chunkIndex: globalIndex++, pageNumber });
    }
  }

  // If no form-feed characters, just chunk the whole thing
  if (chunks.length === 0) {
    const pageChunks = splitIntoChunks(normalised, CHUNK_SIZE, CHUNK_OVERLAP);
    for (const content of pageChunks) {
      if (content.trim().length < 20) continue;
      chunks.push({ content: content.trim(), chunkIndex: globalIndex++ });
    }
  }

  return chunks;
}

function splitIntoChunks(text: string, size: number, overlap: number): string[] {
  const chunks: string[] = [];

  // Try to split on paragraph breaks first
  const paragraphs = text.split(/\n\n+/);
  let buffer = '';

  for (const para of paragraphs) {
    if (buffer.length + para.length + 2 <= size) {
      buffer = buffer ? buffer + '\n\n' + para : para;
    } else {
      if (buffer.length >= 20) {
        chunks.push(buffer);
      }
      // If the paragraph itself is too long, hard-split it
      if (para.length > size) {
        const hardChunks = hardSplit(para, size, overlap);
        chunks.push(...hardChunks.slice(0, -1));
        buffer = hardChunks[hardChunks.length - 1] ?? '';
      } else {
        buffer = para;
      }
    }
  }

  if (buffer.trim().length >= 20) {
    chunks.push(buffer);
  }

  // Add overlapping context: prepend tail of previous chunk to current
  const overlapped: string[] = [];
  for (let i = 0; i < chunks.length; i++) {
    if (i === 0) {
      overlapped.push(chunks[i]);
    } else {
      const prev = chunks[i - 1];
      const tail = prev.slice(-overlap);
      overlapped.push(tail + '\n' + chunks[i]);
    }
  }

  return overlapped;
}

function hardSplit(text: string, size: number, overlap: number): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    chunks.push(text.slice(start, start + size));
    start += size - overlap;
  }
  return chunks;
}
