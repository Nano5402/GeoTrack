export type AppEnvironment = 'development' | 'staging' | 'production';

const raw = process.env.EXPO_PUBLIC_APP_ENV?.trim().toLowerCase();

export const APP_ENV: AppEnvironment | null =
  raw === 'development' || raw === 'staging' || raw === 'production' ? raw : null;

/** true cuando la app apunta a datos que no son de producción. */
export const isPreProduction = APP_ENV === 'development' || APP_ENV === 'staging';
