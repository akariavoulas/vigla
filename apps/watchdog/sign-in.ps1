$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$script = Join-Path $PSScriptRoot 'dist\index.js'
$node = (Get-Command node.exe).Source
$startup = [Environment]::GetFolderPath('Startup')
$launcher = Join-Path $startup 'ViglaWatch.vbs'
@"
Set w = CreateObject("WScript.Shell")
w.CurrentDirectory = "$root"
w.Run """$node"" ""$script""", 0, False
"@ | Set-Content -LiteralPath $launcher -Encoding Unicode
