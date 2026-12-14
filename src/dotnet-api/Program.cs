using Microsoft.Data.SqlClient;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Authorization;
using System.Threading.RateLimiting;
using ProjectIntelligence.Api.Authorization;
using ProjectIntelligence.Api.Middleware;
using ProjectIntelligence.Api.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers(options =>
{
    options.Filters.Add(new AuthorizeFilter());
    options.Filters.AddService<CsrfValidationFilter>();
});
builder.Services.AddScoped<CsrfValidationFilter>();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddExceptionHandler<ApiExceptionHandler>();
builder.Services.AddProblemDetails();
builder.Services.AddAuthorization();
builder.Services.AddAntiforgery(options =>
{
    options.HeaderName = "RequestVerificationToken";
    options.Cookie.Name = ".Project360.Antiforgery";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Strict;
    options.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
        ? CookieSecurePolicy.SameAsRequest
        : CookieSecurePolicy.Always;
});

var configuredOrigins = (Environment.GetEnvironmentVariable("CORS_ALLOWED_ORIGINS") ?? string.Empty)
    .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
if (configuredOrigins.Length == 0 && builder.Environment.IsDevelopment())
    configuredOrigins = ["http://localhost:3000"];
builder.Services.AddCors(options => options.AddPolicy("frontend", policy =>
{
    if (configuredOrigins.Length > 0)
        policy.WithOrigins(configuredOrigins);
    policy.AllowAnyHeader().AllowAnyMethod().AllowCredentials();
}));

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("auth-login", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 10,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true
            }));
    options.OnRejected = async (context, cancellationToken) =>
    {
        context.HttpContext.Response.ContentType = "application/problem+json";
        await context.HttpContext.Response.WriteAsJsonAsync(new ProblemDetails
        {
            Status = StatusCodes.Status429TooManyRequests,
            Title = "Too many sign-in attempts. Try again later."
        }, cancellationToken);
    };
});

// ADR-011: SQL Server is the authoritative relational system of record (no PostgreSQL/pgvector).
var explicitConnString =
    builder.Configuration.GetConnectionString("SqlServer") ??
    Environment.GetEnvironmentVariable("SQLSERVER_CONNECTION_STRING");

string connectionString;
if (!string.IsNullOrWhiteSpace(explicitConnString))
{
    connectionString = explicitConnString;
}
else
{
    var sqlHost = Environment.GetEnvironmentVariable("SQL_HOST") ?? "127.0.0.1";
    var sqlDb = Environment.GetEnvironmentVariable("SQL_DB_NAME") ?? "ProjectIntelligence";
    var sqlUser = Environment.GetEnvironmentVariable("SQL_USER") ?? "";
    var sqlPassword = Environment.GetEnvironmentVariable("SQL_PASSWORD") ?? "";
    var trustCert = string.Equals(
        Environment.GetEnvironmentVariable("SQL_TRUST_SERVER_CERTIFICATE"),
        "true",
        StringComparison.OrdinalIgnoreCase);

    var csb = new SqlConnectionStringBuilder
    {
        DataSource = sqlHost,
        InitialCatalog = sqlDb,
        TrustServerCertificate = trustCert,
        Encrypt = true
    };
    if (!string.IsNullOrWhiteSpace(sqlUser))
    {
        csb.UserID = sqlUser;
        csb.Password = sqlPassword;
    }
    else
    {
        csb.IntegratedSecurity = true;
    }
    connectionString = csb.ConnectionString;
}

builder.Services.AddSingleton(new SqlServerConnectionFactory(connectionString));
builder.Services.AddSingleton<IAuthorizationPolicyEngine, AuthorizationPolicyEngine>();
builder.Services.AddSingleton<IActionManagementService, ActionManagementService>();
builder.Services.AddSingleton<IManagementReportingService, ManagementReportingService>();
builder.Services.AddSingleton<AuthenticationStore>();
builder.Services.AddScoped<CookiePrincipalValidationEvents>();
builder.Services.AddSingleton<InitialAdministratorBootstrapper>();
builder.Services
    .AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = ".Project360.Auth";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.Cookie.SecurePolicy = builder.Environment.IsDevelopment()
            ? CookieSecurePolicy.SameAsRequest
            : CookieSecurePolicy.Always;
        options.ExpireTimeSpan = TimeSpan.FromHours(8);
        options.SlidingExpiration = true;
        options.EventsType = typeof(CookiePrincipalValidationEvents);
    });
builder.Services.AddHttpClient<LlmRuntimeService>();

var app = builder.Build();
app.UseExceptionHandler();

if (args.Contains("--bootstrap-admin", StringComparer.OrdinalIgnoreCase))
{
    await app.Services.GetRequiredService<InitialAdministratorBootstrapper>()
        .RunAsync(CancellationToken.None);
    return;
}

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseRouting();
app.UseCors("frontend");
app.UseAuthentication();
app.UseRateLimiter();
app.UseAuthorization();

app.MapGet("/health", () => Results.Ok(new
{
    status = "ok",
    runtime = "dotnet-8",
    persistence = "sqlserver",
    vectorBoundary = "separate-python-service"
}));
app.MapControllers();

app.Run();

public sealed class SqlServerConnectionFactory
{
    private readonly string _connectionString;

    public SqlServerConnectionFactory(string connectionString)
    {
        _connectionString = connectionString;
    }

    public SqlConnection CreateConnection() => new(_connectionString);
}
