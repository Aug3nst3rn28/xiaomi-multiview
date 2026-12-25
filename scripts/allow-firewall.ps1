# Lets cameras on the local network answer the Multiview engine.
#
# Adds one inbound rule: UDP only, this engine only, senders on the same network only.
# Undo:  allow-firewall.ps1 -Remove

param([switch]$Remove, [switch]$Public)

$ErrorActionPreference = 'Stop'
$name = 'Multiview cameras'
$engine = Join-Path (Split-Path $PSScriptRoot) 'engine\multiview-engine.exe'

$me = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    # The rule covers private networks. Many home Wi-Fi networks are set to Public in Windows.
    $isPublic = Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq 'Public' }
    if ($isPublic -and -not $Remove) {
        Write-Host "Windows treats this network as Public: $($isPublic.Name -join ', ')"
        Write-Host 'The rule can cover Public networks too. It still accepts only devices on the same network.'
        $Public = (Read-Host 'Cover Public networks? (y/n)') -match '^[Yy]'
    }

    $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    if ($Remove) { $arguments += ' -Remove' }
    if ($Public) { $arguments += ' -Public' }
    try {
        $process = Start-Process powershell.exe -Verb RunAs -ArgumentList $arguments -Wait -PassThru
    } catch {
        Write-Host 'No administrator approval, so nothing was changed.'
        exit 1
    }
    if ($process.ExitCode -ne 0) { Write-Host 'The rule could not be changed.'; exit 1 }
    if ($Remove) { Write-Host 'The rule is gone.' } else { Write-Host 'Done. Go back to Multiview and choose Try again.' }
    exit 0
}

Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
if ($Remove) { exit 0 }

# "Cancel" on the first Windows question leaves a block rule, and block beats allow.
Get-NetFirewallApplicationFilter -Program $engine -ErrorAction SilentlyContinue |
    Get-NetFirewallRule |
    Where-Object { $_.Action -eq 'Block' -and $_.Direction -eq 'Inbound' } |
    Remove-NetFirewallRule

$profiles = if ($Public) { 'Private', 'Domain', 'Public' } else { 'Private', 'Domain' }
New-NetFirewallRule -DisplayName $name -Direction Inbound -Action Allow -Program $engine `
    -Protocol UDP -RemoteAddress LocalSubnet -Profile $profiles | Out-Null
exit 0
