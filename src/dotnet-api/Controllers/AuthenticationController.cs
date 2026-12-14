using System.Security.Claims;
using System.Security.Principal;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using ProjectIntelligence.Api.Contracts;
using ProjectIntelligence.Api.Services;

namespace ProjectIntelligence.Api.Controllers;

[ApiController]
[Route("api/auth")]
public sealed class AuthenticationController : ControllerBase
{
    private readonly AuthenticationStore _authenticationStore;
    private readonly IConfiguration _configuration;

    public AuthenticationController(
        AuthenticationStore authenticationStore,
        IConfiguration configuration)
    {
        _authenticationStore = authenticationStore;
        _configuration = configuration;
    }

    [AllowAnonymous]
    [HttpGet("csrf")]
    public IActionResult GetCsrfToken([FromServices] IAntiforgery antiforgery)
    {
        var tokens = antiforgery.GetAndStoreTokens(HttpContext);
        return Ok(new CsrfTokenDto(tokens.RequestToken!));
    }

    [AllowAnonymous]
    [EnableRateLimiting("auth-login")]
    [HttpPost("local/login")]
    public async Task<IActionResult> LocalLogin(
        [FromBody] LocalLoginRequest request,
        CancellationToken cancellationToken)
    {
        var account = await _authenticationStore.AuthenticateLocalAsync(
            request.Username, request.Password, cancellationToken);
        if (account is null)
        {
            return Unauthorized(new ProblemDetails
            {
                Status = StatusCodes.Status401Unauthorized,
                Title = "Invalid username or password."
            });
        }

        await HttpContext.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            CreatePrincipal(account),
            new AuthenticationProperties { IsPersistent = true });
        return Ok(ToSession(account));
    }

    [AllowAnonymous]
    [HttpPost("windows/login")]
    public async Task<IActionResult> WindowsLogin(CancellationToken cancellationToken)
    {
        if (!bool.TryParse(_configuration["AUTH_WINDOWS_ENABLED"], out var windowsEnabled) ||
            !windowsEnabled)
        {
            return NotFound();
        }

        if (!OperatingSystem.IsWindows())
            return Unauthorized();

        WindowsIdentity? windowsIdentity = null;
        foreach (var identity in User.Identities)
        {
            if (identity is WindowsIdentity candidate && candidate.IsAuthenticated)
            {
                windowsIdentity = candidate;
                break;
            }
        }
        if (windowsIdentity is null || string.IsNullOrWhiteSpace(windowsIdentity.Name))
            return Unauthorized();

        var account = await _authenticationStore.AuthenticateWindowsAsync(
            windowsIdentity.Name, cancellationToken);
        if (account is null)
            return Forbid();

        await HttpContext.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            CreatePrincipal(account),
            new AuthenticationProperties { IsPersistent = true });
        return Ok(ToSession(account));
    }

    [Authorize]
    [HttpGet("me")]
    public IActionResult GetCurrentSession()
    {
        var account = ResolveAccount(User);
        return account is null ? Unauthorized() : Ok(ToSession(account));
    }

    [Authorize]
    [HttpPost("logout")]
    public async Task<IActionResult> Logout(CancellationToken cancellationToken)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!Guid.TryParse(userId, out var id))
            return Unauthorized();

        var userName = User.FindFirstValue(ClaimTypes.Name) ?? string.Empty;
        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        await _authenticationStore.RecordLogoutAsync(id, userName, cancellationToken);
        return NoContent();
    }

    private static ClaimsPrincipal CreatePrincipal(AuthenticatedAccount account)
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, account.Id.ToString()),
            new(ClaimTypes.Name, account.UserName),
            new(ClaimTypes.Email, account.Email),
            new("sub", account.Id.ToString()),
            new("user_id", account.Id.ToString()),
            new("display_name", account.DisplayName),
            new("role", account.Role),
            new("department", account.Department),
            new("organization", account.Organization),
            new(ClaimTypes.Role, account.Role)
        };
        var identity = new ClaimsIdentity(
            claims, CookieAuthenticationDefaults.AuthenticationScheme);
        return new ClaimsPrincipal(identity);
    }

    private static AuthenticatedSessionDto ToSession(AuthenticatedAccount account) => new(
        new AuthenticatedUserDto(
            account.Id.ToString(),
            account.Id.ToString(),
            account.UserName,
            account.Email,
            account.DisplayName,
            account.Role,
            account.Department,
            account.Organization),
        new AuthenticatedCapabilitiesDto(false));

    private static AuthenticatedAccount? ResolveAccount(ClaimsPrincipal principal)
    {
        var userId = principal.FindFirstValue(ClaimTypes.NameIdentifier);
        var role = principal.FindFirstValue(ClaimTypes.Role);
        if (!Guid.TryParse(userId, out var id) || string.IsNullOrWhiteSpace(role))
            return null;

        return new AuthenticatedAccount(
            id,
            principal.FindFirstValue(ClaimTypes.Name) ?? string.Empty,
            principal.FindFirstValue("display_name") ?? principal.FindFirstValue(ClaimTypes.Name) ?? string.Empty,
            principal.FindFirstValue(ClaimTypes.Email) ?? string.Empty,
            role,
            principal.FindFirstValue("department") ?? string.Empty,
            principal.FindFirstValue("organization") ?? string.Empty);
    }
}
