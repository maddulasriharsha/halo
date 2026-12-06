# Run by the installer's licence page: activates the key with the key server and saves the licence Halo will use.
# Prints one line: OK, ERR:<reason for the person installing>, or NET (no connection).
param([string]$Key, [string]$Server, [string]$Out, [string]$Ver)
$ErrorActionPreference = 'Stop'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  # The same computer ID Halo uses: a hash of Windows' own machine ID
  $guid = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid
  $sha = [Security.Cryptography.SHA256]::Create()
  $id = ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes('halo:' + $guid.ToLower()))) -replace '-', '').ToLower().Substring(0, 32)
  $body = @{ key = $Key; device = $id; name = $env:COMPUTERNAME; os = 'win'; version = $Ver } | ConvertTo-Json -Compress
  $r = Invoke-RestMethod -Uri ($Server + '/api/activate') -Method Post -Body $body -ContentType 'application/json' -TimeoutSec 25
  if ($r.ok) {
    New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null
    $json = @{ licence = $r.licence; seen = [long]([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) } | ConvertTo-Json -Compress
    [IO.File]::WriteAllText($Out, $json, (New-Object Text.UTF8Encoding $false))
    'OK'
  } else {
    'ERR:' + ($r.error -replace [char]0x2019, "'")
  }
} catch {
  'NET'
}
