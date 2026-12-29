export type Role = 'employee' | 'supervisor';
export type RequestStatus = 'pending' | 'completed' | 'expired';
export type CheckinSource = 'manual' | 'request';
export type AppMode = 'demo' | 'remote';

export type Profile = {
  id: string;
  fullName: string;
  /** Usuario corto para iniciar sesión (ej. santiago.calvete). */
  username: string;
  email: string;
  role: Role;
  phone?: string | null;
  avatarUrl?: string | null;
};

export type CreateUserInput = {
  fullName: string;
  username: string;
  password: string;
  role?: Role;
};

export type UpdateUserInput = {
  id: string;
  fullName: string;
  username: string;
  role: Role;
  /** Si se omite o va vacía, se conserva la contraseña actual. */
  password?: string;
};

export type MapMarkerKind = 'pin' | 'start' | 'end' | 'photo';

export type MapMarker = {
  id: string;
  latitude: number;
  longitude: number;
  label?: string;
  color?: string;
  selected?: boolean;
  /** Estilo especial del marcador: inicio/fin de recorrido o parada con foto. */
  kind?: MapMarkerKind;
  /** Miniatura opcional para marcadores de tipo foto. */
  image?: string | null;
  /** Anillo pulsante (posición actual / fin de ruta activa). */
  pulse?: boolean;
};

export type MapPolyline = {
  id?: string;
  points: LatLng[];
  color?: string;
  weight?: number;
  opacity?: number;
  /** Dibuja el trazo como ruta de navegación (borde oscuro + brillo + núcleo). */
  casing?: boolean;
  /** true cuando los vértices ya siguen la geometría exacta de las calles. */
  snapped?: boolean;
};

export type LocationPointSource = 'background' | 'checkin';

/** Punto GPS del recorrido diario (fondo o envío con foto). */
export type LocationPoint = {
  id: string;
  employeeId: string;
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  capturedAt: string;
  source: LocationPointSource;
  checkinId?: string | null;
  createdAt: string;
};

export type NewLocationPointInput = {
  clientId: string;
  latitude: number;
  longitude: number;
  accuracyM: number;
  /** Momento (ISO) en que el GPS midió la posición. */
  capturedAt: string;
};

export type TrackingReason =
  | 'active'
  | 'no_location_permission'
  | 'no_background_permission'
  | 'location_services_off'
  | 'not_tracking'
  | 'unsupported'
  | 'error';

/** Estado que el teléfono del trabajador reporta a los administradores. */
export type TrackingStatus = {
  userId: string;
  active: boolean;
  backgroundPermission: boolean;
  locationPermission: boolean;
  serviceEnabled: boolean;
  reason: TrackingReason;
  message?: string | null;
  platform?: string | null;
  appVersion?: string | null;
  updatedAt: string;
};

/** Estado local del rastreo en el teléfono del trabajador. */
export type WorkerTrackingState = {
  supported: boolean;
  active: boolean;
  foregroundPermission: boolean;
  backgroundPermission: boolean;
  servicesEnabled: boolean;
  taskRegistered: boolean;
  reminderScheduled: boolean;
  reason: TrackingReason;
  message: string | null;
  lastPointAt: string | null;
  pendingPoints: number;
};

export type CheckinRequestInfo = {
  id: string;
  note: string | null;
  requestedByName?: string;
  dueAt: string;
  createdAt: string;
  completedAt?: string | null;
};

export type Checkin = {
  id: string;
  employeeId: string;
  employeeName?: string;
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  photoPath: string;
  photoUrl?: string | null;
  note?: string | null;
  source: CheckinSource;
  requestId?: string | null;
  /** Datos de la solicitud que originó el envío (si aplica). */
  requestInfo?: CheckinRequestInfo | null;
  locationCapturedAt: string | null;
  locationMocked: boolean;
  /** Identificador idempotente del envío (reintentos y cola offline). */
  clientId?: string | null;
  /** La foto subida ya incluye el sello de evidencia incrustado. */
  photoWatermarked?: boolean;
  createdAt: string;
};

export type VerificationRequest = {
  id: string;
  employeeId: string;
  employeeName?: string;
  requestedByName?: string;
  note?: string | null;
  status: RequestStatus;
  dueAt: string;
  createdAt: string;
  completedAt?: string | null;
  remindedAt?: string | null;
};

export type PushLogEntry = {
  id: string;
  createdAt: string;
  kind: string;
  title: string;
  body: string;
  targetCount: number;
  targetName?: string | null;
  status: string;
  responseStatus?: number | null;
  responseBody?: string | null;
  checkedAt?: string | null;
};

export type TeamMember = {
  profile: Profile;
  lastCheckin?: Checkin | null;
  /** Último punto GPS del recorrido diario (fondo o checkin), si existe. */
  lastPoint?: {
    latitude: number;
    longitude: number;
    accuracyM: number | null;
    capturedAt: string;
  } | null;
  pendingRequests: number;
  /** Teléfonos con notificación push registrada para esta persona. */
  pushDevices?: number;
  pushLastRegisteredAt?: string | null;
  /** Último estado conocido del rastreo en segundo plano. */
  trackingStatus?: TrackingStatus | null;
};

export type NewCheckinInput = {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  photoUri: string;
  note?: string;
  source: CheckinSource;
  requestId?: string;
  /** Momento (ISO) en que el GPS midió la posición junto a la foto. */
  locationCapturedAt: string;
  /** El SO reportó ubicación simulada; el backend rechaza el envío. */
  locationMocked: boolean;
  /** UUID generado en el cliente para que los reintentos sean idempotentes. */
  clientId?: string;
  /** true si la foto ya lleva el sello de evidencia incrustado. */
  photoWatermarked?: boolean;
};

export type NewRequestInput = {
  employeeId: string;
  note?: string;
  dueMinutes: number;
};

export type SubmitCheckinResult = {
  checkin: Checkin;
  /** true si el envío quedó en la cola local y se reintentará solo. */
  queued: boolean;
};

export type LatLng = {
  latitude: number;
  longitude: number;
};
