#!/usr/bin/env node
/**
 * Crea (o actualiza) cuentas de la app en un proyecto Supabase.
 *
 * Uso:
 *   1. Copia .env.admin.example como .env.admin y rellena URL + service role key.
 *   2. Define RONDA_USERS con la lista de cuentas (JSON):
 *        RONDA_USERS='[{"username":"santiago.calvete","fullName":"Santiago Calvete","role":"supervisor","password":"..."},{"username":"papita0204","fullName":"Trabajador","role":"employee","password":"..."}]'
 *      También acepta "email" por compatibilidad; el login interno usa <username>@ronda.local.
 *      Opcional: TEST_PASSWORD como contraseña común si algún usuario no trae "password".
 *      Opcional: RONDA_DELETE_OTHER_USERS=1 elimina las cuentas de auth que no estén en la lista.
 *   3. Ejecuta `npm run setup:test-users`.
 *
 * La service role key NUNCA debe ir en .env.local ni en la app: solo la usa
 * este script local para hablar con la Admin API.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createClient } from '@supabase/supabase-js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

const url = process.env.SUPABASE_URL?.trim();
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

if (!url || !serviceKey) {
  console.error(`
Faltan credenciales de administración.

1. Copia .env.admin.example como .env.admin
2. Rellena SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY
   (Dashboard > Project Settings > API Keys > secret key)
3. Vuelve a ejecutar: npm run setup:test-users
`);
  process.exit(1);
}

const COMMON_PASSWORD =
  process.env.TEST_PASSWORD?.trim() ||
  process.env.TEST_USER_PASSWORD?.trim() ||
  '';

function slugifyUsername(value) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._-]/g, '');
}

function parseUsers() {
  const raw = process.env.RONDA_USERS?.trim();
  if (!raw) {
    console.error(`
Falta la lista de cuentas. Define RONDA_USERS con un JSON, por ejemplo:

RONDA_USERS='[{"username":"santiago.calvete","fullName":"Santiago Calvete","role":"supervisor","password":"..."},{"username":"papita0204","fullName":"Trabajador","role":"employee","password":"..."}]' npm run setup:test-users

No se crean cuentas por defecto para evitar usuarios de más.
`);
    process.exit(1);
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('lista vacía');
    return parsed.map((user) => {
      const rawEmail = String(user.email ?? '').trim().toLowerCase();
      const rawUsername = String(user.username ?? '')
        .trim()
        .normalize('NFC')
        .toLowerCase()
        .replace(/^@+/, '');
      const username = rawUsername || rawEmail.split('@')[0] || '';
      const slug = slugifyUsername(username);
      const email = rawEmail.includes('@') ? rawEmail : `${slug}@ronda.local`;
      return {
        username,
        slug,
        email,
        fullName: String(user.fullName ?? user.name ?? '').trim(),
        role: user.role === 'supervisor' ? 'supervisor' : 'employee',
        password: String(user.password ?? COMMON_PASSWORD ?? ''),
      };
    });
  } catch (error) {
    console.error(`RONDA_USERS no es un JSON válido: ${error.message}`);
    process.exit(1);
  }
}

const USERS = parseUsers();
for (const user of USERS) {
  if (
    !user.email ||
    !/^[a-z0-9áéíóúüñ][a-z0-9áéíóúüñ._-]{2,29}$/.test(user.username) ||
    !/^[a-z0-9][a-z0-9._-]{2,29}$/.test(user.slug)
  ) {
    console.error(`Usuario no válido: ${JSON.stringify(user.username)} (minúsculas, números, punto, guion, guion bajo o tilde/ñ; 3 a 30 caracteres).`);
    process.exit(1);
  }
  if (!user.password || user.password.length < 6) {
    console.error(`La contraseña de ${user.username} falta o es demasiado corta (mínimo 6).`);
    process.exit(1);
  }
}

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function listAllAuthUsers() {
  const all = [];
  const perPage = 200;
  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    all.push(...data.users);
    if (data.users.length < perPage) break;
  }
  return all;
}

async function ensureUser(user, existingByEmail) {
  const existing = existingByEmail.get(user.email);

  if (existing) {
    const { data, error } = await supabase.auth.admin.updateUserById(existing.id, {
      password: user.password,
      email_confirm: true,
      user_metadata: { full_name: user.fullName, username: user.username },
    });
    if (error) throw error;
    return { user: data.user, created: false };
  }

  const { data, error } = await supabase.auth.admin.createUser({
    email: user.email,
    password: user.password,
    email_confirm: true,
    user_metadata: { full_name: user.fullName, username: user.username },
  });
  if (error) throw error;
  if (data.user?.email) {
    existingByEmail.set(data.user.email.toLowerCase(), data.user);
  }
  return { user: data.user, created: true };
}

async function removeStorageFolder(userId) {
  for (let page = 0; page < 100; page += 1) {
    const { data: files } = await supabase.storage
      .from('checkin-photos')
      .list(userId, { limit: 100, offset: 0 });
    const valid = (files ?? []).filter((file) => file.id);
    if (valid.length === 0) break;
    await supabase.storage
      .from('checkin-photos')
      .remove(valid.map((file) => `${userId}/${file.name}`));
    if (valid.length < 100) break;
  }
}

async function deleteOtherUsers(keepIds) {
  const all = await listAllAuthUsers();
  const removed = [];
  for (const authUser of all) {
    if (!authUser.email || keepIds.has(authUser.id)) continue;
    await removeStorageFolder(authUser.id);
    const { error } = await supabase.auth.admin.deleteUser(authUser.id);
    if (error) throw error;
    removed.push(authUser.email);
  }
  return removed;
}

async function main() {
  console.log(`\nProyecto: ${url}`);

  // Compatibilidad con proyectos que aún no han vuelto a ejecutar schema.sql:
  // el trigger antiguo exige un site_id en el perfil. Con el esquema nuevo
  // este valor se ignora y el envío guarda solo las coordenadas reales.
  const { data: legacySites } = await supabase.from('sites').select('id').limit(1);
  const legacySiteId = legacySites?.[0]?.id ?? null;

  const existingUsers = await listAllAuthUsers();
  const existingByEmail = new Map(
    existingUsers
      .filter((item) => item.email)
      .map((item) => [item.email.toLowerCase(), item]),
  );

  const results = [];
  const keepIds = new Set();
  for (const user of USERS) {
    const { user: authUser, created } = await ensureUser(user, existingByEmail);
    if (!authUser) throw new Error(`No se pudo crear ${user.email}`);
    keepIds.add(authUser.id);

    // El trigger handle_new_user crea el perfil; aquí se corrige rol y nombre.
    const baseProfile = {
      id: authUser.id,
      full_name: user.fullName || user.username,
      email: user.email,
      role: user.role,
      site_id: legacySiteId,
    };
    let { error: profileError } = await supabase.from('profiles').upsert(
      { ...baseProfile, username: user.username },
      { onConflict: 'id' },
    );
    if (
      profileError &&
      /username/i.test(profileError.message) &&
      /column|schema/i.test(profileError.message)
    ) {
      // Proyecto con schema.sql anterior: aún no existe profiles.username.
      ({ error: profileError } = await supabase.from('profiles').upsert(baseProfile, {
        onConflict: 'id',
      }));
    }
    if (profileError) throw profileError;

    results.push({
      email: user.email,
      username: user.username,
      firstName: user.fullName || user.username,
      role: user.role,
      status: created ? 'creada' : 'actualizada',
    });
  }

  console.log('\nCuentas listas:\n');
  for (const row of results) {
    console.log(
      `  ${row.username.padEnd(22)} ${row.role.padEnd(11)} ${row.firstName} (${row.status})`,
    );
  }
  console.log('\n  Cada cuenta conserva la contraseña indicada al crearla.');

  if (process.env.RONDA_DELETE_OTHER_USERS === '1') {
    const removed = await deleteOtherUsers(keepIds);
    console.log(
      removed.length > 0
        ? `\nCuentas eliminadas (no estaban en la lista): ${removed.join(', ')}`
        : '\nNo había otras cuentas para eliminar.',
    );
  }
  console.log('');
}

main().catch((error) => {
  console.error('\nError:', error.message ?? error);
  process.exit(1);
});
