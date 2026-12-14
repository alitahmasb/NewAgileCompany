/**
 * Provider-agnostic AI Runtime Abstraction (ADR-012 / ARC-012-01).
 *
 * - Default local-first provider: Ollama (`qwen3.5:4b` generation, `qwen3-embedding:0.6b` 1024d)
 *   requiring ZERO cloud API keys.
 * - Optional hosted preview adapter: Gemini (`GEMINI_API_KEY` opt-in for AI Studio cloud preview).
 * - Strict dimension verification rejects incompatible embedding shapes before persistence.
 */

import {
  embedText as geminiEmbedText,
  generateGroundedAnswer as geminiGenerateGroundedAnswer,
  generateStructuredReport as geminiGenerateStructuredReport,
  type AuthorizedEvidenceChunk,
  type RagStructuredAnswer,
} from './gemini.ts';

export type { AuthorizedEvidenceChunk, RagStructuredAnswer };

export interface AiProviderProfile {
  provider: 'ollama' | 'gemini-preview';
  generationModel: string;
  embeddingModel: string;
  embeddingDimensions: number;
  offlineCapable: boolean;
}

export interface AiProvider {
  getProfile(): AiProviderProfile;
  embedText(text: string): Promise<number[]>;
  generateGroundedAnswer(params: {
    question: string;
    projectSummary: string;
    chunks: AuthorizedEvidenceChunk[];
  }): Promise<RagStructuredAnswer>;
  generateStructuredReport(params: {
    reportType: string;
    outputFormat: string;
    projectName: string;
    authorizedDataJson: string;
    asOfIso: string;
  }): Promise<{ title: string; contentMarkdown: string }>;
}

export function validateVectorDimensions(
  vector: number[],
  expectedDimensions: number,
  modelName: string
): number[] {
  if (!Array.isArray(vector) || vector.length !== expectedDimensions) {
    throw new Error(
      `Incompatible embedding dimensions for ${modelName}: expected ${expectedDimensions}, received ${Array.isArray(vector) ? vector.length : 'non-array'}.`
    );
  }
  return vector;
}

export class OllamaAiProvider implements AiProvider {
  private readonly baseUrl: string;
  private readonly genModel: string;
  private readonly embedModel: string;
  private readonly embedDims: number;

  constructor(opts?: {
    baseUrl?: string;
    genModel?: string;
    embedModel?: string;
    embedDims?: number;
  }) {
    this.baseUrl = (
      opts?.baseUrl ||
      process.env.OLLAMA_BASE_URL ||
      'http://127.0.0.1:11434'
    ).replace(/\/+$/, '');
    this.genModel = opts?.genModel || process.env.OLLAMA_GEN_MODEL || 'qwen3.5:4b';
    this.embedModel = opts?.embedModel || process.env.OLLAMA_EMBED_MODEL || 'qwen3-embedding:0.6b';
    const rawDims = opts?.embedDims ?? Number(process.env.OLLAMA_EMBED_DIMENSIONS || '1024');
    this.embedDims = Number.isInteger(rawDims) && rawDims > 0 ? rawDims : 1024;
  }

  getProfile(): AiProviderProfile {
    return {
      provider: 'ollama',
      generationModel: this.genModel,
      embeddingModel: this.embedModel,
      embeddingDimensions: this.embedDims,
      offlineCapable: true,
    };
  }

  async embedText(text: string): Promise<number[]> {
    const res = await fetch(`${this.baseUrl}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.embedModel, input: text }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) {
      throw new Error(`Ollama embed failed with status ${res.status}.`);
    }
    const data = (await res.json()) as { embeddings?: number[][]; embedding?: number[] };
    const vec = data.embeddings?.[0] ?? data.embedding ?? [];
    return validateVectorDimensions(vec, this.embedDims, this.embedModel);
  }

  async generateGroundedAnswer(params: {
    question: string;
    projectSummary: string;
    chunks: AuthorizedEvidenceChunk[];
  }): Promise<RagStructuredAnswer> {
    if (params.chunks.length === 0) {
      return {
        answer:
          'Insufficient authorized evidence in this project Digital Brain to answer the question reliably.',
        answerStatus: 'InsufficientEvidence',
        citedChunkIds: [],
      };
    }

    const evidenceBlock = params.chunks
      .map(
        (c) =>
          `[ChunkID: ${c.chunkId} | Document: "${c.documentTitle}" (Doc #${c.documentId}, v${c.versionId}) | Scope: ${c.accessScope}]\n${c.content}`
      )
      .join('\n\n---\n\n');

    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.genModel,
        stream: false,
        format: 'json',
        messages: [
          {
            role: 'system',
            content:
              'You are the Enterprise IT Project Intelligence Copilot. Answer in the SAME language as the question (Persian or English) using ONLY the authorized evidence chunks. Return JSON with keys: answer, answerStatus ("Grounded"|"InsufficientEvidence"), citedChunkIds (number[]).',
          },
          {
            role: 'user',
            content: `Project Snapshot:\n${params.projectSummary}\n\nAuthorized Evidence:\n${evidenceBlock}\n\nQuestion:\n${params.question}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) {
      throw new Error(`Ollama chat generation failed with status ${res.status}.`);
    }
    const data = (await res.json()) as { message?: { content?: string } };
    const parsed = JSON.parse(data.message?.content || '{}') as Partial<RagStructuredAnswer>;
    return {
      answer: parsed.answer || 'No grounded answer could be generated.',
      answerStatus:
        parsed.answerStatus === 'InsufficientEvidence' ? 'InsufficientEvidence' : 'Grounded',
      citedChunkIds: Array.isArray(parsed.citedChunkIds) ? parsed.citedChunkIds : [],
    };
  }

  async generateStructuredReport(params: {
    reportType: string;
    outputFormat: string;
    projectName: string;
    authorizedDataJson: string;
    asOfIso: string;
  }): Promise<{ title: string; contentMarkdown: string }> {
    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.genModel,
        stream: false,
        format: 'json',
        messages: [
          {
            role: 'system',
            content:
              'Generate an evidence-backed project report strictly from the provided JSON records. Return JSON with keys: title, contentMarkdown.',
          },
          {
            role: 'user',
            content: `ReportType: ${params.reportType}\nOutputFormat: ${params.outputFormat}\nProject: ${params.projectName}\nAsOf: ${params.asOfIso}\n\nData:\n${params.authorizedDataJson}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) {
      throw new Error(`Ollama report generation failed with status ${res.status}.`);
    }
    const data = (await res.json()) as { message?: { content?: string } };
    const parsed = JSON.parse(data.message?.content || '{}') as {
      title?: string;
      contentMarkdown?: string;
    };
    return {
      title: parsed.title || `${params.projectName} — ${params.reportType}`,
      contentMarkdown: parsed.contentMarkdown || 'No report content generated.',
    };
  }
}

export class GeminiPreviewProvider implements AiProvider {
  getProfile(): AiProviderProfile {
    return {
      provider: 'gemini-preview',
      generationModel: 'gemini-4-hydrogen',
      embeddingModel: 'gemini-embedding-2',
      embeddingDimensions: 768,
      offlineCapable: false,
    };
  }

  embedText(text: string): Promise<number[]> {
    return geminiEmbedText(text);
  }

  generateGroundedAnswer(params: {
    question: string;
    projectSummary: string;
    chunks: AuthorizedEvidenceChunk[];
  }): Promise<RagStructuredAnswer> {
    return geminiGenerateGroundedAnswer(params);
  }

  generateStructuredReport(params: {
    reportType: string;
    outputFormat: string;
    projectName: string;
    authorizedDataJson: string;
    asOfIso: string;
  }): Promise<{ title: string; contentMarkdown: string }> {
    return geminiGenerateStructuredReport(params);
  }
}

/**
 * Selects the active AI provider without making Gemini a hard dependency:
 * - Explicit AI_PROVIDER=ollama (or unset GEMINI_API_KEY) -> OllamaAiProvider (local-first default)
 * - Explicit AI_PROVIDER=gemini-preview (or GEMINI_API_KEY attached in preview when AI_PROVIDER != ollama) -> GeminiPreviewProvider
 */
export function resolveAiProvider(env: NodeJS.ProcessEnv = process.env): AiProvider {
  const mode = (env.AI_PROVIDER || '').trim().toLowerCase();
  if (mode === 'ollama') {
    return new OllamaAiProvider();
  }
  if (mode === 'gemini-preview' || (mode === '' && Boolean(env.GEMINI_API_KEY))) {
    return new GeminiPreviewProvider();
  }
  return new OllamaAiProvider();
}
