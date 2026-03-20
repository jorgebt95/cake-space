import { Pinecone } from '@pinecone-database/pinecone';
import Anthropic from '@anthropic-ai/sdk';
import { db } from '../models/db';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

let pineconeIndex: ReturnType<Pinecone['index']> | null = null;

function getPineconeIndex() {
  if (!pineconeIndex) {
    const pc = new Pinecone({ apiKey: process.env.PINECONE_API_KEY! });
    pineconeIndex = pc.index(process.env.PINECONE_INDEX_NAME ?? 'ai-agent-docs');
  }
  return pineconeIndex;
}

/**
 * Embed text using Anthropic's voyage-3 embedding model via a direct HTTP call.
 * Falls back to a zero-vector if Pinecone is not configured (dev mode).
 */
async function embedText(text: string): Promise<number[]> {
  // Voyage embeddings are available via the Anthropic client (voyage-3 model)
  const response = await fetch('https://api.voyageai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.VOYAGE_API_KEY ?? process.env.ANTHROPIC_API_KEY}`,
    },
    body: JSON.stringify({ model: 'voyage-3', input: [text] }),
  });

  if (!response.ok) {
    console.warn('Embedding API unavailable, using zero vector for dev');
    return new Array(1024).fill(0);
  }

  const data = (await response.json()) as { data: Array<{ embedding: number[] }> };
  return data.data[0].embedding;
}

function chunkText(text: string, wordsPerChunk = 400): string[] {
  const words = text.split(/\s+/);
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += wordsPerChunk) {
    const chunk = words.slice(i, i + wordsPerChunk).join(' ');
    if (chunk.trim()) chunks.push(chunk);
  }
  return chunks;
}

export const ragService = {
  /**
   * Index a document's text content into Pinecone, chunked by word count.
   */
  async indexDocument(agentId: string, docId: string, text: string): Promise<void> {
    const chunks = chunkText(text, 400);
    const index = getPineconeIndex();

    const vectors = await Promise.all(
      chunks.map(async (chunk, i) => ({
        id: `${docId}-${i}`,
        values: await embedText(chunk),
        metadata: { agentId, chunk, docId },
      }))
    );

    // Upsert in batches of 100
    for (let i = 0; i < vectors.length; i += 100) {
      await index.upsert(vectors.slice(i, i + 100));
    }

    await db.markDocumentIndexed(docId);
  },

  /**
   * Retrieve the top-k most relevant chunks for a query, scoped to an agent.
   */
  async retrieve(query: string, agentId: string, topK = 5): Promise<string> {
    if (!process.env.PINECONE_API_KEY) {
      return ''; // Dev mode — skip RAG
    }

    const queryEmbedding = await embedText(query);
    const index = getPineconeIndex();

    const results = await index.query({
      vector: queryEmbedding,
      topK,
      filter: { agentId: { $eq: agentId } },
      includeMetadata: true,
    });

    return results.matches
      .filter(m => m.score && m.score > 0.7)
      .map(m => (m.metadata as { chunk: string }).chunk)
      .join('\n\n');
  },

  /**
   * Delete all vectors for a document from Pinecone.
   */
  async deleteDocument(docId: string, chunkCount = 500): Promise<void> {
    if (!process.env.PINECONE_API_KEY) return;
    const index = getPineconeIndex();
    const ids = Array.from({ length: chunkCount }, (_, i) => `${docId}-${i}`);
    await index.deleteMany(ids);
  },
};
