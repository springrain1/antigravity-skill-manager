$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$DistServer = Join-Path $RepoRoot "dist\server.mjs"
$DistHtml = Join-Path $RepoRoot "dist\app.html"

if (-not (Test-Path $DistServer) -or -not (Test-Path $DistHtml)) {
  Write-Error "Missing prebuilt artifacts (dist\server.mjs or dist\app.html). Run 'npm install; npm run build' first."
  exit 1
}

$TargetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\skill-manager"
$TargetAssets = Join-Path $TargetDir "assets"
$TargetDist = Join-Path $TargetDir "dist"

New-Item -ItemType Directory -Force -Path $TargetDir, $TargetAssets, $TargetDist | Out-Null

# Remove legacy dev-only files from plugin directory (keeps plugin_data/skill-manager intact)
foreach ($legacy in @(
  "node_modules", "lib", "ui", "scripts", "test",
  "server.mjs", "package.json", "package-lock.json",
  ".gitignore", "install.ps1", "install.sh"
)) {
  $p = Join-Path $TargetDir $legacy
  if (Test-Path $p) {
    Remove-Item -Recurse -Force $p
  }
}

Copy-Item -Path (Join-Path $RepoRoot "plugin.json") -Destination (Join-Path $TargetDir "plugin.json") -Force
Copy-Item -Path (Join-Path $RepoRoot "mcp_config.json") -Destination (Join-Path $TargetDir "mcp_config.json") -Force
Copy-Item -Path (Join-Path $RepoRoot "README.md") -Destination (Join-Path $TargetDir "README.md") -Force
Copy-Item -Path (Join-Path $RepoRoot "assets\logo.svg") -Destination (Join-Path $TargetAssets "logo.svg") -Force
Copy-Item -Path $DistServer -Destination (Join-Path $TargetDist "server.mjs") -Force
Copy-Item -Path $DistHtml -Destination (Join-Path $TargetDist "app.html") -Force

Write-Host "Installed zero-dependency plugin to: $TargetDir"

if ($env:ANTIGRAVITY_LS_ADDRESS -and $env:ANTIGRAVITY_CSRF_TOKEN) {
  try {
    $headers = @{
      "Content-Type" = "application/json"
      "x-codeium-csrf-token" = $env:ANTIGRAVITY_CSRF_TOKEN
    }
    Invoke-RestMethod `
      -Uri "http://$($env:ANTIGRAVITY_LS_ADDRESS)/exa.language_server_pb.LanguageServerService/RefreshMcpServers" `
      -Method Post `
      -Headers $headers `
      -Body '{"serverName":"skill-manager_manager"}' | Out-Null
    Write-Host "Triggered Antigravity MCP hot-reload (skill-manager_manager)."
  } catch {
    Write-Warning "Could not auto-reload MCP server (if Antigravity is running, restart skill-manager_manager in MCP Servers settings): $_"
  }
} else {
  Write-Host "Note: Antigravity auto-discovers new plugins. If upgrading an active session, restart skill-manager_manager in MCP Servers settings."
}
