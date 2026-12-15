#!/bin/sh
# Builds the dock and copies the files the Vetro package needs into app/native/dock/.
# The images come straight from dock/res when the package is built (app/build.cjs).
# Tizen 5.5 has Microsoft.NETCore.App 3.0; newer hosts also roll forward from it.
set -e
cd "$(dirname "$0")"
framework=${TARGET_FRAMEWORK:-netcoreapp3.0}
dotnet build -c Release Launcher.csproj -p:TargetFramework="$framework"
output="bin/Release/$framework"
cp "$output/tvlauncher-dotnet.dll" "$output/tvlauncher-dotnet.runtimeconfig.json" ../app/native/dock/
if [ -f "$output/tvlauncher-dotnet.deps.json" ]; then
    cp "$output/tvlauncher-dotnet.deps.json" ../app/native/dock/
fi
echo "copied $framework build to app/native/dock/"
