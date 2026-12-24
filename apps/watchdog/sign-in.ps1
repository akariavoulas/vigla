param([switch]$Remove)
$ErrorActionPreference = 'Stop'

$startup = [Environment]::GetFolderPath('Startup', 'Create')
if (-not $startup) { throw 'Cannot locate the current user Startup folder.' }
$link = Join-Path $startup 'ViglaWatch.lnk'
$old = Join-Path $startup 'ViglaWatch.vbs'
if ($Remove) {
    foreach ($path in @($link, $old)) {
        if (Test-Path -LiteralPath $path -PathType Leaf) {
            Remove-Item -LiteralPath $path
        }
    }
    return
}

$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$entry = Join-Path $PSScriptRoot 'dist\index.js'
$launcher = Join-Path $PSScriptRoot 'start.js'
$node = (Get-Command node.exe -CommandType Application).Source
$hostPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
foreach ($path in @($entry, $launcher, $hostPath)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
        throw "Missing file: $path"
    }
}

# Use Windows Script Host explicitly. File associations can point to an editor
# and VBScript is an optional component on recent Windows installations.
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $hostPath
$shortcut.Arguments = '//B //NoLogo //E:JScript "{0}" "{1}" "{2}"' -f $launcher, $node, $entry
$shortcut.WorkingDirectory = $root
$shortcut.Save()
if (Test-Path -LiteralPath $old -PathType Leaf) { Remove-Item -LiteralPath $old }
