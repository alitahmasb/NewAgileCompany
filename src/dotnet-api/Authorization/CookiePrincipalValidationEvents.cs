using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using ProjectIntelligence.Api.Services;

namespace ProjectIntelligence.Api.Authorization;

public sealed class CookiePrincipalValidationEvents : CookieAuthenticationEvents
{
    private readonly AuthenticationStore _authenticationStore;

    public CookiePrincipalValidationEvents(AuthenticationStore authenticationStore)
    {
        _authenticationStore = authenticationStore;
    }

    public override async Task ValidatePrincipal(CookieValidatePrincipalContext context)
    {
        var userIdValue = context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
        var role = context.Principal?.FindFirstValue(ClaimTypes.Role);
        if (!Guid.TryParse(userIdValue, out var userId) || string.IsNullOrWhiteSpace(role))
        {
            await RejectPrincipalAsync(context);
            return;
        }

        var account = await _authenticationStore.ValidateSessionAsync(
            userId, role, context.HttpContext.RequestAborted);
        if (account is null)
            await RejectPrincipalAsync(context);
    }

    public override Task RedirectToLogin(RedirectContext<CookieAuthenticationOptions> context)
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return Task.CompletedTask;
    }

    public override Task RedirectToAccessDenied(RedirectContext<CookieAuthenticationOptions> context)
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return Task.CompletedTask;
    }

    private static async Task RejectPrincipalAsync(CookieValidatePrincipalContext context)
    {
        context.RejectPrincipal();
        await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
    }
}
