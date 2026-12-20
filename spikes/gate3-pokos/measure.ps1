# Proves in fresh processes and samples the OS peak counters, as gate 3 asks.
# Build first: cargo build --release. Proofs of the public test seed go to -Work.
param(
    [int]$Runs = 3,
    [string]$Work = (Join-Path $env:TOOLS_DIR 'tmp\gate3')
)
$ErrorActionPreference = 'Stop'
. (Join-Path $env:TOOLS_DIR 'env.ps1')
$exe = Join-Path $PSScriptRoot 'target\release\gate3-pokos.exe'
New-Item -ItemType Directory -Force $Work | Out-Null
$env:GATE3_HOLD_MS = '1500'

foreach ($run in 1..$Runs) {
    $os = Get-CimInstance Win32_OperatingSystem
    "run $run ($(Get-Date -Format o)): free physical {0:N2} GiB, free commit {1:N2} GiB before proving" -f
        ($os.FreePhysicalMemory / 1MB), ($os.FreeVirtualMemory / 1MB)

    $log = Join-Path $Work "prove-$run.log"
    $process = Start-Process $exe -ArgumentList 'prove', "`"$Work\proof-$run.bin`"" -NoNewWindow -PassThru `
        -RedirectStandardOutput $log -RedirectStandardError "$log.err"
    $null = $process.Handle   # keeps ExitCode readable after exit
    [long]$workingSet = 0
    [long]$paged = 0
    while (-not $process.HasExited) {
        $sample = Get-Process -Id $process.Id -ErrorAction SilentlyContinue
        if ($sample) {
            $workingSet = [math]::Max($workingSet, $sample.PeakWorkingSet64)
            $paged = [math]::Max($paged, $sample.PeakPagedMemorySize64)
        }
        Start-Sleep -Milliseconds 100
    }
    Get-Content $log, "$log.err"
    "sampled PeakWorkingSet64 {0:N3} GiB, PeakPagedMemorySize64 {1:N3} GiB, exit code {2}" -f
        ($workingSet / 1GB), ($paged / 1GB), $process.ExitCode
}
