#!/usr/bin/env node
/**
 * Publicación Android completa en un solo comando:
 *   1. Aplica el esquema de Supabase (db:push) para que la base esté al día.
 *   2. Compila el APK `preview` en EAS (incluye expo-updates para futuras OTA).
 *   3. Publica el manifiesto público de versión (aviso "Nueva actualización").
 *
 * Uso:
 *   npm run release:android
 *   npm run release:android -- --notes "Qué incluye esta versión"
 *
 * Requiere .env.admin con SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY y
 * SUPABASE_ACCESS_TOKEN, y la sesión de EAS iniciada (`npx eas-cli@latest login`).
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const notesIndex = args.indexOf('--notes');
const notes = notesIndex !== -1 ? args[notesIndex + 1] : undefined;

function run(command, commandArgs, { env = {}, shell = false, label } = {}) {
  console.log(`\n▸ ${label}`);
  execFileSync(command, commandArgs, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...env },
    shell,
  });
}

try {
  run(process.execPath, ['scripts/db-push.mjs'], {
    label: '1/3 · Aplicando esquema de Supabase (db:push)',
  });

  run(
    'npx',
    [
      'eas-cli@latest',
      'build',
      '--profile',
      'preview',
      '--platform',
      'android',
      '--non-interactive',
    ],
    {
      env: { EAS_NO_VCS: '1' },
      shell: process.platform === 'win32',
      label: '2/3 · Compilando APK preview en EAS (puede tardar ~15 min)',
    },
  );

  run(
    process.execPath,
    ['scripts/publish-release.mjs', ...(notes ? ['--notes', notes] : [])],
    { label: '3/3 · Publicando manifiesto de actualización' },
  );

  console.log('\nListo: esquema aplicado, APK compilado y aviso de actualización publicado.');
} catch {
  console.error(
    '\nLa publicación se detuvo. Revisa el error anterior; puedes repetir `npm run release:android` cuando lo corrijas.',
  );
  process.exit(1);
}
