using System.Security.Claims;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using SaaSPos.Api.Endpoints;
using SaaSPos.Api.Infrastructure;
using SaaSPos.Api.Services;

var builder = WebApplication.CreateBuilder(args);

var secrets = SecretsLoader.Load(builder.Configuration, builder.Environment);
var jwtOpts = new JwtOptions();
builder.Configuration.GetSection("Jwt").Bind(jwtOpts);

builder.Services.AddSingleton(secrets);
builder.Services.AddSingleton(new AuditKey(secrets.AuditKey));
builder.Services.AddSingleton(jwtOpts);
builder.Services.AddSingleton<JwtService>();
builder.Services.AddMemoryCache();
builder.Services.AddHttpContextAccessor();
builder.Services.AddScoped<ICurrentContext, CurrentContext>();
builder.Services.AddScoped<ITenantStateService, TenantStateService>();
builder.Services.AddScoped<LoginThrottleService>();
builder.Services.AddScoped<OrderService>();
builder.Services.AddScoped<AuditVerifierService>();

var appDataDir = Path.Combine(builder.Environment.ContentRootPath, "App_Data");
Directory.CreateDirectory(appDataDir);
builder.Services.AddDataProtection()
    .PersistKeysToFileSystem(new DirectoryInfo(Path.Combine(appDataDir, "dpkeys")));

var dbPath = builder.Configuration["ConnectionStrings:Default"]
    ?? $"Data Source={Path.Combine(appDataDir, "saaspos.db")}";

builder.Services.AddDbContext<AppDbContext>(o => o.UseSqlite(dbPath));

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
});

builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.MapInboundClaims = false;
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = jwtOpts.Issuer,
            ValidateAudience = true,
            ValidAudience = jwtOpts.Audience,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(secrets.JwtKey)),
            ValidateLifetime = true,
            ClockSkew = TimeSpan.FromSeconds(15),
            RoleClaimType = AppClaims.Role,
            NameClaimType = AppClaims.Subject
        };
    });

builder.Services.AddAuthorizationBuilder()
    .AddPolicy("TenantOnly", p => p.RequireAuthenticatedUser().RequireClaim(AppClaims.Realm, Realm.Tenant).RequireClaim(AppClaims.TenantId))
    .AddPolicy("PlatformOnly", p => p.RequireAuthenticatedUser().RequireClaim(AppClaims.Realm, Realm.Platform));

var origins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
    ?? ["http://localhost:5173", "http://127.0.0.1:5173"];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(origins)
    .AllowAnyHeader()
    .AllowAnyMethod()
    .AllowCredentials()));

var app = builder.Build();

app.UseMiddleware<ErrorHandlingMiddleware>();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseMiddleware<SubscriptionGuardMiddleware>();

app.MapGet("/api/health", () => Results.Ok(new { status = "ok", utc = DateTime.UtcNow }));
app.MapAuthEndpoints();
app.MapPlatformEndpoints();
app.MapPosEndpoints();
app.MapOperationsEndpoints();
app.MapMallFeaturesEndpoints();
app.MapPublicAndSyncEndpoints();

await SeedData.EnsureSeededAsync(app.Services, app.Configuration, app.Environment);

app.Run();

public partial class Program { }
