# Explorer context menu entry point.
# Kept pure ASCII on purpose: Windows PowerShell 5.1 decodes BOM-less .ps1
# files with the ANSI code page, so non-ASCII text would be mojibake.
#
# Receives every selected item (files and/or folders) as positional arguments.
# Resolution rules:
#   - exactly one selected item and it is a folder -> that folder becomes the workspace;
#   - otherwise -> the parent of the first selected item becomes the workspace, and every
#     selected item inside it (folders included) is handed over as a session reference.
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Targets)

$ErrorActionPreference = 'SilentlyContinue'

# Normalise one raw argument: the shell may hand over a quoted path or a trailing separator.
function Normalize-Target([string]$value) {
    if ($null -eq $value) { return $null }
    $path = $value.Trim().Trim('"')
    if (-not $path) { return $path }
    $path = $path.TrimEnd('\', '/')
    # TrimEnd strips the separator off a drive root ("C:\" -> "C:"); put it back.
    if ($path -match '^[A-Za-z]:$') { $path = $path + '\' }
    return $path
}

# Keep only existing selections, in the order they were passed in.
$items = New-Object System.Collections.ArrayList
if ($null -ne $Targets) {
    foreach ($raw in $Targets) {
        $path = Normalize-Target $raw
        if (-not $path) { continue }
        if ([System.IO.Directory]::Exists($path)) {
            [void]$items.Add([pscustomobject]@{ path = $path; isDir = $true })
        }
        elseif ([System.IO.File]::Exists($path)) {
            [void]$items.Add([pscustomobject]@{ path = $path; isDir = $false })
        }
    }
}
if ($items.Count -eq 0) { exit 0 }

$folder = $null
$files = @()

if ($items.Count -eq 1 -and $items[0].isDir) {
    # A single selected folder opens itself as the workspace, with no reference.
    $folder = $items[0].path
}
else {
    # Multiple selections (or a single file): open the parent of the first item.
    $first = $items[0].path.TrimEnd('\', '/')
    if ($first -match '^[A-Za-z]:$') {
        # First item is a drive root, which has no parent folder to open.
        exit 0
    }
    $folder = [System.IO.Path]::GetDirectoryName($first)
    if (-not $folder) { exit 0 }
    $prefix = $folder.TrimEnd('\', '/') + '\'
    foreach ($item in $items) {
        # Only items strictly inside the workspace can be referenced by the new session.
        if ($item.path.Length -gt $folder.Length -and
            $item.path.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
            $files += $item.path
        }
    }
}

if (-not $folder) { exit 0 }

$root = Join-Path $env:USERPROFILE '.dsh\dsh-explorer-open'
if (-not [System.IO.Directory]::Exists($root)) { [void][System.IO.Directory]::CreateDirectory($root) }

$token = [guid]::NewGuid().ToString('N')
$payload = [ordered]@{
    folder = $folder
    token  = $token
    at     = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
}
if ($files.Count -gt 0) { $payload.files = @($files) }

# Write to a unique temp file and rename, so the page never reads half a JSON.
$json = $payload | ConvertTo-Json -Compress
$temp = Join-Path $root ("pending.$token.tmp")
$final = Join-Path $root 'pending.json'
[System.IO.File]::WriteAllText($temp, $json, [System.Text.UTF8Encoding]::new($false))
Move-Item -LiteralPath $temp -Destination $final -Force

# Find the DeepSeek Harness executable: the plugin writes config.json with the
# real path, then an environment variable, then a few well-known install spots.
$exe = $null
$config = Join-Path $root 'config.json'
if ([System.IO.File]::Exists($config)) {
    try { $exe = (Get-Content -LiteralPath $config -Raw | ConvertFrom-Json).exe } catch { $exe = $null }
}
if (-not $exe -and $env:DSH_EXPLORER_OPEN_EXE) { $exe = $env:DSH_EXPLORER_OPEN_EXE }

if (-not ($exe -and [System.IO.File]::Exists($exe))) {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\DeepSeek Harness.exe'),
        (Join-Path $env:ProgramFiles 'DeepSeek Harness\DeepSeek Harness.exe'),
        'D:\DeepSeek Harness\DeepSeek Harness.exe'
    )
    foreach ($candidate in $candidates) {
        if ($candidate -and [System.IO.File]::Exists($candidate)) { $exe = $candidate; break }
    }
}

if ($exe -and [System.IO.File]::Exists($exe)) { Start-Process -FilePath $exe }
