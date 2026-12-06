using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Storage;
using SaaSPos.Api.Infrastructure;

namespace SaaSPos.Api.Infrastructure;

/// <summary>
/// Idempotent SQLite schema upgrader: ensures newly added columns and tables exist
/// even when upgrading an existing development saaspos.db created by EnsureCreatedAsync.
/// </summary>
public static class SchemaSynchronizer
{
    public static async Task EnsureSchemaAsync(AppDbContext db, CancellationToken ct = default)
    {
        await db.Database.EnsureCreatedAsync(ct);

        await EnsureColumnAsync(db, "Branches", "Role", "TEXT NOT NULL DEFAULT 'Independent'", ct);
        await EnsureColumnAsync(db, "Branches", "ServiceType", "TEXT NOT NULL DEFAULT 'TableService'", ct);
        await EnsureColumnAsync(db, "Branches", "HasKitchenPrinter", "INTEGER NOT NULL DEFAULT 1", ct);
        await EnsureColumnAsync(db, "Branches", "ServicePercent", "TEXT NULL", ct);
        await EnsureColumnAsync(db, "Branches", "TaxPercent", "TEXT NULL", ct);
        await EnsureColumnAsync(db, "Branches", "ParentBranchId", "TEXT NULL", ct);
        await EnsureColumnAsync(db, "Branches", "CashierBranchId", "TEXT NULL", ct);
        await EnsureColumnAsync(db, "Branches", "ReceiptHeader", "TEXT NULL", ct);
        await EnsureColumnAsync(db, "Branches", "ReceiptFooter", "TEXT NULL", ct);

        await EnsureColumnAsync(db, "MenuItems", "BranchId", "TEXT NULL", ct);

        await EnsureColumnAsync(db, "Orders", "PosStationId", "TEXT NULL", ct);
        await EnsureColumnAsync(db, "Orders", "CouponCode", "TEXT NULL", ct);

        await EnsureColumnAsync(db, "Shifts", "PosStationId", "TEXT NULL", ct);
        await EnsureColumnAsync(db, "Shifts", "ClosedByUserId", "TEXT NULL", ct);
        await EnsureColumnAsync(db, "Shifts", "IsForceClosed", "INTEGER NOT NULL DEFAULT 0", ct);
        await EnsureColumnAsync(db, "Shifts", "IsReconciled", "INTEGER NOT NULL DEFAULT 0", ct);

        var script = db.GetService<IRelationalDatabaseCreator>().GenerateCreateScript();
        // Split on CREATE TABLE / CREATE INDEX statements and create any missing tables/indexes safely
        var conn = db.Database.GetDbConnection();
        if (conn.State != System.Data.ConnectionState.Open)
            await conn.OpenAsync(ct);

        var existingTables = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = "SELECT name FROM sqlite_master WHERE type='table';";
            using var r = await cmd.ExecuteReaderAsync(ct);
            while (await r.ReadAsync(ct)) existingTables.Add(r.GetString(0));
        }

        var existingIndexes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (var cmd = conn.CreateCommand())
        {
            cmd.CommandText = "SELECT name FROM sqlite_master WHERE type='index';";
            using var r = await cmd.ExecuteReaderAsync(ct);
            while (await r.ReadAsync(ct)) existingIndexes.Add(r.GetString(0));
        }

        foreach (var rawStmt in script.Replace("\r\n", "\n").Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var stmt = rawStmt.Trim();
            if (stmt.StartsWith("CREATE TABLE ", StringComparison.OrdinalIgnoreCase))
            {
                var tbl = ExtractQuotedName(stmt, "CREATE TABLE ");
                if (tbl is not null && !existingTables.Contains(tbl))
                {
                    using var exec = conn.CreateCommand();
                    exec.CommandText = stmt + ";";
                    await exec.ExecuteNonQueryAsync(ct);
                    existingTables.Add(tbl);
                }
            }
            else if (stmt.StartsWith("CREATE UNIQUE INDEX ", StringComparison.OrdinalIgnoreCase) ||
                     stmt.StartsWith("CREATE INDEX ", StringComparison.OrdinalIgnoreCase))
            {
                var prefix = stmt.StartsWith("CREATE UNIQUE INDEX ", StringComparison.OrdinalIgnoreCase)
                    ? "CREATE UNIQUE INDEX " : "CREATE INDEX ";
                var idx = ExtractQuotedName(stmt, prefix);
                if (idx is not null && !existingIndexes.Contains(idx))
                {
                    using var exec = conn.CreateCommand();
                    exec.CommandText = stmt + ";";
                    await exec.ExecuteNonQueryAsync(ct);
                    existingIndexes.Add(idx);
                }
            }
        }
    }

    private static string? ExtractQuotedName(string stmt, string prefix)
    {
        var rest = stmt[prefix.Length..].TrimStart();
        if (rest.StartsWith('"'))
        {
            int end = rest.IndexOf('"', 1);
            return end > 1 ? rest[1..end] : null;
        }
        int sp = rest.IndexOfAny([' ', '(']);
        return sp > 0 ? rest[..sp] : null;
    }

    private static async Task EnsureColumnAsync(AppDbContext db, string table, string column, string sqlDef, CancellationToken ct)
    {
        var conn = db.Database.GetDbConnection();
        if (conn.State != System.Data.ConnectionState.Open)
            await conn.OpenAsync(ct);

        using var check = conn.CreateCommand();
        check.CommandText = $"PRAGMA table_info(\"{table}\");";
        var cols = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        using (var r = await check.ExecuteReaderAsync(ct))
        {
            while (await r.ReadAsync(ct)) cols.Add(r.GetString(1));
        }
        if (cols.Contains(column)) return;

        using var alter = conn.CreateCommand();
        alter.CommandText = $"ALTER TABLE \"{table}\" ADD COLUMN \"{column}\" {sqlDef};";
        await alter.ExecuteNonQueryAsync(ct);
    }
}
