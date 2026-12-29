# GeoTrack

Verificación de ubicación y evidencia fotográfica para equipos en campo.

GeoTrack es una app móvil (Expo + React Native + TypeScript) que permite a supervisores saber dónde está su equipo en el momento en que envía una selfie. **No hay sedes ni radios fijos**: se capturan las coordenadas exactas del GPS desde donde esté la persona, junto con la precisión y la hora.

## Funcionalidades

**Empleado**
- Inicio con tu ubicación actual, coordenadas, precisión y mapa.
- Envío en 3 pasos: confirmar ubicación → foto (frontal o principal) → revisar y enviar.
- La foto se toma con la **cámara en vivo dentro de la app** (sin salir a otra app y sin opción de subir una imagen desde la galería). El trabajador puede alternar entre la **cámara frontal (selfie)** y la **cámara principal/trasera**.
- La ubicación se **vuelve a medir justo al tomar la foto** y el sello de evidencia (fecha/hora, coordenadas y precisión) se **incrusta en los píxeles del JPEG** al continuar, además de guardarse como metadatos verificables.
- **Recorrido diario en segundo plano**: con una sola aceptación inicial de ubicación «Todo el tiempo» (y permisos de notificaciones), GeoTrack registra el trayecto de cada día **solo de 7:30 a. m. a 4:45 p. m. (hora local del teléfono)**, cada ~15 segundos o 18 metros, aunque la app esté en segundo plano o cerrada. Las lecturas fuera de ese horario se descartan antes de guardarse o subirse, y la cola local también elimina puntos antiguos fuera de horario. Los puntos sin conexión se guardan en una cola local idempotente y se reenvían solos. La tarjeta **Recorrido diario** del Inicio muestra si el rastreo está activo, los puntos pendientes y el estado del **recordatorio diario a las 7:30 a. m.** («Buenos días / Abre GeoTrack para iniciar tu día»), con botones para activar el rastreo, abrir los ajustes o activar notificaciones. El rastreo continúa aunque el trabajador ignore el recordatorio.
- **Recordatorios inteligentes y estado de la jornada**: Inicio muestra un estado claro de **en horario / fuera de horario**, el resumen del día (envíos, fotos dentro del horario, pendientes y último punto) y avisos locales: a las 7:45 a. m. solo si el rastreo sigue inactivo, a las 4:30 p. m. antes del cierre y a las 5:00 p. m. con el resumen. Los avisos se cancelan o ajustan según el rastreo activo y no dependen de la red.
- **Cola offline de envíos**: si te quedas sin conexión al enviar, la foto y la ubicación se guardan en el teléfono y se reenvían automáticamente al volver la señal (al abrir la app, al volver a primer plano y cada 20 s). Cada envío usa un identificador idempotente para no duplicarse. Los rechazos definitivos del servidor (ubicación demasiado antigua o solicitud vencida) se avisan y se descartan.
- Historial con búsqueda (nota, coordenadas, tipo…) y filtros por rango de fechas (Hoy / 7 días / 30 días / Todo) y por envíos manuales o solicitudes.
- Bandeja de solicitudes de verificación con tiempo límite y **recordatorio push** automático 5 minutos antes del vencimiento; las solicitudes vencidas se marcan solas como vencidas.
- **Notificaciones push** cuando un administrador te solicita una ubicación o una foto: suena/avisa aunque la app esté cerrada y, al tocar el aviso, abre la pestaña **Solicitudes**. En **Perfil → Notificaciones** se ve si el dispositivo está activo y se puede reintentar o abrir los ajustes.
- **Ubicación obligatoria y ligada a la foto:**
  - La foto se toma con la **cámara en vivo** y la ubicación se vuelve a medir en ese instante. Se intenta una precisión ≤ 50 m; si el dispositivo no logra esa señal, se envía una **ubicación aproximada** (redondeada y con su precisión real) para que el envío nunca se bloquee. La evidencia queda ligada a las coordenadas, hora, precisión y persona que la envió.
  - El trabajador solo ve sus propios envíos y solicitudes (aislamiento por RLS y carpeta propia en Storage). No puede editar ni borrar su evidencia después de enviarla.

**Administrador (supervisor)** — interfaz propia, distinta a la del trabajador:
- **Mapa del equipo**: mapa interactivo que se puede arrastrar y hacer zoom, con un punto por la última ubicación enviada de cada persona. Al tocar un punto o una persona se ve su última foto, coordenadas, precisión, hora, solicitudes pendientes, última señal GPS y el estado del rastreo en segundo plano (por ejemplo, «Rastreo inactivo: falta permiso de segundo plano»). El panel ordena primero a los inactivos y sin señal, incluye búsqueda, filtros (todos, inactivos, sin señal, pendientes, activos), alertas accionables del equipo y un botón para **solicitar foto** sin salir del mapa.
- **Recorridos**: una pestaña propia con **un mapa independiente por trabajador y por día** (si hay 2 trabajadores verás 2 mapas). El trayecto, la distancia, la duración y los puntos GPS cubren solo el horario laboral **7:30 a. m. – 4:45 p. m. (hora local)**; las fotos tomadas fuera de ese horario se conservan como marcadores de evidencia. Cada tarjeta tiene un mapa a sangre estilo navegador (Uber/Rappi): teselas oscuras con nombres, ruta luminosa con borde, halo y núcleo suavizado, marcador de **Inicio** (menta), **Fin** (cian) con pulso cuando el rastreo está activo, **miniaturas circulares de las fotos** tocables para abrir el detalle y botón para recentrar el recorrido. Debajo, barra de viaje con distancia, duración, puntos GPS, hora de inicio y fin, fotos y el estado del rastreo del teléfono. Incluye selector de día (Hoy, Ayer y días anteriores hasta 30), actualización en tiempo real y aviso claro cuando falta el permiso de segundo plano o la ubicación del teléfono está apagada.
- **Recorridos avanzados**: resumen por trabajador, **paradas y tiempos** (estancias de 5 minutos o más dentro de ~45 m), **línea de tiempo del día** (inicio, paradas, fotos —también las de fuera de horario como evidencia— y fin), **comparación con el día anterior** y exportación del recorrido en **CSV o PDF sin fotografías**.
- **Panel y fotos**: todos los envíos recibidos con un **panel de indicadores** (envíos, porcentaje de solicitudes respondidas a tiempo, tiempo medio de respuesta, porcentaje de GPS aproximado y actividad por trabajador), filtros por **rango de fechas** (Hoy / 7 días / 30 días / Todo), búsqueda por trabajador, nota, coordenadas o tipo, y filtro por persona. Cada usuario guarda sus fotos en su carpeta privada de Storage (`<userId>/…`). Al abrir una foto se ve el detalle completo y el administrador puede eliminarla (registro + foto).
- **Métricas y reportes de cumplimiento**: indicadores de **puntualidad**, **cumplimiento del rastreo** (días con recorrido en horario sobre días laborables transcurridos) y **tiempo en ruta** (medio y total), por equipo o por trabajador. Exporta el reporte de desempeño en **CSV o PDF** por trabajador y rango de fechas, con resumen y detalle diario sin fotografías.
- **Notificaciones push de nuevas ubicaciones**: cada vez que un trabajador envía su ubicación, los teléfonos de los administradores reciben un aviso aunque la app esté cerrada. Se distingue el origen: **«Respuesta a solicitud recibida»** cuando responde a una solicitud y **«Nueva ubicación recibida»** cuando es un envío manual. Al tocar el aviso se abre directamente el **detalle del envío**. Se activa al iniciar sesión como administrador y aceptar el permiso de notificaciones (en **Perfil → Notificaciones** se ve el estado).
- **Alertas proactivas al administrador**: avisos push en el canal de alertas cuando un trabajador no inició el rastreo a las 7:45 a. m. (lun–vie), cuando su rastreo figura activo pero lleva más de 90 minutos sin señal en horario, cuando una solicitud vence sin respuesta y un **resumen diario del equipo** a las 5:00 p. m. locales. Se calculan con la zona horaria guardada de cada usuario, no repiten el mismo aviso el mismo día y se complementan con las alertas del mapa del equipo.
- **Diagnóstico push** en **Perfil → Diagnóstico de notificaciones**: botón para **enviar una notificación de prueba** al propio administrador y registro de los últimos envíos (ubicaciones, solicitudes, recordatorios y pruebas) con su estado (`En cola`, `Entregada`, `Parcial`, `Fallida`, `Sin dispositivos`, etc.) consultando la respuesta de Expo Push.
- **Solicitudes**: todas las verificaciones pedidas al equipo, con estado, aviso de recordatorio enviado y acceso a la foto de respuesta. El administrador puede crear nuevas, cancelar las pendientes y eliminar solicitudes del historial. Las solicitudes vencidas pasan automáticamente a `expired` mediante `pg_cron`.
- **Usuarios**: CRUD completo desde la app — lista y búsqueda de cuentas, creación con nombre, usuario corto (sin correo), contraseña y rol (trabajador o administrador), edición de nombre/usuario/rol, restablecimiento de contraseña y eliminación de la cuenta junto con su historial y fotos.
- **Exportar historial (PDF o Excel/CSV)**: desde **Panel y fotos** puedes exportar el historial de una persona o una **exportación global del equipo**, ambos respetando el rango de fechas elegido; desde **Usuarios** → “Exportar historial” se exporta todo el historial de esa persona. Incluye **todo** el historial (no solo lo cargado en pantalla): trabajador, usuario, fecha y hora de envío, hora de captura GPS, coordenadas, precisión y si fue precisa o aproximada, origen (manual o solicitud), quién la pidió, plazo asignado, si respondió dentro o fuera del plazo, minutos de respuesta, notas y enlace al mapa. No incluye las fotografías. En el móvil abre el menú para guardar/compartir el archivo; en la web el CSV se descarga y el PDF se abre en el diálogo de impresión para “Guardar como PDF”.
- Solicitud de verificación con instrucción y tiempo límite (15/30/60 min) desde el mapa o desde Usuarios.
- En el detalle de un envío el administrador puede eliminar la evidencia; los trabajadores no pueden editar ni borrar sus propios envíos.
- **Trazabilidad por persona**: cada tarjeta muestra nombre y usuario corto (`@usuario`), las solicitudes se enlazan con la foto que las respondió (con instrucción, quién la pidió, plazo y hora de respuesta) y el estado push indica si esa persona tiene un dispositivo activo para recibir avisos.
- Funciona también en **navegador/PC** (`npx expo start --web` o export web) con diseño responsivo.

**Acceso**
- El login usa un **usuario corto** (ej. `santiago.calvete`), no un correo. Acepta **ñ y tildes** (ej. `javier.niño` se guarda y se muestra así). Internamente Supabase Auth exige un correo ASCII, así que se traduce a `<usuario sin tildes>@ronda.local` (`javier.nino@ronda.local`): dos usuarios que solo cambien en la tilde comparten correo interno y no pueden coexistir.

**Identidad GeoTrack y HUD**
- Marca **GeoTrack** con nuevo logo (pin luminoso con ruta y nodos, gradiente menta/cian) en icono de app, icono adaptativo, splash, login, cabeceras y sello de evidencia.
- HUD global renovado: fondo con retícula y halos de telemetría, cabeceras con marca y estado, tarjetas con escuadras y acentos luminosos, chips, badges, métricas y mapas con paleta azul medianoche + menta/cian.
- **HUD v2**: pantalla de arranque animada, login de dos columnas en escritorio, barra de pestañas con degradado y píldora activa, tarjetas de indicadores con acento de color, hojas modales con degradado, marco de cámara con escuadras y obturador luminoso, y mapa del equipo desplazable en móvil con la ficha del trabajador y la lista completa del equipo.
- La build **1.2.0** (versionCode 8) aplica el nombre visible **GeoTrack** y el icono nuevo en Android/iOS. Se conservan `app.ronda.mobile`, slug/scheme, proyecto EAS, tarea `ronda-route-location` y correos `@ronda.local` para no romper actualizaciones, notificaciones push ni cuentas existentes.

**Avisos de actualización**
- Al abrir la app (y al volver a primer plano) se comprueba si hay una versión nueva y se muestra el aviso **“Nueva actualización disponible”**.
- Las mejoras de JavaScript/UI llegan por **OTA (EAS Update)** y se aplican con “Actualizar ahora” sin descargar ningún APK.
- Si hay un **APK nuevo** publicado, el aviso **“Descargar e instalar”** lo descarga dentro de la propia app (con barra de progreso) y abre el instalador de Android; si no, abre el enlace de descarga.
- En **Perfil → Actualizaciones** se ve la versión/build instalados y hay un botón **Buscar actualizaciones**.

**Modo demo**
- Funciona sin backend ni cuentas (solo si Supabase no está configurado).
- Datos de ejemplo persistidos en el dispositivo con AsyncStorage.
- La sesión demo entra como administradora para explorar mapa, fotos, solicitudes y usuarios.
- Ubicación simulada cerca de Bucaramanga para explorar la app sin moverte.
- Fotos tomadas con la cámara en vivo, guardadas localmente.

## Requisitos

- Node.js 20+ (probado con Node 24).
- Expo Go en tu teléfono (Android/iOS) o un emulador.
- Opcional: un proyecto de Supabase para el modo conectado.

## Empezar en 2 minutos (modo demo)

```bash
npm install
npx expo start
```

Escanea el QR con Expo Go. En la pantalla de inicio de sesión elige **Explorar demo sin cuenta**.

> El modo demo usa ubicación simulada. Si abres la cámara, la foto se guarda solo en tu dispositivo; no se envía a ningún servidor.

## Montar el entorno de pruebas (staging)

Antes de producción usa un **proyecto Supabase separado solo para pruebas**. Nunca apuntes las pruebas al proyecto de producción.

1. Crea un proyecto de Supabase llamado, por ejemplo, `ronda-staging`.
2. En **SQL Editor**, ejecuta [`supabase/schema.sql`](supabase/schema.sql) completo. (`seed.sql` ya no crea sitios; es opcional.) También puedes aplicarlo sin abrir el editor con `npm run db:push` (ver *Automatizar Supabase y la publicación*).
3. Crea las cuentas indicando exactamente la lista (no se crean usuarios por defecto):

```bash
# Copia .env.admin.example como .env.admin y rellena:
#   SUPABASE_URL
#   SUPABASE_SERVICE_ROLE_KEY  (Project Settings > API Keys > secret key; solo para este script)
RONDA_USERS='[{"username":"santiago.calvete","fullName":"Santiago Calvete","role":"supervisor","password":"..."},{"username":"papita0204","fullName":"Trabajador","role":"employee","password":"..."}]' npm run setup:test-users
```
   El script es idempotente: si lo repites, actualiza contraseña, nombre y rol de esas cuentas. Añade `RONDA_DELETE_OTHER_USERS=1` para eliminar cualquier otra cuenta de auth que no esté en la lista. La `service_role` key **nunca** debe ir en `.env.local` ni en la app.
   También puedes gestionar usuarios directamente desde la app con la cuenta administradora (**Usuarios → Nuevo / Editar / Eliminar**), sin usar la `service_role`.
4. Copia `.env.example` como `.env.local` y rellena las claves públicas del proyecto de staging, dejando `EXPO_PUBLIC_APP_ENV=staging`.
5. Arranca con caché limpia: `npx expo start -c`. La pantalla de login y el perfil muestran el aviso **“Entorno de pruebas”**; con Supabase configurado el acceso al modo demo se oculta.
6. No hay sedes que configurar: cada persona envía su ubicación real desde donde esté.

> **Importante:** si tu proyecto Supabase ya existía, vuelve a aplicar `supabase/schema.sql` completo (con `npm run db:push` o en el SQL Editor). Añade `profiles.username`, las funciones RPC `admin_create_user`, `admin_update_user` y `admin_delete_user`, la política para que solo un supervisor elimine envíos y recarga la caché de PostgREST. Puedes comprobar que todo está aplicado con `npm run db:push -- --verify`. Sin eso el login por usuario sigue funcionando, pero crear/editar/eliminar cuentas desde la app mostrará un aviso pidiendo ejecutar el esquema.

## Compilar e instalar la app real (sin Expo Go)

La app ya tiene identidad propia (nombre visible **GeoTrack**, icono, splash y paquete interno `app.ronda.mobile`), así que el build que instalen tus compañeros es una app independiente y **100 % online**: todo se guarda en tu proyecto de Supabase, no en el teléfono ni en servidores de Expo.

Requisitos previos:
- Cuenta gratuita en [expo.dev](https://expo.dev).
- Proyecto Supabase de staging con `schema.sql` ejecutado.
- Claves públicas registradas en EAS (una vez):

```bash
npx eas-cli@latest login
npx eas-cli@latest env:set --name EXPO_PUBLIC_SUPABASE_URL --value https://tu-proyecto.supabase.co --environment preview --visibility plaintext
npx eas-cli@latest env:set --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --value sb_publishable_xxx --environment preview --visibility plaintext
```

> Las claves `EXPO_PUBLIC_*` son públicas por diseño (viajan dentro del APK); la seguridad real son RLS y los triggers de Supabase. La `service_role` nunca entra aquí.

### Android: APK para enviar por WhatsApp/Drive

```bash
npm run build:android
```

EAS compila en la nube y al terminar entrega un enlace de descarga del **APK**. Descárgalo, guárdalo en Drive/WhatsApp y compártelo. Quien lo reciba solo activa “Instalar apps desconocidas” y abre el archivo. La app queda con su icono, sin Expo Go y sin necesitar la PC.

### iPhone: TestFlight (requiere cuenta Apple Developer)

Apple no permite instalar un archivo suelto en iPhone sin su programa de desarrollador (99 USD/año). El camino práctico es TestFlight:

1. Inscribe tu Apple ID en [developer.apple.com/programs](https://developer.apple.com/programs) (individual sirve).
2. Compila con el perfil de staging para iOS: `npm run build:ios`.
3. Sube el build a App Store Connect: `npx eas-cli@latest submit --profile ios-preview --platform ios`.
4. En App Store Connect → TestFlight, agrega los correos de los probadores (prueba interna: hasta 100 personas con acceso a App Store Connect; externa: enlace público tras una revisión breve).
5. Cada persona instala **TestFlight** desde la App Store y acepta la invitación. Las builds de TestFlight caducan a los 90 días, así que se recompila periódicamente.

Para producción real (Play Store/App Store) se usan los perfiles `production` con un proyecto Supabase de producción separado.

### Avisos de actualización (OTA + APK nuevo)

La app incluye `expo-updates` y un comprobador de versiones propios (`src/context/UpdateProvider.tsx`, `src/lib/updates.ts`) para avisar dentro de la app cuando hay algo nuevo que instalar:

1. **Actualizaciones OTA (solo cambios de JS/UI, sin reinstalar el APK)**: al abrir la app se consulta el canal de EAS Update y, si hay una actualización publicada, aparece **“Nueva actualización disponible” → “Actualizar ahora”** (descarga y reinicia la app). Se publica con:

   ```bash
   EAS_NO_VCS=1 npx eas-cli@latest update --channel preview --environment preview --message "Mejoras de la app"
   ```

   Los builds `preview` usan el canal `preview`, `production` el canal `production` y `ios-preview` el canal `ios-preview` (ya configurados en `eas.json`). Cada build debe instalarse una vez con la versión que incluye `expo-updates` para recibir OTA a partir de ahí.

2. **APK nuevo (cambios nativos)**: el aviso **“Nueva actualización disponible” → “Descargar e instalar”** aparece cuando el manifiesto público indica una versión mayor que la instalada. Al pulsarlo, la app:
   - descarga el APK en su caché mostrando una barra de progreso (unos 120 MB);
   - abre el **instalador de Android** con `File.preview` (permiso `REQUEST_INSTALL_PACKAGES` en `app.json`); solo hay que pulsar **Instalar** y se conservan fotos, solicitudes y sesión;
   - si el instalador no estuviera disponible, abre el enlace de descarga en el navegador.

   El manifiesto es un JSON en Supabase Storage (bucket público `app-releases`, archivo `latest.json`). Para publicarlo tras un build:

   ```bash
   # 1) Sube la versión en app.json (ej. "version": "1.0.1") y compila:
   npm run build:android
   # 2) Publica el manifiesto con el último APK preview terminado:
   npm run release:publish
   # Opcional: añade notas visibles en el aviso:
   npm run release:publish -- --notes "Incluye cámara principal y aviso de actualizaciones"
   ```

   `npm run release:publish` lee `.env.admin` (solo local), crea el bucket si no existe y sube `latest.json` con `version`, `apkUrl`, `notes` y `publishedAt`. Si prefieres indicar el APK manualmente: `-- --apk-url https://... --version 1.0.1`. La URL del manifiesto se puede cambiar con `EXPO_PUBLIC_UPDATE_MANIFEST_URL`.

3. En **Perfil → Actualizaciones** (solo app nativa) se muestra la versión y build instalados, además del botón **Buscar actualizaciones** con resultado “Tienes la última versión instalada” o el aviso correspondiente. En la web la app siempre carga la última versión al recargar, así que no muestra esa sección.

### Notificaciones push (solicitudes y ubicaciones recibidas)

**Al trabajador:** cuando un administrador solicita una verificación, un trigger de Postgres (con la extensión `pg_net`, ya incluida en `schema.sql`) llama a la API de Expo Push y envía a los teléfonos registrados del trabajador:

> **El administrador te ha solicitado tu ubicación**

Al tocar la notificación se abre **Solicitudes**.

**Al administrador:** cada vez que un trabajador envía su ubicación con foto, el trigger `checkins_notify_push` envía un push a todos los teléfonos con token de usuarios con rol administrador, distinguiendo el origen:

> **Respuesta a solicitud recibida**  
> El trabajador: *Nombre del trabajador* respondió a una solicitud con su ubicación.

o

> **Nueva ubicación recibida**  
> El trabajador: *Nombre del trabajador* ha enviado su ubicación.

Al tocar la notificación se abre directamente el **detalle del envío** (`/visita/<id>`).

**Recordatorios y vencimiento:** cada minuto, `pg_cron` ejecuta `expire_overdue_requests()` (marca como `expired` las solicitudes pendientes cuya fecha límite pasó), `remind_due_requests()` (envía un recordatorio push al trabajador cuando faltan ≤ 5 minutos para el vencimiento, sin duplicarlo gracias a `verification_requests.reminded_at`) y `refresh_push_logs()` (consulta `pg_net` y actualiza el estado de cada envío en `push_log`).

Si la app está abierta, al recibir cualquiera de los dos avisos se refrescan los datos. Cada teléfono registra su token al iniciar sesión (trabajador o administrador) y lo elimina al cerrar sesión. El estado de dispositivos activos por trabajador se ve en **Mapa**, **Solicitudes**, **Usuarios** y **Perfil**; el administrador ve su propio estado push y el diagnóstico completo en **Perfil → Notificaciones / Diagnóstico de notificaciones**.

**Requisitos para que funcione en Android (una sola vez, en staging):**

1. Crea un proyecto en [Firebase Console](https://console.firebase.google.com) y registra la app Android con el paquete `app.ronda.mobile`.
2. En **Configuración del proyecto → Cuentas de servicio**, genera una clave privada JSON y súbela en EAS:
   - En [expo.dev](https://expo.dev): **Proyecto → Credentials → Android → FCM V1 service account key → Add a service account key**, o
   - con `EAS_NO_VCS=1 npx eas-cli@latest credentials --platform android`, elige el perfil de build y **Google Service Account → FCM V1**.
   - **No subas esa clave JSON al repositorio.**
3. Descarga `google-services.json` del proyecto Firebase, guárdalo en la raíz local (`./google-services.json`, ignorado por `.gitignore` para no exponer la API key en GitHub) y súbelo a EAS como variable de archivo secreta (`app.config.js` la toma automáticamente en cada build):

   ```bash
   npx eas-cli@latest env:set --name GOOGLE_SERVICES_JSON --value ./google-services.json --type file --visibility secret --environment preview
   ```

4. Vuelve a compilar e instalar el APK: `npm run build:android` (o `npm run release:android` si quieres publicar el manifiesto de actualización). `expo-notifications` es un módulo nativo: una build anterior no recibe push.
5. En el teléfono del trabajador, inicia sesión y acepta **Permiso de notificaciones**. En **Perfil → Notificaciones** debe aparecer “Notificaciones activas” y en el panel admin verás “Push activo”. Haz lo mismo en el teléfono del administrador para que reciba los avisos de ubicaciones recibidas.
6. Prueba: desde el admin envía una solicitud y comprueba que el aviso llega al trabajador con la app abierta, en segundo plano y cerrada, y que al tocarlo se abre **Solicitudes**. Después envía una ubicación desde el trabajador y comprueba que al administrador le llega el aviso correspondiente («Respuesta a solicitud recibida» o «Nueva ubicación recibida») y que al tocarlo se abre el **detalle del envío**. En **Perfil → Diagnóstico de notificaciones** puedes enviar una notificación de prueba y revisar el estado de entrega de los últimos envíos.

> Sin los pasos 1–3, la app compila pero `getExpoPushTokenAsync` no obtiene token y el panel mostrará “Sin push” para esa persona; las solicitudes seguirán apareciendo en tiempo real al abrir la app. En iPhone/TestFlight también hace falta configurar APNs en EAS (cuenta Apple Developer).

### Automatizar Supabase y la publicación (sin SQL Editor)

Los cambios de base de datos (columnas, RPC, políticas) se aplican solos con la Management API de Supabase usando un **Personal Access Token** (PAT). Se configura una sola vez:

1. Entra en [supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens) y crea un token (por ejemplo `ronda-local`).
2. Añádelo a `.env.admin` (ignorado por git):

   ```bash
   SUPABASE_ACCESS_TOKEN=sbp_xxxxxxxxxxxxxxxxxxxx
   ```

3. Ya puedes aplicar o verificar el esquema cuando quieras:

   ```bash
   npm run db:push              # aplica supabase/schema.sql y verifica columnas, RPC y políticas
   npm run db:push -- --verify  # solo verifica, sin modificar nada
   ```

Y para publicar una versión Android completa con **un solo comando** (aplica esquema → compila APK en EAS → publica el aviso de actualización):

```bash
npm run release:android
npm run release:android -- --notes "Qué incluye esta versión"
```

Si falta el token o la sesión de EAS, el script se detiene indicando el paso exacto. Así ya no hace falta volver a abrir el SQL Editor tras cada cambio.

## Conectar Supabase

1. Crea un proyecto en [supabase.com](https://supabase.com).
2. En **SQL Editor**, ejecuta [`supabase/schema.sql`](supabase/schema.sql) completo (o `npm run db:push`). Crea tablas, RLS, el bucket privado `checkin-photos`, triggers y realtime. El script es idempotente: **si ya tenías el proyecto, vuelve a ejecutarlo** para aplicar las columnas y el trigger de validación de ubicación.
3. Crea los usuarios en **Authentication → Users**. Puedes usar “Add user” con email/contraseña y añadir `full_name` en _User metadata_ (el trigger crea el perfil automáticamente) o usar `npm run setup:test-users` para el entorno de staging. En la app el acceso diario es con el usuario corto (`perfil.username`), cuya cuenta interna es `<usuario>@ronda.local`.
4. Marca los supervisores con `update public.profiles set role = 'supervisor' where email = '...';`.
5. Copia `.env.example` a `.env.local` y rellena:

```bash
EXPO_PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxx
EXPO_PUBLIC_APP_ENV=production
```

7. Reinicia el bundler para cargar las variables:

```bash
npx expo start -c
```

Con Supabase configurado, la app usa GPS real, inicia sesión con **usuario/contraseña** y guarda las fotos en un bucket privado; se muestran mediante URLs firmadas temporales.

### Usar el panel de administración en PC (web)

```bash
npx expo start --web
# o genera una build estática:
npx expo export --platform web
```

Abre la URL en el navegador e inicia sesión con tu usuario administrador. Verás las pestañas **Mapa, Recorridos, Fotos, Solicitudes, Usuarios y Perfil**, con el mapa Leaflet interactivo dentro de un iframe. En Android/iOS la app usa el mismo mapa en un WebView. Para publicar la web en hosting (por ejemplo EAS Hosting) ejecuta `npx eas-cli@latest hosting:deploy` tras exportar; recuerda configurar las variables `EXPO_PUBLIC_*` en el entorno de build web.

### Seguridad y privacidad

**Ubicación obligatoria y ligada a la foto**
- Al pulsar el disparador se vuelve a pedir una posición **nueva**; si no hay permiso, los servicios de ubicación están apagados o el sistema reporta GPS simulado, la app **no guarda la foto ni deja continuar**. Si hay ubicación pero no alcanza ±50 m, se usa una lectura de red o la última posición reciente, se redondean las coordenadas y se marca como **ubicación aproximada** para no bloquear el envío.
- La evidencia muestra un sello con fecha/hora, coordenadas (exactas o aproximadas) y precisión medidas en ese momento.
- Si pasan más de 10 minutos entre la foto y el envío, la app pide repetirla para que la ubicación siga siendo válida.

**Validación en el servidor (no se confía en el cliente)**
- Un trigger `BEFORE INSERT` valida las coordenadas, acepta precisión precisa (≤ 50 m) o aproximada (hasta 100000 m), rechaza GPS simulado y ubicaciones de más de 10 minutos; ignora cualquier `distance_m`/`inside_geofence` heredado y limpia `site_id`.
- La ruta de la foto debe empezar por el `user_id`; la política RLS impone además rango de precisión válido, coordenadas válidas y `location_mocked = false`.
- No hay políticas de `UPDATE` para envíos: una vez registrada, la evidencia no se puede alterar desde la app. Solo un supervisor puede `DELETE` (desde el detalle de la foto), y esa acción borra también la foto del bucket.
- **RLS activo** en todas las tablas: un empleado solo ve sus propios registros; un supervisor ve a todo su equipo.
- La gestión de usuarios desde la app usa funciones `SECURITY DEFINER` (`admin_create_user`, `admin_update_user`, `admin_delete_user`) que validan en Postgres que quien llama sea supervisor, aplican el formato del usuario, la contraseña mínima, evitan duplicados y protegen contra quedarse sin administradores. La app nunca lleva la `service_role`.
- El rol de un empleado está protegido por trigger: no puede autoascenderse.
- Las fotos viven en un bucket **privado**; solo el dueño y los supervisores pueden firmar URLs para verlas.
- Realtime respeta RLS (las suscripciones usan el token del usuario).
- **Rastreo en segundo plano**: `expo-task-manager` + `expo-location` registran la tarea global `ronda-route-location` desde el inicio del bundle (funciona también cuando Android arranca el proceso en segundo plano). En Android se muestra la notificación obligatoria del servicio en primer plano («GeoTrack está registrando tu recorrido») y se declaran `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION` y el plugin de `expo-location`; en iOS se declaran los textos de permiso «Siempre» y `UIBackgroundModes: location/fetch`. Los puntos se validan en el servidor (`prepare_location_point`), se enlazan a cada check-in con un trigger y se suben mediante un índice único `(employee_id, client_id)` que evita duplicados. `location_points` y `tracking_status` tienen RLS: cada trabajador solo inserta/lee sus propios puntos y su estado; solo un supervisor lee los de todo el equipo y puede borrar puntos. El rastreo se inicia una sola vez tras conceder el permiso; si falta el permiso de segundo plano, el administrador lo ve como «Rastreo inactivo: falta permiso de segundo plano».

**Qué se puede y qué no se puede garantizar**
- La posición es la que reporta el GPS del teléfono en ese instante; puede tener un error de pocos metros según la precisión indicada (±).
- La detección de GPS falso (`mocked`) es la que reporta el sistema operativo: funciona en Android y es **mejor esfuerzo**. Un dispositivo rooteado con herramientas avanzadas podría intentar evadirla.
- **Límites del sistema operativo**: el rastreo continuo no puede iniciarse antes de abrir GeoTrack por primera vez y conceder el permiso «Todo el tiempo». Tampoco hay rastreo si el trabajador nunca concede el permiso, si apaga la ubicación/servicios, si fuerza la detención de la app o si el fabricante mata agresivamente el servicio en segundo plano. En Android conviene desactivar además la optimización de batería para GeoTrack. El recordatorio de las 7:30 a. m. es una notificación local amable: requiere permiso de notificaciones y no bloquea ni reinicia el rastreo.
- Para un nivel de assurance alto (por ejemplo, auditoría o nómina) añade **Play Integrity / DeviceCheck**, detección de root, liveness en la selfie y revisión humana de casos dudosos. Ninguna app puede demostrar al 100% la ubicación física solo con GPS.

## Scripts

```bash
npm run start       # servidor de desarrollo
npm run android     # abrir en Android
npm run ios         # abrir en iOS (macOS)
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint
```

Diagnóstico de dependencias:

```bash
npx expo-doctor
```

## Estructura

```
src/
  app/                 # rutas de Expo Router
    _layout.tsx        # stack raíz + AppProvider
    index.tsx          # redirección inicial
    login.tsx          # inicio de sesión y acceso a demo
    (tabs)/
      _layout.tsx      # pestañas según rol (admin vs trabajador)
      index.tsx        # Mapa del equipo (admin) / Inicio (trabajador)
      recorridos.tsx   # Recorridos diarios por trabajador (solo admin)
      fotos.tsx        # Fotos del equipo (solo admin)
      usuarios.tsx     # Usuarios y alta de cuentas (solo admin)
      historial.tsx    # Historial (trabajador)
      solicitudes.tsx  # Solicitudes (vista admin o trabajador)
      perfil.tsx       # Perfil y privacidad
    checkin.tsx        # flujo modal de envío de ubicación (3 pasos)
    visita/[id].tsx    # detalle de un envío
  screens/             # pantallas Admin* y Worker*
  components/          # UI reutilizable, mapa nativo/web, modal, filas
  context/             # AppProvider (estado global)
  hooks/               # useApp, useLocationSnapshot
  lib/
    types.ts           # tipos de dominio
    geo.ts             # formato de coordenadas, fechas y enlaces a mapas
    routes.ts          # agrupación por día, distancia, duración y textos de rastreo
    route-tracking.ts  # tarea de ubicación en segundo plano, cola y recordatorio 7:30
    supabase.ts        # cliente, consultas y storage
    demo.ts            # backend local del modo demo
  theme.ts             # tokens de diseño
supabase/
  schema.sql           # tablas, RLS, storage, realtime
  seed.sql             # instructivo de roles (sin sedes de ejemplo)
```

## Notas técnicas

- **Expo SDK 58**, React Native 0.88, React 19.3, Expo Router 58.
- No hay carpetas `ios/` ni `android/`: se generan con Continuous Native Generation. No las edites a mano.
- El mapa usa **Leaflet** (open source) incrustado con HTML propio y teselas gratuitas de **Esri World Dark Gray Canvas** (base + capa de nombres) con tinte azul medianoche para integrarse al HUD. Si el proveedor falla, se cae automáticamente a **OpenStreetMap** (`tile.openstreetmap.de`) oscurecido con filtro CSS. No requiere API key, cuenta ni tarjeta; en Android/iOS va dentro de un WebView y en web, dentro de un iframe. Con `EXPO_PUBLIC_MAP_KEY` (opcional) se usa **CARTO Dark Matter** con una clave propia. Requiere internet para cargar las teselas.
- Atribución: el mapa muestra «Tiles © Esri — Esri, HERE, Garmin, © OpenStreetMap contributors» (o la del proveedor activo). Para producción con volumen alto conviene un plan/teselas propias (Esri, CARTO, MapTiler) o autohospedadas.
- Los mapas ya no evalúan geocercas: cada envío se valida por precisión (≤ 50 m precisa; si no, aproximada redondeada), coordenadas válidas, antigüedad y detección de ubicación simulada, tanto en cliente como en Postgres.
- Las solicitudes vencidas se marcan como `expired` en modo demo. En Supabase se marcan automáticamente cada minuto con `pg_cron` (`expire_overdue_requests`); los recordatorios push 5 minutos antes del vencimiento (`remind_due_requests`) y la actualización del estado de los envíos (`refresh_push_logs`) también están programados con `pg_cron` en `supabase/schema.sql`. Si `pg_cron` no estuviera disponible, el esquema se aplica igualmente y las funciones pueden llamarse a mano.
- La cola offline usa `AsyncStorage` para la cola y `expo-file-system` (`File`/`Directory`) para conservar una copia de la foto en documentos de la app. El backend impone una antigüedad máxima de 10 minutos para la ubicación capturada, así que un envío encolado más tiempo del permitido se rechazará con un aviso al reintentarlo.
- El sello de evidencia se muestra sobre la foto y además se **incrusta en el JPEG** con `react-native-view-shot` al continuar desde la vista previa (si la captura fallara, se envía la foto original con el sello visual y `photo_watermarked=false`). Es un módulo nativo nuevo: requiere la build 1.0.5 o superior (no entra por OTA sobre 1.0.4).
- El **recorrido diario** usa `expo-task-manager` + `expo-location` en segundo plano y `expo-file-system`/`AsyncStorage` para la cola local; es un módulo nativo nuevo que requiere la build **1.1.0** (versionCode 7) o superior, no entra por OTA sobre 1.0.5. El rastreo usa intervalos de 15 s / 18 m con precisión alta, guarda cada lectura con un `client_id` determinista y la sube en lotes; el punto del check-in lo crea un trigger del servidor. El horario del trayecto se aplica en la tarea de fondo (solo acepta lecturas entre 07:30 y 16:45 hora local, inclusive), en la cola local, en el modo demo y en la vista de **Recorridos**; el recordatorio diario se programa con `expo-notifications` (trigger DAILY 7:30, canal Android `recordatorios`) y se cancela al cerrar sesión. Los cambios de esquema nuevos (`location_points`, `tracking_status`, triggers `prepare_location_point`, `log_checkin_location_point`, políticas y publicación realtime) se aplican con `npm run db:push`.
- **GeoTrack 1.2.0 (versionCode 8 / build iOS 3)**: renombrado visible a GeoTrack, logo nuevo, splash ajustado y HUD global (`theme.ts`, `HudBackdrop`, `BrandMark`, `AppHeader`, `AdminHeader`, `ui.tsx`, login, inicio, mapas y recorridos). El nombre e icono son cambios nativos: requieren instalar el APK 1.2.0; las mejoras visuales de JS también se pueden entregar por OTA cuando la build base las incluya. `app.json` mantiene `slug: ronda`, `scheme: ronda`, `app.ronda.mobile` y `expo.owner` para conservar el canal de actualización y datos.

## Limitaciones conocidas / siguientes pasos

- **Rastreo en segundo plano**: hace falta conceder una vez el permiso de ubicación «Todo el tiempo» (en Android 11+ se abre la pantalla de ajustes) y, en algunos fabricantes, desactivar la optimización de batería. Si el sistema operativo mata el servicio o el usuario fuerza la detención, el rastreo se detiene y el panel lo refleja como inactivo. La app no puede saltarse esas restricciones del sistema.
- La detección de GPS simulado es del sistema operativo y mejor esfuerzo; para alta seguridad conviene añadir atestación de dispositivo y liveness.
- La exportación usa `expo-print` y `expo-sharing` (módulos nativos incluidos desde la build 1.0.4); el sello incrustado usa `react-native-view-shot` (incluido desde la build 1.0.5). Los recorridos diarios usan `expo-task-manager` + `expo-location` en segundo plano (build 1.1.0). Los cambios de esquema (`client_id` y `photo_watermarked` en `checkins`, `reminded_at` en `verification_requests`, `push_log`, `admin_test_push`, `admin_push_logs`, `remind_due_requests`, `refresh_push_logs`, `location_points`, `tracking_status` y las tareas `pg_cron`) se aplican con `npm run db:push`.
- Las notificaciones push de solicitudes y de ubicaciones recibidas dependen de la API de Expo Push y de FCM V1 (Android) / APNs (iOS). Si el teléfono no tiene el permiso de notificaciones o no hay token registrado, las solicitudes siguen apareciendo en tiempo real al abrir la app y los administradores ven los envíos en Fotos al refrescar.

## Licencia

Uso interno / prototipo. Ajusta la licencia según tu organización.
