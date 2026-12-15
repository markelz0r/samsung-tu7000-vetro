#!/bin/sh
# Builds TvState and stages the exact Tizen 5.5 runtime files consumed by
# app/build.cjs. The two NuGet assemblies are dependencies of
# System.Reflection.Metadata 1.8.1; restore them before running this script.
set -eu
cd "$(dirname "$0")"

dotnet build TvState.csproj -c Release

output='bin/Release/netstandard2.0'
nuget="${NUGET_PACKAGES:-$HOME/.nuget/packages}"
target='t55'

mkdir -p "$target"
cp "$output/TvState.dll" "$target/TvState.dll"
cp "$nuget/system.reflection.metadata/1.8.1/lib/netstandard2.0/System.Reflection.Metadata.dll" "$target/System.Reflection.Metadata.dll"
cp "$nuget/system.collections.immutable/1.7.1/lib/netstandard2.0/System.Collections.Immutable.dll" "$target/System.Collections.Immutable.dll"

cat >"$target/TvState.runtimeconfig.json" <<'EOF'
{
  "runtimeOptions": {
    "tfm": "netcoreapp3.0",
    "framework": {
      "name": "Microsoft.NETCore.App",
      "version": "3.0.0"
    }
  }
}
EOF

printf 'staged Tizen 5.5 TvState files in %s\n' "$target"
