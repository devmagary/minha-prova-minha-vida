# Script local de compilacao Android APK fora do OneDrive (sem espacos no caminho)
# Uso: powershell -ExecutionPolicy Bypass -File scripts/build-apk-local.ps1

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BuildRoot = "C:\mpmv-apk"
$OutApk = Join-Path $RepoRoot "trabalho\minha-prova-minha-vida.apk"

if (-not $env:JAVA_HOME) {
  $javaExe = (Get-Command java -ErrorAction SilentlyContinue).Source
  if ($javaExe) {
    $env:JAVA_HOME = Split-Path (Split-Path $javaExe -Parent) -Parent
  }
}
if (-not $env:ANDROID_HOME) {
  $defaultSdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
  if (Test-Path $defaultSdk) {
    $env:ANDROID_HOME = $defaultSdk
  }
}

if (-not $env:JAVA_HOME -or -not (Test-Path $env:JAVA_HOME)) {
  throw "JAVA_HOME nao encontrado. Instale JDK 17 ou 21."
}
if (-not $env:ANDROID_HOME -or -not (Test-Path $env:ANDROID_HOME)) {
  throw "ANDROID_HOME nao encontrado. Instale o Android SDK."
}

$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:EXPO_NO_TELEMETRY = "1"
$env:EXPO_PUBLIC_APP_URL = "https://minha-prova-minha-vida.vercel.app"
$env:NODE_ENV = "production"

Write-Host "[1/5] Sincronizando workspace limpo para $BuildRoot ..."
New-Item -ItemType Directory -Force -Path $BuildRoot | Out-Null
$rcArgs = @(
  $RepoRoot, $BuildRoot, "/MIR", "/NFL", "/NDL", "/NJH", "/NJS", "/NP",
  "/XD", "node_modules", ".git", ".next", ".turbo", ".expo", "trabalho", "services", "android", "ios"
)
& robocopy @rcArgs | Out-Null
if ($LASTEXITCODE -ge 8) {
  throw "Falha no robocopy (exit $LASTEXITCODE)"
}

Write-Host "[2/5] Instalando dependencias com pnpm em $BuildRoot ..."
Push-Location $BuildRoot
try {
  $pnpmBin = (Get-Command pnpm -ErrorAction SilentlyContinue).Source
  if (-not $pnpmBin) {
    $pnpmBin = Join-Path $RepoRoot "node_modules\.bin\pnpm.cmd"
  }
  & $pnpmBin install --frozen-lockfile --filter @mpmv/core --filter @mpmv/mobile
  if ($LASTEXITCODE -ne 0) { throw "pnpm install falhou." }

  Write-Host "[3/5] Gerando projeto nativo Android (expo prebuild) ..."
  Push-Location (Join-Path $BuildRoot "apps\mobile")
  try {
    & $pnpmBin exec expo prebuild --platform android --clean --non-interactive
    if ($LASTEXITCODE -ne 0) { throw "expo prebuild falhou." }

    # Configura local.properties com sdk.dir
    $sdkEscaped = $env:ANDROID_HOME.Replace("\", "\\")
    Set-Content -Path "android\local.properties" -Value "sdk.dir=$sdkEscaped" -Encoding ASCII

    Write-Host "[4/5] Compilando APK Release com Gradle (arm64-v8a) ..."
    Push-Location "android"
    try {
      & .\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --no-daemon
      if ($LASTEXITCODE -ne 0) { throw "gradlew assembleRelease falhou." }
    } finally {
      Pop-Location
    }

    $builtApk = Join-Path $BuildRoot "apps\mobile\android\app\build\outputs\apk\release\app-release.apk"
    if (-not (Test-Path $builtApk)) {
      throw "APK nao encontrado em $builtApk"
    }

    Write-Host "[5/5] Copiando APK para $OutApk ..."
    New-Item -ItemType Directory -Force -Path (Split-Path $OutApk -Parent) | Out-Null
    Copy-Item -Force $builtApk $OutApk
    $sizeMb = [Math]::Round((Get-Item $OutApk).Length / 1MB, 2)
    Write-Host "APK pronto: $OutApk ($sizeMb MB)"
  } finally {
    Pop-Location
  }
} finally {
  Pop-Location
}
