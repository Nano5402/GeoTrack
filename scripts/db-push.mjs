#!/usr/bin/env node
/**
 * Aplica el esquema de Supabase (supabase/schema.sql) sin abrir el SQL Editor.
 *
 * Usa la Management API de Supabase con un Personal Access Token (PAT):
 *   1. Crea un token en https://supabase.com/dashboard/account/tokens
 *   2. Añádelo a .env.admin (ignorado por git):
 *        SUPABASE_ACCESS_TOKEN=sbp_xxxxxxxxxxxxxxxxxxxx
 *   3. Ejecuta `npm run db:push`
 *
 * Uso:
 *   npm run db:push                       # aplica supabase/schema.sql y verifica
 *   npm run db:push -- --file supabase/otro.sql
 *   npm run db:push -- --verify           # solo verifica, sin aplicar nada
 *
 * El script es idempotente: puedes ejecutarlo en cada actualización.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_URL = 'https://api.supabase.com';
const DEFAULT_SQL = 'supabase/schema.sql';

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

const args = process.argv.slice(2);
function arg(name) {
  const index = args.indexOf(`--${name}`);
  return index !== -1 && index + 1 < args.length ? args[index + 1] : undefined;
}
const flag = (name) => args.includes(`--${name}`);

const supabaseUrl = process.env.SUPABASE_URL?.trim()?.replace(/\/+$/, '');
const token = (process.env.SUPABASE_ACCESS_TOKEN ?? process.env.SUPABASE_PAT)?.trim();
const projectRef =
  process.env.SUPABASE_PROJECT_REF?.trim() ||
  (supabaseUrl ? new URL(supabaseUrl).hostname.split('.')[0] : '');

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

if (!token) {
  fail(`Falta SUPABASE_ACCESS_TOKEN en .env.admin.

1. Entra en https://supabase.com/dashboard/account/tokens
2. Genera un Personal Access Token (por ejemplo "ronda-local").
3. Añade esta línea a .env.admin:
     SUPABASE_ACCESS_TOKEN=sbp_xxxxxxxxxxxxxxxxxxxx
4. Vuelve a ejecutar: npm run db:push`);
}

if (!projectRef) {
  fail('Falta SUPABASE_URL en .env.admin (o define SUPABASE_PROJECT_REF).');
}

async function runSql(query, { readOnly = false } = {}) {
  let response;
  try {
    response = await fetch(`${API_URL}/v1/projects/${projectRef}/database/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, read_only: readOnly }),
    });
  } catch (error) {
    throw new Error(
      `No se pudo conectar con la API de Supabase: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  const text = await response.text();
  if (!response.ok) {
    let detail = text;
    try {
      const parsed = JSON.parse(text);
      detail = parsed.message || parsed.error || text;
    } catch {
      // Respuesta no JSON.
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `Supabase rechazó el token (${response.status}). Revisa SUPABASE_ACCESS_TOKEN en .env.admin.\nDetalle: ${detail}`,
      );
    }
    throw new Error(`Error de Supabase (${response.status}): ${detail}`);
  }

  if (!text) return [];
  try {
    const data = JSON.parse(text);
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.result)) return data.result;
    return [data];
  } catch {
    return [];
  }
}

const VERIFY_SQL = `
select
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'username'
  ) as profiles_username,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'admin_create_user'
  ) as admin_create_user,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'admin_update_user'
  ) as admin_update_user,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'admin_delete_user'
  ) as admin_delete_user,
  exists (
    select 1 from storage.buckets where id = 'checkin-photos'
  ) as photos_bucket,
  exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'checkins' and cmd = 'DELETE'
  ) as checkins_delete_policy,
  exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'push_tokens'
  ) as push_tokens_table,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'register_push_token'
  ) as register_push_token,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'unregister_push_token'
  ) as unregister_push_token,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'admin_push_status'
  ) as admin_push_status,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'admin_team_latest_signals'
  ) as admin_team_latest_signals,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'run_minute_jobs'
  ) as run_minute_jobs,
  exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'verification_requests'
      and t.tgname = 'verification_requests_notify_push'
      and not t.tgisinternal
  ) as push_trigger,
  exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'checkins'
      and t.tgname = 'checkins_notify_push'
      and not t.tgisinternal
  ) as checkin_push_trigger,
  exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'checkins'
      and t.tgname = 'checkins_complete_request'
      and not t.tgisinternal
  ) as complete_request_trigger,
  exists (
    select 1 from pg_extension where extname = 'pg_net'
  ) as pg_net_extension,
  exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'push_log'
  ) as push_log_table,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'admin_push_logs'
  ) as admin_push_logs,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'admin_test_push'
  ) as admin_test_push,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'remind_due_requests'
  ) as remind_due_requests,
  exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'expire_overdue_requests'
  ) as expire_overdue_requests,
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'checkins' and column_name = 'client_id'
  ) as checkins_client_id,
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'checkins' and column_name = 'photo_watermarked'
  ) as checkins_photo_watermarked,
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'verification_requests' and column_name = 'reminded_at'
  ) as requests_reminded_at,
  not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'checkin_photos_delete_own'
  ) as photos_delete_supervisor_only,
  exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'location_points'
  ) as location_points_table,
  exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'tracking_status'
  ) as tracking_status_table,
  exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'location_points'
      and t.tgname = 'location_points_prepare'
      and not t.tgisinternal
  ) as location_points_prepare_trigger,
  exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'checkins'
      and t.tgname = 'checkins_log_location_point'
      and not t.tgisinternal
  ) as checkins_log_location_point_trigger,
  exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'tracking_status'
      and t.tgname = 'tracking_status_touch_updated_at'
      and not t.tgisinternal
  ) as tracking_status_touch_trigger,
  exists (
    select 1
    from pg_index i
    join pg_class idx on idx.oid = i.indexrelid
    join pg_class tbl on tbl.oid = i.indrelid
    join pg_namespace n on n.oid = tbl.relnamespace
    where n.nspname = 'public'
      and tbl.relname = 'location_points'
      and idx.relname = 'location_points_employee_client_id_key'
      and i.indisunique
      and i.indpred is null
  ) as location_points_client_unique_index,
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'location_points'
      and policyname = 'location_points_insert_own'
      and cmd = 'INSERT'
  ) as location_points_insert_policy,
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'location_points'
      and policyname = 'location_points_select_own_or_supervisor'
      and cmd = 'SELECT'
  ) as location_points_select_policy,
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'location_points'
      and policyname = 'location_points_delete_supervisor'
      and cmd = 'DELETE'
  ) as location_points_delete_policy,
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'tracking_status'
      and policyname = 'tracking_status_select_own_or_supervisor'
      and cmd = 'SELECT'
  ) as tracking_status_select_policy,
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'tracking_status'
      and policyname = 'tracking_status_insert_own'
      and cmd = 'INSERT'
  ) as tracking_status_insert_policy,
  exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'tracking_status'
      and policyname = 'tracking_status_update_own'
      and cmd = 'UPDATE'
  ) as tracking_status_update_policy,
  exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'location_points'
  ) as realtime_location_points,
  exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'tracking_status'
  ) as realtime_tracking_status
`;

async function main() {
  const verifyOnly = flag('verify');

  if (!verifyOnly) {
    const sqlPath = path.resolve(ROOT, arg('file') ?? DEFAULT_SQL);
    let sql;
    try {
      sql = readFileSync(sqlPath, 'utf8');
    } catch {
      fail(`No se encontró el archivo SQL: ${sqlPath}`);
    }
    console.log(`Aplicando ${path.relative(ROOT, sqlPath)} en el proyecto ${projectRef}...`);
    try {
      await runSql(sql);
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
      return;
    }
    console.log('SQL aplicado.');
  }

  try {
    const rows = await runSql(VERIFY_SQL, { readOnly: true });
    const row = rows[0] ?? {};
    const checks = {
      'Columna profiles.username': row.profiles_username === true,
      'RPC admin_create_user': row.admin_create_user === true,
      'RPC admin_update_user': row.admin_update_user === true,
      'RPC admin_delete_user': row.admin_delete_user === true,
      'Bucket checkin-photos': row.photos_bucket === true,
      'Política DELETE de supervisor en checkins': row.checkins_delete_policy === true,
      'Tabla push_tokens': row.push_tokens_table === true,
      'RPC register_push_token': row.register_push_token === true,
      'RPC unregister_push_token': row.unregister_push_token === true,
      'RPC admin_push_status': row.admin_push_status === true,
      'RPC admin_team_latest_signals': row.admin_team_latest_signals === true,
      'RPC run_minute_jobs (cron unificado)': row.run_minute_jobs === true,
      'Trigger push de solicitudes': row.push_trigger === true,
      'Trigger push de ubicación a administradores': row.checkin_push_trigger === true,
      'Trigger completar solicitud con checkin': row.complete_request_trigger === true,
      'Extensión pg_net para push': row.pg_net_extension === true,
      'Tabla push_log': row.push_log_table === true,
      'RPC admin_push_logs': row.admin_push_logs === true,
      'RPC admin_test_push': row.admin_test_push === true,
      'RPC remind_due_requests': row.remind_due_requests === true,
      'RPC expire_overdue_requests': row.expire_overdue_requests === true,
      'Columna checkins.client_id': row.checkins_client_id === true,
      'Columna checkins.photo_watermarked': row.checkins_photo_watermarked === true,
      'Columna verification_requests.reminded_at': row.requests_reminded_at === true,
      'Solo supervisor borra fotos de Storage': row.photos_delete_supervisor_only === true,
      'Tabla location_points (recorrido diario)': row.location_points_table === true,
      'Tabla tracking_status (estado del rastreo)': row.tracking_status_table === true,
      'Trigger preparar punto de recorrido': row.location_points_prepare_trigger === true,
      'Trigger punto al registrar checkin': row.checkins_log_location_point_trigger === true,
      'Trigger updated_at en tracking_status': row.tracking_status_touch_trigger === true,
      'Índice único (employee_id, client_id) no parcial': row.location_points_client_unique_index === true,
      'Política INSERT propia en location_points': row.location_points_insert_policy === true,
      'Política SELECT propia/supervisor en location_points': row.location_points_select_policy === true,
      'Política DELETE supervisor en location_points': row.location_points_delete_policy === true,
      'Política SELECT en tracking_status': row.tracking_status_select_policy === true,
      'Política INSERT en tracking_status': row.tracking_status_insert_policy === true,
      'Política UPDATE en tracking_status': row.tracking_status_update_policy === true,
      'Tiempo real en location_points': row.realtime_location_points === true,
      'Tiempo real en tracking_status': row.realtime_tracking_status === true,
    };
    console.log('\nVerificación del esquema:');
    for (const [label, ok] of Object.entries(checks)) {
      console.log(`  ${ok ? '✓' : '✗'} ${label}`);
    }
    if (Object.values(checks).some((ok) => !ok)) {
      console.error('\nHay comprobaciones pendientes. Ejecuta `npm run db:push` y revisa los errores.');
      process.exitCode = 1;
      return;
    }
    console.log('\nEsquema de Supabase al día.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

await main();
