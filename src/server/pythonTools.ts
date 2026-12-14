import { execFile } from 'node:child_process';
import path from 'node:path';

/**
 * Unified Python AI & Hybrid OCR Service Client (ADR-004, ADR-012, ARC-012-03, SEC-012-01).
 *
 * Target Path (Private HTTP Contract):
 *   When `PYTHON_SERVICE_URL` is configured (e.g., `http://127.0.0.1:8001`), EVERY call routes
 *   through the single versioned FastAPI HTTP contract (`/api/v1/tools/*`) with mandatory
 *   `X-Internal-Service-Token` header and explicit request timeout.
 *
 * Isolated Preview Fallback:
 *   Only in single-container preview environments where `PYTHON_SERVICE_URL` is unset, invokes
 *   the explicitly configured `PYTHON_EXECUTABLE` (defaulting to `python3`) via execFile without a shell.
 */

const SCRIPT_PATH = path.resolve(process.cwd(), 'src/ai/llm_tools.py');

export interface HashAndChunkResult {
  sha256Hash: string;
  byteSize: number;
  classification: string;
  tags: string;
  chunks: Array<{ chunkIndex: number; content: string; charCount: number }>;
}

export interface MeetingAnalysisResult {
  summary: string;
  decisions: string[];
  candidateActions: Array<{ title: string; ownerName: string; dueDate: string }>;
  candidateRisks: Array<{
    title: string;
    category: string;
    severity: string;
    description: string;
  }>;
  worklistItems: Array<{ reason: string; summary: string }>;
}

export interface ContradictionRiskResult {
  candidateRisks: Array<{
    title: string;
    category: string;
    severity: string;
    description: string;
    sourceReference: string;
  }>;
  worklistItems: Array<{
    reason: string;
    sourceEntityType: string;
    sourceEntityId: number | null;
    summary: string;
  }>;
  analyzedAt: string;
}

export interface KnowledgeGraphResult {
  nodes: Array<{ id: string; type: string; label: string; meta: string }>;
  edges: Array<{ from: string; to: string; relation: string }>;
}

const COMMAND_TO_HTTP_ROUTE: Record<string, string> = {
  hash_and_chunk: '/api/v1/tools/hash-and-chunk',
  analyze_meeting: '/api/v1/tools/analyze-meeting',
  detect_contradictions_and_risks: '/api/v1/tools/detect-risks',
  build_knowledge_graph: '/api/v1/tools/knowledge-graph',
};

function getPythonExecutable(): string {
  return (process.env.PYTHON_EXECUTABLE || 'python3').trim();
}

async function callPrivatePythonHttp<T>(
  method: 'GET' | 'POST',
  route: string,
  body?: unknown,
  timeoutMs = 15000
): Promise<T> {
  const baseUrl = (process.env.PYTHON_SERVICE_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.PYTHON_SERVICE_TOKEN || '').trim();
  if (!baseUrl) {
    throw new Error('PYTHON_SERVICE_URL is not configured.');
  }
  if (!token) {
    throw new Error('PYTHON_SERVICE_TOKEN is required for private Python service calls (fail-closed).');
  }

  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Internal-Service-Token': token,
    },
    body: method === 'POST' ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Private Python service ${route} failed (${res.status}): ${detail}`);
  }
  return (await res.json()) as T;
}

export function runPythonTool<T>(
  command:
    | 'hash_and_chunk'
    | 'analyze_meeting'
    | 'detect_contradictions_and_risks'
    | 'build_knowledge_graph',
  payload: Record<string, unknown>
): Promise<T> {
  if (process.env.PYTHON_SERVICE_URL?.trim()) {
    const route = COMMAND_TO_HTTP_ROUTE[command];
    return callPrivatePythonHttp<T>('POST', route, { data: payload });
  }

  return new Promise((resolve, reject) => {
    const child = execFile(
      getPythonExecutable(),
      [SCRIPT_PATH, command],
      { timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          console.error(`Python LLM tool (${command}) failed:`, stderr || error.message);
          reject(new Error(`Python LLM tool (${command}) execution failed.`));
          return;
        }
        try {
          resolve(JSON.parse(stdout) as T);
        } catch (parseErr) {
          console.error(`Failed to parse Python tool output (${command}):`, parseErr);
          reject(new Error(`Invalid JSON output from Python tool (${command}).`));
        }
      }
    );

    if (child.stdin) {
      child.stdin.write(JSON.stringify(payload));
      child.stdin.end();
    }
  });
}

export function getOcrEngineProfile<T = Record<string, unknown>>(): Promise<T> {
  if (process.env.PYTHON_SERVICE_URL?.trim()) {
    return callPrivatePythonHttp<T>('GET', '/api/v1/tools/ocr/profile', undefined, 8000);
  }

  return new Promise((resolve, reject) => {
    execFile(
      getPythonExecutable(),
      [
        '-c',
        'import json, sys; sys.path.insert(0, "src/ai"); from ocr.pdf_ocr_hybrid import get_ocr_engine_profile; print(json.dumps(get_ocr_engine_profile(), ensure_ascii=False))',
      ],
      { cwd: process.cwd(), timeout: 8000 },
      (error, stdout, stderr) => {
        if (error) {
          console.error('OCR profile inspection failed:', stderr || error.message);
          reject(new Error('Unable to inspect Hybrid OCR profile.'));
          return;
        }
        try {
          resolve(JSON.parse(stdout.trim()) as T);
        } catch (parseErr) {
          reject(new Error('Invalid OCR profile JSON output.'));
        }
      }
    );
  });
}
