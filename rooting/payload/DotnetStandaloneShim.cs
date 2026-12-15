using System;
using System.IO;
using System.Reflection;
internal static class DotnetStandaloneShim
{
    // Tizen 5.5 --standalone invokes managed Main with an empty argument array
    // (the host's composite command line is not split into managed arguments).
    private static int Main()
    {
        // The entry assembly is loaded, but its other types have not been resolved yet.
        var type = Assembly.GetEntryAssembly().GetType("SamsungTvRemoteInputAgent");
        return (int)type.GetMethod("Main", BindingFlags.Public | BindingFlags.Static)
            .Invoke(null, new object[] { Environment.GetCommandLineArgs() });
    }
}
