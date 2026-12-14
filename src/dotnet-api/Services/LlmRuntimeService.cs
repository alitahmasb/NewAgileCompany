using System.Net.Http.Json;
using System.Text.Json;
using ProjectIntelligence.Api.Authorization;
using ProjectIntelligence.Api.Contracts;

namespace ProjectIntelligence.Api.Services;

public sealed record AuthorizedChunk(
    int ChunkId,
    int DocumentId,
    int VersionId,
    string DocumentTitle,
    string AccessScope,
    string Content,
    double SimilarityScore
);

/// <summary>
/// Authoritative .NET Core AI & Python Service Orchestrator (ADR-002, ADR-011, ADR-012).
/// Enforces:
///   1. Authorization First (SQL Server RBAC/ABAC policy determines allowed document IDs)
///   2. Retrieval Second (private Python HTTP service -> separate SQLite + sqlite-vec vector store)
///   3. LLM Third (local-first Ollama qwen3.5:4b & qwen3-embedding:0.6b 1024d; zero required cloud keys)
///   4. Single versioned private HTTP contract (/api/v1/tools/*) with mandatory X-Internal-Service-Token.
/// </summary>
public sealed class LlmRuntimeService
{
    private const string DefaultOllamaUrl = "http://127.0.0.1:11434";
    private const string DefaultGenModel = "qwen3.5:4b";
    private const string DefaultEmbedModel = "qwen3-embedding:0.6b";
    private const int DefaultEmbedDimensions = 1024;

    private readonly HttpClient _http;
    private readonly IConfiguration _config;

    public LlmRuntimeService(HttpClient http, IConfiguration config)
    {
        _http = http;
        _config = config;
    }

    private (string BaseUrl, string ServiceToken) GetPythonServiceSettings()
    {
        var pythonBaseUrl = (_config["PYTHON_SERVICE_URL"]
            ?? Environment.GetEnvironmentVariable("PYTHON_SERVICE_URL")
            ?? "http://127.0.0.1:8001").TrimEnd('/');
        var serviceToken = _config["PYTHON_SERVICE_TOKEN"]
            ?? Environment.GetEnvironmentVariable("PYTHON_SERVICE_TOKEN");
        if (string.IsNullOrWhiteSpace(serviceToken))
        {
            throw new InvalidOperationException(
                "PYTHON_SERVICE_TOKEN is required for private Python service calls (fail-closed)."
            );
        }
        return (pythonBaseUrl, serviceToken);
    }

    public async Task<float[]> EmbedTextAsync(string text, CancellationToken ct = default)
    {
        var baseUrl = (_config["OLLAMA_BASE_URL"] ?? Environment.GetEnvironmentVariable("OLLAMA_BASE_URL") ?? DefaultOllamaUrl).TrimEnd('/');
        var model = _config["OLLAMA_EMBED_MODEL"] ?? Environment.GetEnvironmentVariable("OLLAMA_EMBED_MODEL") ?? DefaultEmbedModel;
        var expectedDims = int.TryParse(
            _config["OLLAMA_EMBED_DIMENSIONS"] ?? Environment.GetEnvironmentVariable("OLLAMA_EMBED_DIMENSIONS"),
            out var parsedDims
        ) && parsedDims > 0
            ? parsedDims
            : DefaultEmbedDimensions;

        var body = new { model, input = text };
        using var response = await _http.PostAsJsonAsync($"{baseUrl}/api/embed", body, ct);
        response.EnsureSuccessStatusCode();

        using var doc = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        var values = doc.RootElement
            .GetProperty("embeddings")[0]
            .EnumerateArray()
            .Select(v => v.GetSingle())
            .ToArray();

        if (values.Length != expectedDims)
        {
            throw new InvalidOperationException(
                $"Incompatible embedding dimensions for {model}: expected {expectedDims}, received {values.Length}."
            );
        }

        return values;
    }

    /// <summary>
    /// ADR-011 Retrieval Second: queries the physically separate Python vector store (SQLite + sqlite-vec)
    /// strictly restricted to SQL Server-authorized document IDs, then revalidates every returned hit.
    /// </summary>
    public async Task<IReadOnlyList<AuthorizedChunk>> SearchAuthorizedVectorsAsync(
        int projectId,
        float[] queryEmbedding,
        IReadOnlyDictionary<int, string> authorizedDocTitles,
        int topK = 6,
        CancellationToken ct = default)
    {
        if (authorizedDocTitles.Count == 0)
        {
            return Array.Empty<AuthorizedChunk>(); // Fail closed
        }

        var (pythonBaseUrl, serviceToken) = GetPythonServiceSettings();
        var allowedIds = authorizedDocTitles.Keys.ToArray();

        using var req = new HttpRequestMessage(HttpMethod.Post, $"{pythonBaseUrl}/api/v1/tools/vectors/search")
        {
            Content = JsonContent.Create(new
            {
                project_id = projectId,
                query_embedding = queryEmbedding,
                allowed_document_ids = allowedIds,
                top_k = topK
            })
        };
        req.Headers.Add("X-Internal-Service-Token", serviceToken);

        using var response = await _http.SendAsync(req, ct);
        response.EnsureSuccessStatusCode();

        using var doc = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        var results = new List<AuthorizedChunk>();
        if (doc.RootElement.TryGetProperty("hits", out var hitsElem) && hitsElem.ValueKind == JsonValueKind.Array)
        {
            foreach (var hit in hitsElem.EnumerateArray())
            {
                var docId = hit.GetProperty("documentId").GetInt32();
                // Defense-in-depth citation/chunk revalidation against SQL Server authorized set
                if (!authorizedDocTitles.TryGetValue(docId, out var title))
                {
                    continue;
                }

                results.Add(new AuthorizedChunk(
                    hit.GetProperty("chunkId").GetInt32(),
                    docId,
                    hit.GetProperty("versionId").GetInt32(),
                    title,
                    hit.GetProperty("accessScope").GetString() ?? "Project",
                    hit.GetProperty("content").GetString() ?? "",
                    hit.GetProperty("similarityScore").GetDouble()
                ));
            }
        }

        return results;
    }

    public async Task<ChatAnswerResponse> AnswerWithAuthorizedEvidenceAsync(
        UserPrincipal actor,
        string question,
        IReadOnlyList<AuthorizedChunk> authorizedChunks,
        CancellationToken ct = default)
    {
        var traceId = Guid.NewGuid().ToString("N")[..12];

        if (authorizedChunks.Count == 0)
        {
            return new ChatAnswerResponse(
                "Insufficient authorized evidence found in this project's Digital Brain to answer the question.",
                "InsufficientEvidence",
                Array.Empty<CitationDto>(),
                DateTime.UtcNow,
                traceId
            );
        }

        var baseUrl = (_config["OLLAMA_BASE_URL"] ?? Environment.GetEnvironmentVariable("OLLAMA_BASE_URL") ?? DefaultOllamaUrl).TrimEnd('/');
        var model = _config["OLLAMA_GEN_MODEL"] ?? Environment.GetEnvironmentVariable("OLLAMA_GEN_MODEL") ?? DefaultGenModel;

        var evidenceContext = string.Join("\n\n", authorizedChunks.Select(c =>
            $"[Chunk #{c.ChunkId} | Doc #{c.DocumentId} v{c.VersionId}: {c.DocumentTitle} | Scope: {c.AccessScope}]\n{c.Content}"
        ));

        var requestBody = new
        {
            model,
            stream = false,
            messages = new object[]
            {
                new
                {
                    role = "system",
                    content = "You are the Enterprise IT Project Intelligence Copilot. Answer strictly using the provided authorized evidence chunks in the same language as the question (Persian or English). Never fabricate dates, amounts, or citations."
                },
                new
                {
                    role = "user",
                    content = $"Question: {question}\n\nAuthorized Evidence:\n{evidenceContext}"
                }
            }
        };

        using var response = await _http.PostAsJsonAsync($"{baseUrl}/api/chat", requestBody, ct);
        response.EnsureSuccessStatusCode();
        using var json = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
        var answerText = json.RootElement
            .GetProperty("message")
            .GetProperty("content")
            .GetString() ?? "No response generated.";

        var citations = authorizedChunks.Select(c => new CitationDto(
            c.DocumentId,
            c.VersionId,
            c.DocumentTitle,
            c.AccessScope,
            c.Content.Length > 220 ? c.Content[..220] + "..." : c.Content,
            Math.Round(c.SimilarityScore, 4)
        )).ToList();

        return new ChatAnswerResponse(answerText, "Grounded", citations, DateTime.UtcNow, traceId);
    }

    /// <summary>
    /// Single versioned private HTTP contract to the Python AI & Hybrid OCR service (ARC-012-03, SEC-012-01).
    /// Fails closed if PYTHON_SERVICE_TOKEN is absent.
    /// </summary>
    public async Task<JsonDocument> InvokePythonToolAsync(string toolRoute, object payload, CancellationToken ct = default)
    {
        var (pythonBaseUrl, serviceToken) = GetPythonServiceSettings();

        using var req = new HttpRequestMessage(HttpMethod.Post, $"{pythonBaseUrl}/api/v1/tools/{toolRoute.TrimStart('/')}")
        {
            Content = JsonContent.Create(new { data = payload })
        };
        req.Headers.Add("X-Internal-Service-Token", serviceToken);

        using var response = await _http.SendAsync(req, ct);
        response.EnsureSuccessStatusCode();
        return await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
    }
}
