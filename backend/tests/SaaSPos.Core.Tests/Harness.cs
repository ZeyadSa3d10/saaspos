namespace SaaSPos.Core.Tests;

public static class T
{
    private static int _passed, _failed;
    private static readonly List<string> Failures = new();

    public static void Test(string name, Action body)
    {
        try { body(); _passed++; Console.WriteLine($"  PASS  {name}"); }
        catch (Exception e)
        {
            _failed++;
            Failures.Add($"{name}: {e.Message}");
            Console.WriteLine($"  FAIL  {name}\n        {e.Message}");
        }
    }

    public static void Eq<TV>(TV expected, TV actual, string? what = null)
    {
        if (!EqualityComparer<TV>.Default.Equals(expected, actual))
            throw new Exception($"{what ?? "value"}: expected <{expected}> but was <{actual}>");
    }

    public static void True(bool cond, string what)
    {
        if (!cond) throw new Exception($"Expected true: {what}");
    }

    public static void Throws<TEx>(Action a, string what) where TEx : Exception
    {
        try { a(); }
        catch (TEx) { return; }
        catch (Exception e) { throw new Exception($"{what}: expected {typeof(TEx).Name} but got {e.GetType().Name}"); }
        throw new Exception($"{what}: expected {typeof(TEx).Name} but nothing was thrown");
    }

    public static int Finish()
    {
        Console.WriteLine($"\n{_passed} passed, {_failed} failed");
        foreach (var f in Failures) Console.WriteLine($"  - {f}");
        return _failed == 0 ? 0 : 1;
    }
}
