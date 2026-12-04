# Script local de compilacao Android APK fora do OneDrive (sem espacos no caminho)
# Uso: powershell -ExecutionPolicy Bypass -File scripts/build-apk-local.ps1

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BuildRoot = "C:\m"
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
$env:CI = "true"
$env:COREPACK_ENABLE_DOWNLOAD_PROMPT = "0"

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

Write-Host "[2/5] Instalando dependencias (hoisted para evitar limite de 260 chars do Windows) em $BuildRoot ..."
Push-Location $BuildRoot
try {
  # Em C:\mpmv-apk instalamos apenas core+mobile, entao hoisted elimina caminhos longos do .pnpm no CMake/Gradle
  Set-Content -Path (Join-Path $BuildRoot ".npmrc") -Value "node-linker=hoisted`nstrict-peer-dependencies=false" -Encoding ASCII
  foreach ($nm in @(
    (Join-Path $BuildRoot "node_modules"),
    (Join-Path $BuildRoot "apps\mobile\node_modules"),
    (Join-Path $BuildRoot "packages\core\node_modules")
  )) {
    if (Test-Path (Join-Path $nm ".pnpm")) {
      Remove-Item -Recurse -Force $nm
    }
  }
  if (Test-Path (Join-Path $BuildRoot "apps\mobile\node_modules\.bin")) {
    Remove-Item -Recurse -Force (Join-Path $BuildRoot "apps\mobile\node_modules")
  }
  $pnpmBin = Join-Path $RepoRoot "node_modules\.bin\pnpm.cmd"
  & $pnpmBin install --frozen-lockfile --reporter=append-only --filter @mpmv/core --filter @mpmv/mobile
  if ($LASTEXITCODE -ne 0) { throw "pnpm install falhou." }

  Write-Host "[3/5] Verificando projeto nativo Android (expo prebuild) ..."
  Push-Location (Join-Path $BuildRoot "apps\mobile")
  try {
    if (-not (Test-Path "android\gradlew.bat")) {
      $expoCli = Join-Path $BuildRoot "node_modules\expo\bin\cli"
      & node $expoCli prebuild --platform android --clean
      if ($LASTEXITCODE -ne 0) { throw "expo prebuild falhou." }
    } else {
      Write-Host "Projeto android/ ja existe em C:\m — reutilizando cache nativo CMake/Gradle!"
    }

    # Configura local.properties com sdk.dir e encurta .cxx para C:/m/c (evita MAX_PATH 260 do Ninja no Windows)
    $sdkEscaped = $env:ANDROID_HOME.Replace("\", "\\")
    Set-Content -Path "android\local.properties" -Value "sdk.dir=$sdkEscaped" -Encoding ASCII
    $appGradle = Join-Path (Get-Location) "android\app\build.gradle"
    $gradleContent = Get-Content -Raw $appGradle
    if ($gradleContent -notmatch "buildStagingDirectory") {
      $gradleContent = $gradleContent -replace "android\s*\{", "android {`n    externalNativeBuild { cmake { buildStagingDirectory file('C:/m/c') } }"
      [System.IO.File]::WriteAllText($appGradle, $gradleContent, (New-Object System.Text.UTF8Encoding $false))
    }

    Write-Host "[4/5] Compilando APK Release com Gradle (arm64-v8a,x86_64) ..."
    Push-Location "android"
    try {
      & .\gradlew.bat :app:assembleRelease "-PreactNativeArchitectures=arm64-v8a,x86_64" --no-daemon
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
