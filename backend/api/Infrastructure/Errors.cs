using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SaaSPos.Core.Subscriptions;

namespace SaaSPos.Api.Infrastructure;

/// <summary>Expected, user-facing failure. Always carries a stable machine code the UI translates.</summary>
public class AppException(int status, string code, string message, object? details = null) : Exception(message)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
    public object? Details { get; } = details;

    public static AppException BadRequest(string code, string message, object? details = null) => new(400, code, message, details);
    public static AppException Unauthorized(string code = "invalid_credentials", string message = "Invalid credentials.") => new(401, code, message);
    public static AppException PaymentRequired(string code = "subscription_inactive", string message = "The subscription is not active.") => new(402, code, message);
    public static AppException Forbidden(string code = "forbidden", string message = "You do not have permission to do this.", object? details = null) => new(403, code, message, details);
    public static AppException NotFound(string what = "resource") => new(404, "not_found", $"{what} was not found.");
    public static AppException Conflict(string code, string message, object? details = null) => new(409, code, message, details);
    public static AppException TooMany(int retryAfterSeconds) =>
        new(429, "too_many_attempts", "Too many attempts. Try again later.", new { retryAfterSeconds });
}

public sealed record ErrorBody(string Code, string Message, object? Details = null);

public sealed class ErrorHandlingMiddleware(RequestDelegate next, ILogger<ErrorHandlingMiddleware> log)
{
    public async Task Invoke(HttpContext ctx)
    {
        try { await next(ctx); }
        catch (OperationCanceledException) when (ctx.RequestAborted.IsCancellationRequested) { ctx.Response.StatusCode = 499; }
        catch (Exception ex) { await Write(ctx, ex); }
    }

    private async Task Write(HttpContext ctx, Exception ex)
    {
        if (ctx.Response.HasStarted) { log.LogError(ex, "Error after response started"); return; }

        (int status, ErrorBody body) = ex switch
        {
            AppException a => (a.Status, new ErrorBody(a.Code, a.Message, a.Details)),
            FeatureNotAvailableException f => (403, new ErrorBody("feature_unavailable", f.Message)),
            LimitExceededException l => (409, new ErrorBody("plan_limit_reached", l.Message)),
            DbUpdateConcurrencyException => (409, new ErrorBody("concurrent_update", "The record was changed by someone else. Reload and try again.")),
            DbUpdateException d when IsUnique(d) => (409, new ErrorBody("duplicate", "A record with the same unique value already exists.")),
            ArgumentException a => (400, new ErrorBody("invalid_request", a.Message)),
            BadHttpRequestException => (400, new ErrorBody("invalid_request", "Malformed request.")),
            _ => (500, new ErrorBody("server_error", "Unexpected error."))
        };

        if (status >= 500)
            log.LogError(ex, "Unhandled error on {Method} {Path} (trace {Trace})", ctx.Request.Method, ctx.Request.Path, ctx.TraceIdentifier);
        else if (status != 499)
            log.LogInformation("{Status} {Code} on {Method} {Path}", status, body.Code, ctx.Request.Method, ctx.Request.Path);

        ctx.Response.Clear();
        ctx.Response.StatusCode = status;
        ctx.Response.ContentType = "application/json";
        if (status >= 500) body = body with { Details = new { traceId = ctx.TraceIdentifier } };
        await ctx.Response.WriteAsync(JsonSerializer.Serialize(body, JsonOpts));
    }

    private static bool IsUnique(DbUpdateException e) =>
        e.InnerException?.Message.Contains("UNIQUE", StringComparison.OrdinalIgnoreCase) == true;

    public static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web);
}

public static class ApiBehavior
{
    /// <summary>Model validation errors use the same {code,message,details} shape as every other error.</summary>
    public static IActionResult ValidationResponse(ActionContext ctx)
    {
        var errors = ctx.ModelState.Where(kv => kv.Value?.Errors.Count > 0)
            .ToDictionary(kv => JsonNamingPolicy.CamelCase.ConvertName(kv.Key),
                          kv => kv.Value!.Errors.Select(e => string.IsNullOrEmpty(e.ErrorMessage) ? "invalid" : e.ErrorMessage).ToArray());
        return new ObjectResult(new ErrorBody("validation_failed", "One or more fields are invalid.", errors))
        { StatusCode = (int)HttpStatusCode.BadRequest };
    }
}
