-- ============================================================================
-- GeoTrack · Esquema de base de datos para Supabase
-- Ejecuta este archivo completo en el SQL Editor de tu proyecto.
-- Es idempotente: puedes volver a ejecutarlo sin perder datos.
-- ============================================================================

create extension if not exists pgcrypto;
-- Motor HTTP asíncrono para enviar notificaciones push desde Postgres.
create extension if not exists pg_net;

-- ----------------------------------------------------------------------------
-- Sitios de trabajo (heredado)
-- La app actual no usa sedes ni radios fijos; la ubicación se captura donde
-- esté la persona. La tabla se conserva solo por compatibilidad.
-- ----------------------------------------------------------------------------

create table if not exists public.sites (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text not null default '',
  latitude double precision not null,
  longitude double precision not null,
  radius_m integer not null default 150 check (radius_m between 25 and 5000),
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Perfiles (1:1 con auth.users)
-- ----------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  username text,
  role text not null default 'employee' check (role in ('employee', 'supervisor')),
  phone text,
  site_id uuid references public.sites (id) on delete set null,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Migración idempotente: usuario corto (ej. santiago.calvete) en lugar de correo.
-- El correo interno de Auth es <username>@ronda.local y nunca se muestra.
alter table public.profiles add column if not exists username text;
update public.profiles
   set username = lower(split_part(email, '@', 1))
 where (username is null or btrim(username) = '')
   and coalesce(email, '') <> '';
create unique index if not exists profiles_username_lower_idx
  on public.profiles (lower(username))
  where username is not null;

-- ----------------------------------------------------------------------------
-- Tokens de notificaciones push (Expo) por dispositivo
-- Cada teléfono con sesión iniciada registra su token; al cerrar sesión se
-- elimina. Un trigger avisa al trabajador de nuevas solicitudes y otro avisa
-- a los administradores cuando un trabajador envía su ubicación.
-- ----------------------------------------------------------------------------

create table if not exists public.push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null default 'android' check (platform in ('android', 'ios')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_tokens_user_id_idx on public.push_tokens (user_id);

-- ----------------------------------------------------------------------------
-- Registro de notificaciones push enviadas (diagnóstico para administradores)
-- Guarda cada lote encolado a Expo Push y, tras consultar pg_net, su resultado.
-- ----------------------------------------------------------------------------

create table if not exists public.push_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null,
  title text not null,
  body text not null,
  target_user_id uuid references public.profiles (id) on delete set null,
  target_count integer not null default 0,
  http_request_id bigint,
  status text not null default 'queued',
  response_status integer,
  response_body text,
  checked_at timestamptz
);

create index if not exists push_log_created_idx
  on public.push_log (created_at desc);

-- ----------------------------------------------------------------------------
-- Solicitudes de verificación
-- ----------------------------------------------------------------------------

create table if not exists public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles (id) on delete cascade,
  requested_by uuid not null references public.profiles (id) on delete cascade,
  note text,
  status text not null default 'pending'
    check (status in ('pending', 'completed', 'expired')),
  due_at timestamptz not null,
  completed_at timestamptz,
  reminded_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.verification_requests
  add column if not exists reminded_at timestamptz;

-- ----------------------------------------------------------------------------
-- Ubicaciones enviadas con evidencia fotográfica
-- No hay sedes ni geocercas: se guardan las coordenadas exactas de la persona
-- en el momento de la foto. Las columnas site_id / distance_m / inside_geofence
-- se conservan solo por compatibilidad con proyectos creados antes.
-- ----------------------------------------------------------------------------

create table if not exists public.checkins (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles (id) on delete cascade,
  site_id uuid references public.sites (id) on delete set null,
  latitude double precision not null,
  longitude double precision not null,
  accuracy_m double precision,
  distance_m double precision,
  inside_geofence boolean not null default false,
  photo_path text not null,
  note text,
  source text not null default 'manual' check (source in ('manual', 'request')),
  request_id uuid references public.verification_requests (id) on delete set null,
  location_captured_at timestamptz,
  location_mocked boolean not null default false,
  client_id uuid,
  photo_watermarked boolean not null default false,
  created_at timestamptz not null default now()
);

-- Migración idempotente para proyectos creados con la primera versión.
alter table public.checkins
  add column if not exists location_captured_at timestamptz;
alter table public.checkins
  add column if not exists location_mocked boolean not null default false;
alter table public.checkins
  add column if not exists client_id uuid;
alter table public.checkins
  add column if not exists photo_watermarked boolean not null default false;

-- Una visita como máximo por solicitud.
create unique index if not exists checkins_request_id_key
  on public.checkins (request_id)
  where request_id is not null;

-- Idempotencia de envíos: reintentos y cola offline no duplican la evidencia.
create unique index if not exists checkins_employee_client_id_key
  on public.checkins (employee_id, client_id)
  where client_id is not null;

-- ----------------------------------------------------------------------------
-- Recorrido diario en segundo plano
-- Cada punto GPS capturado por el servicio de ubicación (cada ~30 s / 30 m)
-- se guarda aquí. También se enlaza un punto por cada envío con foto, para
-- que el mapa del día muestre el recorrido completo y sus paradas.
-- ----------------------------------------------------------------------------

create table if not exists public.location_points (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.profiles (id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
  accuracy_m double precision,
  captured_at timestamptz not null,
  source text not null default 'background'
    check (source in ('background', 'checkin')),
  location_mocked boolean not null default false,
  client_id uuid,
  checkin_id uuid references public.checkins (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Idempotencia de la cola offline de puntos: cada lectura tiene su UUID.
-- Índice completo (no parcial) para que PostgREST pueda usarlo en ON CONFLICT
-- (employee_id, client_id); los client_id nulos de puntos de check-in no chocan.
create unique index if not exists location_points_employee_client_id_key
  on public.location_points (employee_id, client_id);

-- Un único punto de recorrido por envío con foto (lo crea un trigger).
create unique index if not exists location_points_checkin_id_key
  on public.location_points (checkin_id)
  where checkin_id is not null;

-- ----------------------------------------------------------------------------
-- Estado del rastreo en segundo plano por trabajador
-- El teléfono reporta si el servicio está activo y, si no, la causa (permiso
-- de segundo plano, ubicación, servicios apagados...). El administrador lo ve
-- en Recorridos y en Mapa para saber si el recorrido se está registrando.
-- ----------------------------------------------------------------------------

create table if not exists public.tracking_status (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  active boolean not null default false,
  background_permission boolean not null default false,
  location_permission boolean not null default false,
  service_enabled boolean not null default false,
  reason text not null default 'not_tracking',
  message text,
  platform text,
  app_version text,
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- Índices
-- ----------------------------------------------------------------------------

create index if not exists profiles_site_id_idx on public.profiles (site_id);
create index if not exists checkins_employee_created_idx
  on public.checkins (employee_id, created_at desc);
create index if not exists checkins_site_id_idx on public.checkins (site_id);
create index if not exists requests_employee_created_idx
  on public.verification_requests (employee_id, created_at desc);
create index if not exists requests_pending_due_idx
  on public.verification_requests (due_at)
  where status = 'pending';
create index if not exists location_points_employee_captured_idx
  on public.location_points (employee_id, captured_at desc);
create index if not exists location_points_captured_idx
  on public.location_points (captured_at, id);
-- ----------------------------------------------------------------------------
-- Helpers
-- ----------------------------------------------------------------------------

-- true cuando el usuario autenticado es supervisor.
create or replace function public.is_supervisor()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'supervisor'
  );
$$;

-- Distancia en metros entre dos coordenadas (haversine).
create or replace function public.geo_distance_m(
  lat1 double precision,
  lon1 double precision,
  lat2 double precision,
  lon2 double precision
)
returns double precision
language sql
immutable
as $$
  select 6371008.8 * 2 * asin(
    sqrt(
      power(sin(radians(lat2 - lat1) / 2), 2) +
      cos(radians(lat1)) * cos(radians(lat2)) *
      power(sin(radians(lon2 - lon1) / 2), 2)
    )
  );
$$;

-- Mantiene updated_at al día.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function public.touch_updated_at();

-- Crea el perfil automáticamente cuando se registra un usuario.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, username, role)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      split_part(coalesce(new.email, ''), '@', 1)
    ),
    coalesce(new.email, ''),
    coalesce(
      nullif(lower(trim(new.raw_user_meta_data ->> 'username')), ''),
      nullif(lower(split_part(coalesce(new.email, ''), '@', 1)), '')
    ),
    'employee'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Un empleado no puede cambiarse el rol ni el sitio asignado.
create or replace function public.protect_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() es null cuando la operación viene del service role o del
  -- dashboard (SQL Editor), y ahí sí se permite todo.
  if auth.uid() is not null and not public.is_supervisor() then
    new.role := old.role;
    new.site_id := old.site_id;
    new.email := old.email;
    new.username := old.username;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_fields on public.profiles;
create trigger profiles_protect_fields
before update on public.profiles
for each row execute function public.protect_profile_fields();

-- Crea una cuenta desde la app con usuario corto (sin correo real) y contraseña.
-- El login usa internamente <username>@ronda.local. Solo supervisores o el
-- service role pueden ejecutarla.
create or replace function public.admin_create_user(
  p_username text,
  p_password text,
  p_full_name text default '',
  p_role text default 'employee'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_username text;
  v_slug text;
  v_email text;
  v_user_id uuid := gen_random_uuid();
  v_instance_id uuid;
  v_full_name text;
  v_role text := coalesce(nullif(btrim(p_role), ''), 'employee');
begin
  if auth.uid() is not null and not public.is_supervisor() then
    raise exception 'Solo un administrador puede crear cuentas.';
  end if;

  -- Acepta ñ y tildes en el usuario visible (ej. javier.niño). El correo
  -- interno de Auth se deriva sin diacríticos (javier.nino@ronda.local).
  v_username := lower(normalize(btrim(coalesce(p_username, '')), NFC));
  if v_username like '@%' then
    v_username := substr(v_username, 2);
  end if;
  if v_username !~ '^[a-z0-9áéíóúüñ][a-z0-9áéíóúüñ._-]{2,29}$' then
    raise exception 'Usuario no válido: usa minúsculas, números, punto, guion, guion bajo o letras con tilde/ñ (3 a 30 caracteres) y empieza por letra o número.';
  end if;
  v_slug := translate(
    v_username,
    'áàäâéèëêíìïîóòöôúùüûñç',
    'aaaaeeeeiiiioooouuuunc'
  );
  if v_slug !~ '^[a-z0-9][a-z0-9._-]{2,29}$' then
    raise exception 'Usuario no válido: no se pudo formar un identificador interno válido.';
  end if;
  if p_password is null or length(p_password) < 6 then
    raise exception 'La contraseña debe tener al menos 6 caracteres.';
  end if;
  if v_role not in ('employee', 'supervisor') then
    raise exception 'El rol debe ser trabajador o administrador.';
  end if;

  if exists (
    select 1 from public.profiles
    where lower(username) = v_username
       or translate(
            lower(coalesce(username, '')),
            'áàäâéèëêíìïîóòöôúùüûñç',
            'aaaaeeeeiiiioooouuuunc'
          ) = v_slug
  ) then
    raise exception 'El usuario "%" ya existe.', v_username;
  end if;

  v_email := v_slug || '@ronda.local';
  if exists (
    select 1 from auth.users where lower(email) = v_email
  ) then
    raise exception 'El usuario "%" ya existe.', v_username;
  end if;

  v_full_name := coalesce(nullif(btrim(p_full_name), ''), v_username);

  select instance_id into v_instance_id from auth.users limit 1;
  v_instance_id := coalesce(v_instance_id, '00000000-0000-0000-0000-000000000000');

  insert into auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at,
    confirmation_token,
    email_change,
    email_change_token_new,
    recovery_token
  )
  values (
    v_instance_id,
    v_user_id,
    'authenticated',
    'authenticated',
    v_email,
    crypt(p_password, gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('full_name', v_full_name, 'username', v_username),
    now(),
    now(),
    '',
    '',
    '',
    ''
  );

  insert into auth.identities (
    id,
    user_id,
    provider_id,
    identity_data,
    provider,
    last_sign_in_at,
    created_at,
    updated_at
  )
  values (
    v_user_id,
    v_user_id,
    v_user_id::text,
    jsonb_build_object(
      'sub', v_user_id::text,
      'email', v_email,
      'email_verified', true,
      'phone_verified', false
    ),
    'email',
    now(),
    now(),
    now()
  );

  insert into public.profiles (id, full_name, email, username, role)
  values (v_user_id, v_full_name, v_email, v_username, v_role)
  on conflict (id) do update set
    full_name = excluded.full_name,
    email = excluded.email,
    username = excluded.username,
    role = excluded.role;

  return jsonb_build_object(
    'id', v_user_id,
    'username', v_username,
    'fullName', v_full_name,
    'role', v_role
  );
end;
$$;

revoke all on function public.admin_create_user(text, text, text, text) from public, anon;
grant execute on function public.admin_create_user(text, text, text, text)
  to authenticated, service_role;

-- Actualiza una cuenta existente (nombre, usuario, rol y/o contraseña).
-- Cambiar el usuario también cambia el correo interno <usuario>@ronda.local.
create or replace function public.admin_update_user(
  p_user_id uuid,
  p_username text default null,
  p_full_name text default null,
  p_role text default null,
  p_password text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_target public.profiles%rowtype;
  v_username text;
  v_slug text;
  v_full_name text;
  v_role text;
  v_email text;
  v_supervisor_count integer;
begin
  if auth.uid() is not null and not public.is_supervisor() then
    raise exception 'Solo un administrador puede editar cuentas.';
  end if;

  select * into v_target from public.profiles where id = p_user_id;
  if not found then
    raise exception 'El usuario no existe.';
  end if;

  v_username := lower(normalize(btrim(coalesce(nullif(p_username, ''), v_target.username, split_part(v_target.email, '@', 1))), NFC));
  if v_username like '@%' then
    v_username := substr(v_username, 2);
  end if;
  if v_username !~ '^[a-z0-9áéíóúüñ][a-z0-9áéíóúüñ._-]{2,29}$' then
    raise exception 'Usuario no válido: usa minúsculas, números, punto, guion, guion bajo o letras con tilde/ñ (3 a 30 caracteres) y empieza por letra o número.';
  end if;
  v_slug := translate(
    v_username,
    'áàäâéèëêíìïîóòöôúùüûñç',
    'aaaaeeeeiiiioooouuuunc'
  );
  if v_slug !~ '^[a-z0-9][a-z0-9._-]{2,29}$' then
    raise exception 'Usuario no válido: no se pudo formar un identificador interno válido.';
  end if;
  if exists (
    select 1 from public.profiles
    where id <> p_user_id
      and (
        lower(username) = v_username
        or translate(
             lower(coalesce(username, '')),
             'áàäâéèëêíìïîóòöôúùüûñç',
             'aaaaeeeeiiiioooouuuunc'
           ) = v_slug
      )
  ) then
    raise exception 'El usuario "%" ya existe.', v_username;
  end if;

  v_email := v_slug || '@ronda.local';
  if exists (
    select 1 from auth.users
    where lower(email) = v_email and id <> p_user_id
  ) then
    raise exception 'El usuario "%" ya existe.', v_username;
  end if;

  v_role := coalesce(nullif(btrim(p_role), ''), v_target.role);
  if v_role not in ('employee', 'supervisor') then
    raise exception 'El rol debe ser trabajador o administrador.';
  end if;
  if p_user_id = auth.uid() and v_role <> v_target.role then
    raise exception 'No puedes cambiar tu propio rol.';
  end if;
  if v_target.role = 'supervisor' and v_role <> 'supervisor' then
    select count(*) into v_supervisor_count
    from public.profiles where role = 'supervisor';
    if v_supervisor_count <= 1 then
      raise exception 'Debe existir al menos un administrador.';
    end if;
  end if;

  v_full_name := coalesce(nullif(btrim(p_full_name), ''), v_target.full_name, v_username);

  if p_password is not null and p_password <> '' then
    if length(p_password) < 6 then
      raise exception 'La contraseña debe tener al menos 6 caracteres.';
    end if;
    update auth.users
       set encrypted_password = crypt(p_password, gen_salt('bf')),
           updated_at = now()
     where id = p_user_id;
  end if;

  update auth.users
     set email = v_email,
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
           || jsonb_build_object('full_name', v_full_name, 'username', v_username),
         updated_at = now()
   where id = p_user_id;

  update auth.identities
     set identity_data = coalesce(identity_data, '{}'::jsonb)
           || jsonb_build_object('email', v_email, 'email_verified', true),
         updated_at = now()
   where user_id = p_user_id and provider = 'email';

  update public.profiles
     set full_name = v_full_name,
         username = v_username,
         email = v_email,
         role = v_role
   where id = p_user_id;

  return jsonb_build_object(
    'id', p_user_id,
    'username', v_username,
    'fullName', v_full_name,
    'role', v_role
  );
end;
$$;

revoke all on function public.admin_update_user(uuid, text, text, text, text)
  from public, anon;
grant execute on function public.admin_update_user(uuid, text, text, text, text)
  to authenticated, service_role;

-- Elimina una cuenta y, por las relaciones en cascada, su perfil, envíos y
-- solicitudes. Las fotos se borran desde la app antes de llamar esta función.
create or replace function public.admin_delete_user(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target public.profiles%rowtype;
  v_supervisor_count integer;
begin
  if auth.uid() is not null and not public.is_supervisor() then
    raise exception 'Solo un administrador puede eliminar cuentas.';
  end if;

  select * into v_target from public.profiles where id = p_user_id;
  if not found then
    raise exception 'El usuario no existe.';
  end if;

  if p_user_id = auth.uid() then
    raise exception 'No puedes eliminar tu propia cuenta.';
  end if;

  if v_target.role = 'supervisor' then
    select count(*) into v_supervisor_count
    from public.profiles where role = 'supervisor';
    if v_supervisor_count <= 1 then
      raise exception 'Debe existir al menos un administrador.';
    end if;
  end if;

  delete from auth.users where id = p_user_id;

  return jsonb_build_object('id', p_user_id);
end;
$$;

revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid)
  to authenticated, service_role;

-- Registra el token push del dispositivo con la sesión activa. Si el teléfono
-- cambió de cuenta, el token se reasigna a la cuenta actual.
create or replace function public.register_push_token(
  p_token text,
  p_platform text default 'android'
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := btrim(coalesce(p_token, ''));
  v_platform text := case
    when lower(btrim(coalesce(p_platform, ''))) = 'ios' then 'ios'
    else 'android'
  end;
begin
  if v_uid is null then
    raise exception 'Inicia sesión para activar las notificaciones.';
  end if;
  if v_token !~ '^Expo(nent)?PushToken\[.+\]$' then
    raise exception 'El token de notificaciones no es válido.';
  end if;

  delete from public.push_tokens
   where token = v_token and user_id <> v_uid;

  insert into public.push_tokens (token, user_id, platform, updated_at)
  values (v_token, v_uid, v_platform, now())
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        updated_at = now();
end;
$$;

revoke all on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text)
  to authenticated, service_role;

-- Elimina el token del dispositivo al cerrar sesión o cambiar de cuenta.
create or replace function public.unregister_push_token(p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  delete from public.push_tokens
   where token = btrim(coalesce(p_token, ''))
     and user_id = auth.uid();
end;
$$;

revoke all on function public.unregister_push_token(text) from public, anon;
grant execute on function public.unregister_push_token(text)
  to authenticated, service_role;

-- Estado de notificaciones por trabajador, visible solo para administradores.
create or replace function public.admin_push_status()
returns table (
  employee_id uuid,
  active_devices integer,
  last_registered_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_supervisor() then
    raise exception 'Solo un administrador puede consultar el estado de notificaciones.';
  end if;

  return query
  select p.id,
         count(pt.token)::integer,
         max(pt.updated_at)
    from public.profiles p
    left join public.push_tokens pt on pt.user_id = p.id
   where p.role = 'employee'
   group by p.id;
end;
$$;

revoke all on function public.admin_push_status() from public, anon;
grant execute on function public.admin_push_status()
  to authenticated, service_role;

-- Valida cada envío en el servidor. El cliente no es confiable: aunque envíe
-- otra precisión, GPS simulado, coordenadas inválidas o una hora antigua, aquí
-- se rechaza. No se exige sede ni geocerca: vale la ubicación real de la persona.
create or replace function public.prepare_checkin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  captured timestamptz;
  v_request public.verification_requests%rowtype;
begin
  if auth.uid() is not null and new.employee_id <> auth.uid() then
    raise exception 'Solo puedes registrar envíos propios.';
  end if;

  if not exists (select 1 from public.profiles where id = new.employee_id) then
    raise exception 'El perfil del empleado no existe.';
  end if;

  if new.location_mocked then
    raise exception 'La ubicación del dispositivo parece simulada. Desactiva el GPS falso e inténtalo de nuevo.';
  end if;

  if new.request_id is not null then
    select * into v_request
      from public.verification_requests
     where id = new.request_id;
    if not found then
      raise exception 'La solicitud de verificación no existe.';
    end if;
    if v_request.employee_id <> new.employee_id then
      raise exception 'La solicitud de verificación no pertenece al empleado.';
    end if;
    if v_request.status <> 'pending' then
      raise exception 'La solicitud ya no está pendiente o fue cancelada.';
    end if;
    if now() > v_request.due_at then
      raise exception 'La solicitud ya venció. Pide una nueva verificación.';
    end if;
    new.source := 'request';
  end if;

  -- Se acepta una lectura precisa (≤ 50 m) o, si el dispositivo no logra
  -- mejor señal, una lectura aproximada (hasta 100000 m) que el cliente envía
  -- redondeada y con su precisión real. Igual que
  -- src/lib/verification.ts · MAX_APPROXIMATE_ACCURACY_M.
  if new.accuracy_m is null or new.accuracy_m <= 0 or new.accuracy_m > 100000 then
    raise exception 'La ubicación no tiene una precisión válida (%). Activa el GPS e inténtalo de nuevo.',
      coalesce(round(new.accuracy_m::numeric, 1)::text, 'desconocida');
  end if;

  if new.latitude is null or new.longitude is null
     or new.latitude not between -90 and 90
     or new.longitude not between -180 and 180 then
    raise exception 'Las coordenadas de la ubicación no son válidas.';
  end if;

  captured := coalesce(new.location_captured_at, now());
  if captured < now() - interval '10 minutes' then
    raise exception 'La ubicación asociada a la foto es demasiado antigua. Vuelve a tomarla.';
  end if;
  if captured > now() + interval '5 minutes' then
    raise exception 'La hora de la ubicación no es válida.';
  end if;

  if new.photo_path not like new.employee_id::text || '/%' then
    raise exception 'La ruta de la foto no es válida.';
  end if;

  -- Se limpian los campos heredados del modelo de sedes/geocercas.
  new.site_id := null;
  new.distance_m := null;
  new.inside_geofence := false;
  new.location_captured_at := captured;
  new.location_mocked := false;

  return new;
end;
$$;

drop trigger if exists checkins_prepare on public.checkins;
create trigger checkins_prepare
before insert on public.checkins
for each row execute function public.prepare_checkin();

-- Al registrar una visita ligada a una solicitud, la solicitud se completa en
-- la misma transacción. El empleado no actualiza solicitudes directamente:
-- solo puede completarlas enviando la evidencia fotográfica.
create or replace function public.complete_request_from_checkin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.request_id is not null then
    update public.verification_requests
       set status = 'completed',
           completed_at = coalesce(completed_at, now())
     where id = new.request_id
       and employee_id = new.employee_id
       and status = 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists checkins_complete_request on public.checkins;
create trigger checkins_complete_request
after insert on public.checkins
for each row execute function public.complete_request_from_checkin();

-- Valida los puntos del recorrido en el servidor: coordenadas reales,
-- precisión válida, GPS no simulado y hora no futura. Los puntos pueden llegar
-- con retraso desde la cola offline, por eso se acepta cualquier hora pasada.
create or replace function public.prepare_location_point()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and new.employee_id <> auth.uid() then
    raise exception 'Solo puedes registrar puntos de tu propio recorrido.';
  end if;

  if not exists (select 1 from public.profiles where id = new.employee_id) then
    raise exception 'El perfil del empleado no existe.';
  end if;

  if new.location_mocked then
    raise exception 'La ubicación del dispositivo parece simulada. Desactiva el GPS falso para registrar tu recorrido.';
  end if;

  if new.accuracy_m is null or new.accuracy_m <= 0 or new.accuracy_m > 100000 then
    raise exception 'El punto del recorrido no tiene una precisión válida.';
  end if;

  if new.latitude is null or new.longitude is null
     or new.latitude not between -90 and 90
     or new.longitude not between -180 and 180 then
    raise exception 'Las coordenadas del recorrido no son válidas.';
  end if;

  if new.captured_at is null then
    raise exception 'El punto del recorrido no tiene hora de captura.';
  end if;
  if new.captured_at > now() + interval '5 minutes' then
    raise exception 'La hora del punto del recorrido no es válida.';
  end if;

  new.location_mocked := false;
  return new;
end;
$$;

drop trigger if exists location_points_prepare on public.location_points;
create trigger location_points_prepare
before insert on public.location_points
for each row execute function public.prepare_location_point();

-- Cada envío con foto deja también su punto en el recorrido del día. Si el
-- envío se elimina, el punto enlazado se elimina en cascada.
create or replace function public.log_checkin_location_point()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.location_points (
    employee_id, latitude, longitude, accuracy_m, captured_at, source, checkin_id
  )
  values (
    new.employee_id,
    new.latitude,
    new.longitude,
    new.accuracy_m,
    coalesce(new.location_captured_at, new.created_at),
    'checkin',
    new.id
  )
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists checkins_log_location_point on public.checkins;
create trigger checkins_log_location_point
after insert on public.checkins
for each row execute function public.log_checkin_location_point();

-- Mantiene updated_at de tracking_status con la hora del servidor.
drop trigger if exists tracking_status_touch_updated_at on public.tracking_status;
create trigger tracking_status_touch_updated_at
before update on public.tracking_status
for each row execute function public.touch_updated_at();

-- Un empleado no puede reescribir la nota, el plazo, el destinatario ni el
-- estado de una solicitud. Solo se permite completarla cuando ya existe la
-- visita que la responde (la actualiza el trigger anterior).
create or replace function public.protect_request_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_supervisor() then
    new.employee_id := old.employee_id;
    new.requested_by := old.requested_by;
    new.note := old.note;
    new.due_at := old.due_at;
    new.created_at := old.created_at;
    if new.status is distinct from old.status then
      if new.status = 'completed'
         and exists (
           select 1 from public.checkins c where c.request_id = old.id
         ) then
        new.completed_at := coalesce(new.completed_at, now());
      else
        new.status := old.status;
        new.completed_at := old.completed_at;
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists requests_protect_fields on public.verification_requests;
create trigger requests_protect_fields
before update on public.verification_requests
for each row execute function public.protect_request_fields();

-- Encola un lote de mensajes en Expo Push y lo registra en push_log para
-- diagnóstico. Si no hay tokens, también queda registrado (no_tokens).
create or replace function public.log_and_send_push(
  p_kind text,
  p_title text,
  p_body text,
  p_messages jsonb,
  p_target_user_id uuid default null
)
returns bigint
language plpgsql
security definer
set search_path = public, net
as $$
declare
  v_request_id bigint;
  v_count integer;
begin
  if p_messages is null
     or jsonb_typeof(p_messages) <> 'array'
     or jsonb_array_length(p_messages) = 0 then
    insert into public.push_log (kind, title, body, target_user_id, target_count, status)
    values (p_kind, p_title, p_body, p_target_user_id, 0, 'no_tokens');
    return null;
  end if;

  v_count := jsonb_array_length(p_messages);
  begin
    v_request_id := net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := p_messages,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Accept', 'application/json',
        'Accept-Encoding', 'gzip, deflate'
      ),
      timeout_milliseconds := 5000
    );
    insert into public.push_log (
      kind, title, body, target_user_id, target_count, http_request_id, status
    )
    values (p_kind, p_title, p_body, p_target_user_id, v_count, v_request_id, 'queued');
    return v_request_id;
  exception when others then
    insert into public.push_log (kind, title, body, target_user_id, target_count, status)
    values (p_kind, p_title, p_body, p_target_user_id, v_count, 'queue_error');
    raise warning 'No se pudo encolar la notificación push: %', sqlerrm;
    return null;
  end;
end;
$$;

revoke all on function public.log_and_send_push(text, text, text, jsonb, uuid)
  from public, anon, authenticated;
grant execute on function public.log_and_send_push(text, text, text, jsonb, uuid)
  to service_role;

-- Avisa por push (Expo) al trabajador cuando un administrador le solicita una
-- verificación. Se encola con pg_net de forma asíncrona: si el servicio push
-- falla, la solicitud queda creada igualmente.
create or replace function public.notify_request_push()
returns trigger
language plpgsql
security definer
set search_path = public, net
as $$
declare
  v_requester text;
  v_title text := 'El administrador te ha solicitado tu ubicación';
  v_body text;
  v_messages jsonb;
begin
  if new.status <> 'pending' then
    return new;
  end if;

  select coalesce(nullif(btrim(full_name), ''), 'Un administrador')
    into v_requester
    from public.profiles
   where id = new.requested_by;
  v_requester := coalesce(v_requester, 'Un administrador');

  if nullif(btrim(coalesce(new.note, '')), '') is not null then
    v_body := v_requester || ' te pide: ' || btrim(new.note) || '. Toca para enviar tu foto.';
  else
    v_body := v_requester || ' te pide una foto de verificación. Toca para responder desde tu ubicación actual.';
  end if;

  select jsonb_agg(
           jsonb_build_object(
             'to', pt.token,
             'title', v_title,
             'body', v_body,
             'sound', 'default',
             'channelId', 'solicitudes',
             'priority', 'high',
             'data', jsonb_build_object(
               'type', 'request',
               'requestId', new.id,
               'url', '/(tabs)/solicitudes'
             )
           )
         )
    into v_messages
    from (
      select token
        from public.push_tokens
       where user_id = new.employee_id
       order by updated_at desc
       limit 50
    ) pt;

  perform public.log_and_send_push('request', v_title, v_body, v_messages, new.employee_id);
  return new;
end;
$$;

drop trigger if exists verification_requests_notify_push on public.verification_requests;
create trigger verification_requests_notify_push
after insert on public.verification_requests
for each row execute function public.notify_request_push();

-- Avisa por push (Expo) a los administradores cada vez que un trabajador
-- envía su ubicación con foto. Distingue si el envío responde a una solicitud
-- o es manual y abre directamente el detalle del envío al tocar el aviso.
create or replace function public.notify_checkin_push()
returns trigger
language plpgsql
security definer
set search_path = public, net
as $$
declare
  v_worker text;
  v_title text;
  v_body text;
  v_messages jsonb;
begin
  select coalesce(nullif(btrim(full_name), ''), 'Un trabajador')
    into v_worker
    from public.profiles
   where id = new.employee_id;
  v_worker := coalesce(v_worker, 'Un trabajador');

  if new.source = 'request' then
    v_title := 'Respuesta a solicitud recibida';
    v_body := 'El trabajador: ' || v_worker || ' respondió a una solicitud con su ubicación.';
  else
    v_title := 'Nueva ubicación recibida';
    v_body := 'El trabajador: ' || v_worker || ' ha enviado su ubicación.';
  end if;

  select jsonb_agg(
           jsonb_build_object(
             'to', pt.token,
             'title', v_title,
             'body', v_body,
             'sound', 'default',
             'channelId', 'ubicaciones',
             'priority', 'high',
             'data', jsonb_build_object(
               'type', 'checkin',
               'checkinId', new.id,
               'employeeId', new.employee_id,
               'source', new.source,
               'url', '/visita/' || new.id::text
             )
           )
         )
    into v_messages
    from (
      select pt.token
        from public.push_tokens pt
        join public.profiles p on p.id = pt.user_id
       where p.role = 'supervisor'
         and p.id <> new.employee_id
       order by pt.updated_at desc
       limit 100
    ) pt;

  perform public.log_and_send_push('checkin', v_title, v_body, v_messages, null);
  return new;
end;
$$;

drop trigger if exists checkins_notify_push on public.checkins;
create trigger checkins_notify_push
after insert on public.checkins
for each row execute function public.notify_checkin_push();

-- ----------------------------------------------------------------------------
-- Recordatorio y vencimiento automático de solicitudes
-- ----------------------------------------------------------------------------

-- Avisa al trabajador cuando su solicitud pendiente está a punto de vencer
-- (≤ 5 minutos) y aún no había recibido recordatorio. Evita duplicados con
-- verification_requests.reminded_at.
create or replace function public.remind_due_requests()
returns integer
language plpgsql
security definer
set search_path = public, net
as $$
declare
  r record;
  v_requester text;
  v_minutes integer;
  v_title text := 'Tu verificación está por vencer';
  v_body text;
  v_messages jsonb;
  v_count integer := 0;
begin
  for r in
    select vr.id, vr.employee_id, vr.requested_by, vr.note, vr.due_at
      from public.verification_requests vr
     where vr.status = 'pending'
       and vr.reminded_at is null
       and vr.due_at > now()
       and vr.due_at <= now() + interval '5 minutes'
     order by vr.due_at
     limit 100
  loop
    select coalesce(nullif(btrim(full_name), ''), 'Tu administrador')
      into v_requester
      from public.profiles
     where id = r.requested_by;
    v_requester := coalesce(v_requester, 'Tu administrador');
    v_minutes := greatest(
      1,
      ceil(extract(epoch from (r.due_at - now())) / 60)::integer
    );

    if nullif(btrim(coalesce(r.note, '')), '') is not null then
      v_body := v_requester || ' te recuerda: ' || btrim(r.note)
        || '. Te queda' || case when v_minutes = 1 then ' 1 minuto.' else 'n ' || v_minutes || ' minutos.' end;
    else
      v_body := 'Tu solicitud de verificación de ' || v_requester || ' vence en '
        || case when v_minutes = 1 then '1 minuto.' else v_minutes || ' minutos.' end
        || ' Toca para responder con tu foto.';
    end if;

    select jsonb_agg(
             jsonb_build_object(
               'to', pt.token,
               'title', v_title,
               'body', v_body,
               'sound', 'default',
               'channelId', 'solicitudes',
               'priority', 'high',
               'data', jsonb_build_object(
                 'type', 'request',
                 'requestId', r.id,
                 'reminder', true,
                 'url', '/(tabs)/solicitudes'
               )
             )
           )
      into v_messages
      from (
        select token
          from public.push_tokens
         where user_id = r.employee_id
         order by updated_at desc
         limit 50
      ) pt;

    perform public.log_and_send_push(
      'request_reminder',
      v_title,
      v_body,
      v_messages,
      r.employee_id
    );
    update public.verification_requests
       set reminded_at = now()
     where id = r.id;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.remind_due_requests() from public, anon, authenticated;
grant execute on function public.remind_due_requests() to service_role;

-- Marca como vencidas las solicitudes pendientes cuya fecha límite ya pasó.
create or replace function public.expire_overdue_requests()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  affected integer;
begin
  update public.verification_requests
     set status = 'expired'
   where status = 'pending'
     and due_at < now();
  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke all on function public.expire_overdue_requests() from public, anon, authenticated;
grant execute on function public.expire_overdue_requests() to service_role;

-- ----------------------------------------------------------------------------
-- Diagnóstico de notificaciones push
-- ----------------------------------------------------------------------------

-- Revisa en pg_net las respuestas de Expo Push de los envíos aún en cola y
-- actualiza push_log con el resultado (delivered / partial / failed / timeout).
create or replace function public.refresh_push_logs()
returns integer
language plpgsql
security definer
set search_path = public, net
as $$
declare
  r record;
  v_status integer;
  v_content text;
  v_timed_out boolean;
  v_error text;
  v_parsed jsonb;
  v_total integer;
  v_ok integer;
  v_failed integer;
  v_new_status text;
  v_updated integer := 0;
begin
  if to_regclass('net._http_response') is null then
    return 0;
  end if;

  for r in
    select id, http_request_id, created_at
      from public.push_log
     where status = 'queued'
       and http_request_id is not null
     order by created_at
     limit 100
  loop
    select status_code, content, timed_out, error_msg
      into v_status, v_content, v_timed_out, v_error
      from net._http_response
     where id = r.http_request_id;

    if not found then
      -- Si pasaron más de 10 minutos sin respuesta de pg_net, se da por fallido.
      if r.created_at < now() - interval '10 minutes' then
        update public.push_log
           set status = 'timeout',
               response_body = 'Sin respuesta del servicio de notificaciones.',
               checked_at = now()
         where id = r.id;
        v_updated := v_updated + 1;
      end if;
      continue;
    end if;

    if coalesce(v_timed_out, false) or v_status is null then
      v_new_status := 'failed';
      v_parsed := null;
    elsif v_status >= 400 then
      v_new_status := 'failed';
      v_parsed := null;
    else
      begin
        v_parsed := v_content::jsonb;
      exception when others then
        v_parsed := null;
      end;

      if v_parsed is not null and jsonb_typeof(v_parsed -> 'data') = 'array' then
        select count(*),
               count(*) filter (where item ->> 'status' = 'ok'),
               count(*) filter (where item ->> 'status' = 'error')
          into v_total, v_ok, v_failed
          from jsonb_array_elements(v_parsed -> 'data') as item;
        if v_ok > 0 and v_failed = 0 then
          v_new_status := 'delivered';
        elsif v_ok > 0 and v_failed > 0 then
          v_new_status := 'partial';
        else
          v_new_status := 'failed';
        end if;
      elsif v_status between 200 and 299 then
        v_new_status := 'delivered';
      else
        v_new_status := 'failed';
      end if;
    end if;

    update public.push_log
       set status = v_new_status,
           response_status = v_status,
           response_body = left(coalesce(v_content, v_error, ''), 2000),
           checked_at = now()
     where id = r.id;
    v_updated := v_updated + 1;
  end loop;

  return v_updated;
end;
$$;

revoke all on function public.refresh_push_logs() from public, anon, authenticated;
grant execute on function public.refresh_push_logs() to service_role;

-- Envía una notificación de prueba a los dispositivos del administrador actual.
create or replace function public.admin_test_push()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_title text := 'Notificación de prueba de GeoTrack';
  v_body text := 'Las notificaciones push funcionan correctamente en este dispositivo.';
  v_messages jsonb;
  v_count integer := 0;
  v_request_id bigint;
begin
  if v_uid is null or not public.is_supervisor() then
    raise exception 'Solo un administrador puede enviar una notificación de prueba.';
  end if;

  select jsonb_agg(
           jsonb_build_object(
             'to', pt.token,
             'title', v_title,
             'body', v_body,
             'sound', 'default',
             'channelId', 'ubicaciones',
             'priority', 'high',
             'data', jsonb_build_object(
               'type', 'test',
               'url', '/(tabs)/perfil'
             )
           )
         ),
         count(*)
    into v_messages, v_count
    from public.push_tokens pt
   where pt.user_id = v_uid;

  v_request_id := public.log_and_send_push(
    'test',
    v_title,
    v_body,
    v_messages,
    v_uid
  );

  return jsonb_build_object(
    'devices', coalesce(v_count, 0),
    'queued', v_request_id is not null,
    'requestId', v_request_id
  );
end;
$$;

revoke all on function public.admin_test_push() from public, anon;
grant execute on function public.admin_test_push()
  to authenticated, service_role;

-- Últimos envíos push con su resultado, visible solo para administradores.
create or replace function public.admin_push_logs(p_limit integer default 30)
returns table (
  id uuid,
  created_at timestamptz,
  kind text,
  title text,
  body text,
  target_count integer,
  target_name text,
  status text,
  response_status integer,
  response_body text,
  checked_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_supervisor() then
    raise exception 'Solo un administrador puede ver el registro de notificaciones.';
  end if;

  perform public.refresh_push_logs();

  return query
  select l.id,
         l.created_at,
         l.kind,
         l.title,
         l.body,
         l.target_count,
         p.full_name,
         l.status,
         l.response_status,
         l.response_body,
         l.checked_at
    from public.push_log l
    left join public.profiles p on p.id = l.target_user_id
   order by l.created_at desc
   limit greatest(1, least(coalesce(p_limit, 30), 100));
end;
$$;

revoke all on function public.admin_push_logs(integer) from public, anon;
grant execute on function public.admin_push_logs(integer)
  to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Row Level Security
-- ----------------------------------------------------------------------------

alter table public.sites enable row level security;
alter table public.profiles enable row level security;
alter table public.push_tokens enable row level security;
alter table public.push_log enable row level security;
alter table public.verification_requests enable row level security;
alter table public.checkins enable row level security;
alter table public.location_points enable row level security;
alter table public.tracking_status enable row level security;

-- Tokens push: cada usuario solo ve los suyos. La escritura se hace mediante
-- register_push_token / unregister_push_token (security definer).
drop policy if exists "push_tokens_select_own" on public.push_tokens;
create policy "push_tokens_select_own"
on public.push_tokens for select
to authenticated
using (user_id = auth.uid());

-- Sitios: todos los usuarios autenticados pueden leerlos; solo supervisores
-- pueden gestionarlos.
drop policy if exists "sites_select_authenticated" on public.sites;
create policy "sites_select_authenticated"
on public.sites for select
to authenticated
using (true);

drop policy if exists "sites_write_supervisor" on public.sites;
create policy "sites_write_supervisor"
on public.sites for all
to authenticated
using (public.is_supervisor())
with check (public.is_supervisor());

-- Perfiles: cada quien ve el suyo; los supervisores ven y editan a todo el
-- equipo. Los empleados también pueden leer el perfil de los supervisores
-- para mostrar quién les solicitó una verificación. La inserción la hace el
-- trigger con privilegios elevados.
drop policy if exists "profiles_select_own_or_supervisor" on public.profiles;
create policy "profiles_select_own_or_supervisor"
on public.profiles for select
to authenticated
using (id = auth.uid() or public.is_supervisor() or role = 'supervisor');

drop policy if exists "profiles_update_own_or_supervisor" on public.profiles;
create policy "profiles_update_own_or_supervisor"
on public.profiles for update
to authenticated
using (id = auth.uid() or public.is_supervisor())
with check (id = auth.uid() or public.is_supervisor());

-- Visitas: cada empleado crea y lee las suyas; los supervisores leen todas.
drop policy if exists "checkins_select_own_or_supervisor" on public.checkins;
create policy "checkins_select_own_or_supervisor"
on public.checkins for select
to authenticated
using (employee_id = auth.uid() or public.is_supervisor());

drop policy if exists "checkins_insert_own" on public.checkins;
create policy "checkins_insert_own"
on public.checkins for insert
to authenticated
with check (
  employee_id = auth.uid()
  and photo_path like auth.uid()::text || '/%'
  and accuracy_m is not null
  and accuracy_m > 0
  and accuracy_m <= 100000
  and latitude is not null
  and latitude between -90 and 90
  and longitude is not null
  and longitude between -180 and 180
  and location_mocked = false
  and location_captured_at is not null
);

drop policy if exists "checkins_delete_supervisor" on public.checkins;
create policy "checkins_delete_supervisor"
on public.checkins for delete
to authenticated
using (public.is_supervisor());

-- Recorrido diario: cada empleado lee sus puntos y los supervisores todos.
-- Solo se insertan puntos propios de fondo (los checkins los registra un
-- trigger); nadie los edita y solo un supervisor puede eliminarlos.
drop policy if exists "location_points_select_own_or_supervisor" on public.location_points;
create policy "location_points_select_own_or_supervisor"
on public.location_points for select
to authenticated
using (employee_id = auth.uid() or public.is_supervisor());

drop policy if exists "location_points_insert_own" on public.location_points;
create policy "location_points_insert_own"
on public.location_points for insert
to authenticated
with check (
  employee_id = auth.uid()
  and source = 'background'
  and location_mocked = false
  and client_id is not null
  and checkin_id is null
  and latitude is not null
  and latitude between -90 and 90
  and longitude is not null
  and longitude between -180 and 180
  and accuracy_m is not null
  and accuracy_m > 0
  and accuracy_m <= 100000
  and captured_at is not null
);

drop policy if exists "location_points_delete_supervisor" on public.location_points;
create policy "location_points_delete_supervisor"
on public.location_points for delete
to authenticated
using (public.is_supervisor());

-- Estado del rastreo: cada trabajador lee y reporta el suyo (upsert); los
-- supervisores ven el de todo el equipo.
drop policy if exists "tracking_status_select_own_or_supervisor" on public.tracking_status;
create policy "tracking_status_select_own_or_supervisor"
on public.tracking_status for select
to authenticated
using (user_id = auth.uid() or public.is_supervisor());

drop policy if exists "tracking_status_insert_own" on public.tracking_status;
create policy "tracking_status_insert_own"
on public.tracking_status for insert
to authenticated
with check (user_id = auth.uid());

drop policy if exists "tracking_status_update_own" on public.tracking_status;
create policy "tracking_status_update_own"
on public.tracking_status for update
to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

-- Solicitudes: el empleado ve las suyas; el supervisor ve todas y las crea.
drop policy if exists "requests_select_own_or_supervisor" on public.verification_requests;
create policy "requests_select_own_or_supervisor"
on public.verification_requests for select
to authenticated
using (employee_id = auth.uid() or public.is_supervisor());

drop policy if exists "requests_insert_supervisor" on public.verification_requests;
create policy "requests_insert_supervisor"
on public.verification_requests for insert
to authenticated
with check (
  public.is_supervisor()
  and requested_by = auth.uid()
  and exists (
    select 1 from public.profiles p
    where p.id = verification_requests.employee_id
      and p.role = 'employee'
  )
);

-- Los empleados no actualizan solicitudes directamente: el trigger de checkins
-- las completa automáticamente al recibir la evidencia fotográfica.
drop policy if exists "requests_complete_own" on public.verification_requests;

drop policy if exists "requests_update_supervisor" on public.verification_requests;
create policy "requests_update_supervisor"
on public.verification_requests for update
to authenticated
using (public.is_supervisor())
with check (public.is_supervisor());

drop policy if exists "requests_delete_supervisor" on public.verification_requests;
create policy "requests_delete_supervisor"
on public.verification_requests for delete
to authenticated
using (public.is_supervisor());

-- ----------------------------------------------------------------------------
-- Storage: bucket privado para las selfies de verificación
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('checkin-photos', 'checkin-photos', false)
on conflict (id) do update set public = false;

drop policy if exists "checkin_photos_insert_own" on storage.objects;
create policy "checkin_photos_insert_own"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'checkin-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "checkin_photos_select_own_or_supervisor" on storage.objects;
create policy "checkin_photos_select_own_or_supervisor"
on storage.objects for select
to authenticated
using (
  bucket_id = 'checkin-photos'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_supervisor()
  )
);

-- Solo un supervisor puede borrar fotos del bucket: un empleado no puede
-- eliminar ni alterar su propia evidencia después de enviarla.
drop policy if exists "checkin_photos_delete_own" on storage.objects;

drop policy if exists "checkin_photos_delete_supervisor" on storage.objects;
create policy "checkin_photos_delete_supervisor"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'checkin-photos'
  and public.is_supervisor()
);

-- ----------------------------------------------------------------------------
-- Realtime para solicitudes y visitas
-- ----------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'checkins'
  ) then
    alter publication supabase_realtime add table public.checkins;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'verification_requests'
  ) then
    alter publication supabase_realtime add table public.verification_requests;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'location_points'
  ) then
    alter publication supabase_realtime add table public.location_points;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'tracking_status'
  ) then
    alter publication supabase_realtime add table public.tracking_status;
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- Tareas programadas (pg_cron)
-- - Vence solicitudes cuyo plazo ya pasó.
-- - Envía un recordatorio push 5 minutos antes del vencimiento.
-- - Actualiza el resultado de los envíos push consultando pg_net.
-- Si pg_cron no está disponible en el proyecto, el esquema sigue aplicándose y
-- las funciones pueden llamarse manualmente.
-- ----------------------------------------------------------------------------

do $$
declare
  v_command text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      execute 'create extension pg_cron with schema extensions';
    exception when others then
      begin
        execute 'create extension pg_cron';
      exception when others then
        raise notice 'pg_cron no está disponible en este proyecto: %', sqlerrm;
      end;
    end;
  end if;

  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if to_regprocedure('cron.schedule(text,text,text)') is not null then
      perform cron.schedule(
        'ronda-expire-overdue-requests',
        '* * * * *',
        'select public.expire_overdue_requests();'
      );
      perform cron.schedule(
        'ronda-remind-due-requests',
        '* * * * *',
        'select public.remind_due_requests();'
      );
      perform cron.schedule(
        'ronda-refresh-push-logs',
        '* * * * *',
        'select public.refresh_push_logs();'
      );
    elsif to_regprocedure('extensions.schedule(text,text,text)') is not null then
      perform extensions.schedule(
        'ronda-expire-overdue-requests',
        '* * * * *',
        'select public.expire_overdue_requests();'
      );
      perform extensions.schedule(
        'ronda-remind-due-requests',
        '* * * * *',
        'select public.remind_due_requests();'
      );
      perform extensions.schedule(
        'ronda-refresh-push-logs',
        '* * * * *',
        'select public.refresh_push_logs();'
      );
    else
      raise notice 'pg_cron está instalado pero no se encontró cron.schedule; programa las tareas manualmente.';
    end if;
  end if;
end
$$;

-- Limpieza del modelo anterior: sin sedes de ejemplo ni site_id en perfiles.
-- (Si ya ejecutaste schema.sql antes, esto deja la base alineada sin sedes.)
update public.profiles set site_id = null where site_id is not null;
delete from public.sites;

-- ----------------------------------------------------------------------------
-- Permisos de tabla para los roles de la API
-- RLS decide qué filas ve cada usuario; estos GRANT solo abren la puerta.
-- Sin ellos, PostgREST responde "permission denied for table ...".
-- ----------------------------------------------------------------------------

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public
  to authenticated, service_role;
grant usage, select on all sequences in schema public
  to authenticated, service_role;

alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema public
  grant usage, select on sequences to authenticated, service_role;

-- Recarga la caché del esquema de PostgREST para que la nueva función RPC
-- admin_create_user quede disponible de inmediato para la app.
notify pgrst, 'reload schema';
