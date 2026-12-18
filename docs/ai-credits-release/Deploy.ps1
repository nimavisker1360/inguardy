# Run only after explicit production approval. Never source the workstation environment on the server.
[CmdletBinding()]
param([switch]$ProductionApproved)
$ErrorActionPreference = 'Stop'
if (-not $ProductionApproved) { throw 'Production approval is required.' }
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$package = Join-Path $root '.runtime/credits-1214/ai-credits-20261214-r1.tgz'
$sha = 'a12291f1d326795a893af8edd63e515536cc19fe516d0edba11bafc97baa244e'
if ((Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash -ne $sha) { throw 'Package checksum mismatch' }
$remote = 'root@173.249.22.152'
$path = '/opt/tradivix/ai-credits-20261214-r1'
$options = @('-i', "$HOME/.ssh/id_ed25519", '-o', 'StrictHostKeyChecking=yes', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=12')
function Invoke-InguardyReleaseCommand([string]$Command) {
    ssh.exe @options $remote $Command
    if ($LASTEXITCODE -ne 0) { throw "Release halted. Check $path/private on the server." }
}
Invoke-InguardyReleaseCommand "set -eu; umask 077; mkdir -m 0700 '$path'"
scp.exe @options $package "${remote}:$path/release.tgz"
if ($LASTEXITCODE -ne 0) { throw 'Upload failed' }
Invoke-InguardyReleaseCommand "set -eu; umask 077; cd '$path'; echo '$sha  release.tgz' | sha256sum -c -; tar --no-same-owner -xzf release.tgz; bash setup.sh"
Invoke-InguardyReleaseCommand "cd '$path' && bash stage.sh"
Invoke-InguardyReleaseCommand "cd '$path' && bash activate.sh && test -f private/active && tail -n 8 private/activation.log"
