#!/usr/bin/env node
/**
 * Publica el manifiesto de la última versión de GeoTrack para que la app
 * muestre el aviso "Nueva actualización disponible" con el enlace del APK.
 *
 * El manifiesto es un JSON público guardado en Supabase Storage
 * (bucket `app-releases`, archivo `latest.json`). La app lo consulta al
 * abrirse y lo compara con su versión instalada.
 *
 * Uso:
 *   npm run release:publish                         # usa el último APK `preview` terminado en EAS
 *   npm run release:publish -- --notes "Incluye cámara principal y avisos de actualización"
 *   npm run release:publish -- --apk-url https://... --version 1.0.1 --notes "..."
 *   npm run release:publish -- --build <id-de-build-eas>
 *
 * Requiere .env.admin con SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (solo local).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUCKET = 'app-releases';
const FILE = 'latest.json';

function loadEnvFile(file) {
  try {
    const text = readFileSync(path.join(ROOT, file), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^["']|["']$/g, '');
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {
    // Archivo opcional.
  }
}

loadEnvFile('.env.admin.local');
loadEnvFile('.env.admin');

const baseUrl = process.env.SUPABASE_URL?.trim()?.replace(/\/+$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

if (!baseUrl || !serviceKey) {
  console.error(`
Faltan credenciales de administración.

1. Copia .env.admin.example como .env.admin
2. Rellena SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY
3. Vuelve a ejecutar: npm run release:publish
`);
  process.exit(1);
}

const args = process.argv.slice(2);
function arg(name) {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && index + 1 < args.length ? args[index + 1] : undefined;
}

const appJson = JSON.parse(readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const explicitVersion = arg('version');
const explicitVersionCode = arg('version-code');
let version = explicitVersion ?? appJson.expo?.version;
let versionCode = explicitVersionCode ? Number(explicitVersionCode) : undefined;
const notes = arg('notes');
let apkUrl = arg('apk-url');
let buildId = arg('build');

if (!apkUrl) {
  console.log('Buscando el último APK preview terminado en EAS...');
  const raw = execFileSync(
    'npx',
    [
      'eas-cli@latest',
      'build:list',
      '--platform',
      'android',
      '--status',
      'finished',
      '--limit',
      '10',
      '--json',
      '--non-interactive',
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env },
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const start = raw.indexOf('[');
  if (start === -1) {
    console.error('EAS no devolvió una lista de builds válida.');
    process.exit(1);
  }
  const builds = JSON.parse(raw.slice(start));
  const candidates = builds
    .filter(
      (build) =>
        build?.buildProfile === 'preview' &&
        String(build?.platform).toUpperCase() === 'ANDROID' &&
        typeof build?.artifacts?.buildUrl === 'string' &&
        build.artifacts.buildUrl.endsWith('.apk'),
    )
    .sort((a, b) => String(b.completedAt ?? b.createdAt).localeCompare(String(a.completedAt ?? a.createdAt)));

  const chosen = buildId
    ? candidates.find((build) => build.id === buildId)
    : candidates[0];

  if (!chosen) {
    console.error(
      buildId
        ? `No se encontró un APK preview terminado con id ${buildId}.`
        : 'No hay ningún APK preview terminado en EAS. Ejecuta antes: npm run build:android',
    );
    process.exit(1);
  }
  apkUrl = chosen.artifacts.buildUrl;
  buildId = chosen.id;
  if (!explicitVersion && typeof chosen.appVersion === 'string' && chosen.appVersion.trim()) {
    version = chosen.appVersion.trim();
  }
  if (!explicitVersionCode && chosen.appBuildVersion) {
    const parsedCode = Number.parseInt(String(chosen.appBuildVersion), 10);
    if (Number.isFinite(parsedCode) && parsedCode > 0) {
      versionCode = parsedCode;
    }
  }
}

if (!version) {
  console.error('No se pudo determinar la versión. Usa --version 1.2.0');
  process.exit(1);
}

const authHeaders = {
  Authorization: `Bearer ${serviceKey}`,
  apikey: serviceKey,
};

async function ensureBucket() {
  const listResponse = await fetch(`${baseUrl}/storage/v1/bucket`, { headers: authHeaders });
  if (listResponse.ok) {
    const buckets = await listResponse.json();
    if (Array.isArray(buckets) && buckets.some((bucket) => bucket.id === BUCKET)) return;
  }
  const createResponse = await fetch(`${baseUrl}/storage/v1/bucket`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: BUCKET,
      name: BUCKET,
      public: true,
      file_size_limit: 1048576,
      allowed_mime_types: ['application/json'],
    }),
  });
  if (!createResponse.ok) {
    const text = await createResponse.text();
    if (!/already exists/i.test(text)) {
      throw new Error(`No se pudo crear el bucket ${BUCKET}: ${text}`);
    }
  }
}

const manifest = {
  version,
  ...(Number.isFinite(versionCode) ? { versionCode } : {}),
  apkUrl,
  ...(notes ? { notes } : {}),
  publishedAt: new Date().toISOString(),
};

try {
  await ensureBucket();
  const uploadResponse = await fetch(`${baseUrl}/storage/v1/object/${BUCKET}/${FILE}`, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
      'cache-control': 'max-age=60',
      'x-upsert': 'true',
    },
    body: JSON.stringify(manifest, null, 2),
  });
  if (!uploadResponse.ok) {
    throw new Error(`Supabase respondió ${uploadResponse.status}: ${await uploadResponse.text()}`);
  }
  console.log('Manifiesto publicado:');
  console.log(JSON.stringify({ ...manifest, buildId }, null, 2));
  console.log(`URL pública: ${baseUrl}/storage/v1/object/public/${BUCKET}/${FILE}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
