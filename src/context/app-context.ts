import { createContext } from 'react';

import type { PendingCheckin } from '@/lib/offline-queue';
import type { PushState } from '@/lib/push';
import type { TestPushResult } from '@/lib/supabase';
import type {
  AppMode,
  Checkin,
  CreateUserInput,
  NewCheckinInput,
  NewRequestInput,
  Profile,
  PushLogEntry,
  SubmitCheckinResult,
  TeamMember,
  UpdateUserInput,
  VerificationRequest,
  WorkerTrackingState,
} from '@/lib/types';

export type AppContextValue = {
  booting: boolean;
  mode: AppMode | null;
  profile: Profile | null;
  checkins: Checkin[];
  requests: VerificationRequest[];
  team: TeamMember[];
  users: Profile[];
  refreshing: boolean;
  actionLoading: boolean;
  error: string | null;
  isSupabaseConfigured: boolean;
  /** Estado de las notificaciones push en este dispositivo. */
  pushState: PushState;
  /** Reintenta o solicita permiso para recibir notificaciones push. */
  enableNotifications: () => Promise<void>;
  /** Envíos guardados sin conexión a la espera de reenviarse. */
  pendingCheckins: PendingCheckin[];
  pendingCount: number;
  /** Fuerza un intento de envío de la cola pendiente. */
  syncPending: () => Promise<void>;
  /** Estado del rastreo continuo del recorrido diario (trabajador). */
  tracking: WorkerTrackingState;
  /** Pide permisos una sola vez e inicia el rastreo en segundo plano. */
  enableRouteTracking: () => Promise<void>;
  /** Revisa permisos y estado del rastreo (p. ej. al volver de ajustes). */
  refreshRouteTracking: () => Promise<void>;
  /** Notificación de prueba (solo administradores, modo remoto). */
  sendTestPush: () => Promise<TestPushResult>;
  /** Registro de envíos push (solo administradores, modo remoto). */
  fetchPushLogs: (limit?: number) => Promise<PushLogEntry[]>;
  signIn: (identifier: string, password: string) => Promise<void>;
  enterDemo: () => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  submitCheckin: (input: NewCheckinInput) => Promise<SubmitCheckinResult>;
  requestVerification: (input: NewRequestInput) => Promise<VerificationRequest>;
  createUser: (input: CreateUserInput) => Promise<Profile>;
  updateUser: (input: UpdateUserInput) => Promise<Profile>;
  deleteUser: (userId: string) => Promise<void>;
  deleteCheckin: (checkin: Checkin) => Promise<void>;
  cancelRequest: (requestId: string) => Promise<void>;
  deleteRequest: (requestId: string) => Promise<void>;
  resetDemo: () => Promise<void>;
  clearError: () => void;
};

export const AppContext = createContext<AppContextValue | null>(null);
