# Field Atlas installer for DSH (DeepSeek Harness).
#
#   .\install.ps1                  # recommended: install a real profile bundle (needs pnpm)
#   .\install.ps1 -Native          # explicit spelling of the same bundle installation
#   .\install.ps1 -Overlay         # development only: write a --patch overlay
#   .\install.ps1 -Overlay -Install # development only: also append the overlay entry
#
# Desktop is managed by Electron. For -Profile desktop, use the app's
# 插件 -> 添加插件 -> 安装第三方插件 flow instead of this script.
# DSH resolves plugin modules as ESM specifiers, so on Windows an overlay entry
# must be a file:/// URL. A bare C:\ path fails with ERR_UNSUPPORTED_ESM_URL_SCHEME.
# The native path avoids that: package.json declares dsh.bundle.patch, so the
# profile records dsh-field-atlas in dsh.profile.bundles and loads it by name.

param(
    [switch]$Native,
    [switch]$Overlay,
    [switch]$Install,
    [string]$Profile = 'web'
)

$ErrorActionPreference = 'Stop'

$entry = Join-Path $PSScriptRoot 'src\index.ts'
if (-not (Test-Path $entry)) { throw "plugin entry not found: $entry" }

$uri = ([Uri](Resolve-Path $entry).Path).AbsoluteUri

$dshHome = if ($env:DSH_HOME -and (Test-Path $env:DSH_HOME)) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
$profileDir = Join-Path $dshHome "profiles\$Profile"
if (-not (Test-Path $profileDir)) { throw "DSH profile not found: $profileDir (run 'dsh --profile $Profile --help' once to create it)" }

if (-not $Overlay -and -not $Install) {
    if ($Profile -eq 'desktop') {
        throw "The desktop profile is managed by Electron. Open 插件 -> 添加插件 -> 安装第三方插件 and select: $PSScriptRoot"
    }
    $libEntry = Join-Path $PSScriptRoot 'lib\src\index.js'
    if (-not (Test-Path $libEntry)) { throw "compiled entry not found: $libEntry (developers: run npm install --ignore-scripts; npm run build)" }
    $pnpm = Get-Command pnpm -ErrorAction SilentlyContinue
    if (-not $pnpm) {
        throw "pnpm is required for a real bundle installation. Run npm install -g --allow-scripts=pnpm pnpm@latest, or explicitly choose -Overlay for development."
    }
    Write-Host "installing $PSScriptRoot into profile '$Profile' as a bundle ..."
    & dsh plugin --profile $Profile add $PSScriptRoot
    if ($LASTEXITCODE -ne 0) {
        throw "dsh plugin add failed (exit $LASTEXITCODE). No overlay was written; fix the reported installation error and retry."
    }
    Write-Host "installed as a profile bundle; boot with:  dsh --profile $Profile"
    exit 0
}

$patchPath = Join-Path $profileDir 'field-atlas.patch.yml'
$yaml = @"
- insert:
    - id: field-atlas
      name: '$uri'
      config: {}
"@
[IO.File]::WriteAllText($patchPath, $yaml, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "patch written: $patchPath"
Write-Host "boot with:  dsh --patch `"$patchPath`" --profile $Profile"

if ($Install) {
    $target = Join-Path $profileDir 'cordis.patch.yml'
    $existing = if (Test-Path $target) { [IO.File]::ReadAllText($target) } else { "[]`n" }
    if ($existing -match 'field-atlas') {
        Write-Host "cordis.patch.yml already mentions field-atlas; left unchanged."
    } else {
        $base = $existing.Trim()
        if ($base -eq '[]' -or $base.Length -eq 0) {
            [IO.File]::WriteAllText($target, $yaml, (New-Object System.Text.UTF8Encoding($false)))
        } else {
            [IO.File]::AppendAllText($target, "`n$yaml", (New-Object System.Text.UTF8Encoding($false)))
        }
        Write-Host "installed into: $target"
        Write-Host "boot with:  dsh --profile $Profile"
    }
}
