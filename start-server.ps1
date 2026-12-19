param(
    [int]$Port = 8080,
    [switch]$NoBrowser,
    [switch]$Rebuild
)

$ErrorActionPreference = "Stop"
$SiteRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $SiteRoot

if ($Rebuild) {
    Write-Host "[Codex] Rebuilding offline JS bundles via scripts/build_site.py..." -ForegroundColor Yellow
    python "$SiteRoot\scripts\build_site.py"
}

$Url = "http://localhost:$Port/"
Write-Host "========================================================================" -ForegroundColor DarkYellow
Write-Host " THE CODEX OF THE ERDTREE & LAND OF SHADOW — LOCAL ARCHIVE SERVER" -ForegroundColor Yellow
Write-Host "========================================================================" -ForegroundColor DarkYellow
Write-Host " Serving Root : $SiteRoot"
Write-Host " Local URL    : $Url"
Write-Host " Direct File  : file:///R:/EldenRing/index.html (100% offline compatible)"
Write-Host " Press Ctrl+C to stop the server." -ForegroundColor Gray
Write-Host "========================================================================" -ForegroundColor DarkYellow

if (-not $NoBrowser) {
    Start-Job -ScriptBlock {
        param($TargetUrl)
        Start-Sleep -Milliseconds 650
        Start-Process $TargetUrl
    } -ArgumentList $Url | Out-Null
}

# Prefer Python's fast multi-threaded http.server if available, else fall back to PowerShell HttpListener
$PythonCmd = Get-Command python -ErrorAction SilentlyContinue
if ($PythonCmd) {
    & python -m http.server $Port --bind 127.0.0.1 --directory $SiteRoot
} else {
    $Listener = New-Object System.Net.HttpListener
    $Listener.Prefixes.Add("http://localhost:$Port/")
    $Listener.Prefixes.Add("http://127.0.0.1:$Port/")
    $Listener.Start()

    $MimeTypes = @{
        ".html" = "text/html; charset=utf-8"
        ".css"  = "text/css; charset=utf-8"
        ".js"   = "application/javascript; charset=utf-8"
        ".json" = "application/json; charset=utf-8"
        ".svg"  = "image/svg+xml"
        ".png"  = "image/png"
        ".ico"  = "image/x-icon"
    }

    try {
        while ($Listener.IsListening) {
            $Context = $Listener.GetContext()
            $RelPath = $Context.Request.Url.LocalPath.TrimStart('/')
            if ([string]::IsNullOrWhiteSpace($RelPath)) { $RelPath = "index.html" }
            $FilePath = Join-Path $SiteRoot ($RelPath -replace '/', '\')

            if ((Test-Path $FilePath) -and -not (Get-Item $FilePath).PSIsContainer) {
                $Ext = [System.IO.Path]::GetExtension($FilePath).ToLowerInvariant()
                $Context.Response.ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
                $Bytes = [System.IO.File]::ReadAllBytes($FilePath)
                $Context.Response.ContentLength64 = $Bytes.Length
                $Context.Response.StatusCode = 200
                $Context.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
            } else {
                $Context.Response.StatusCode = 404
            }
            $Context.Response.OutputStream.Close()
        }
    } finally {
        $Listener.Stop()
    }
}
