import Constants from 'expo-constants';

/**
 * Manifest público de la última versión nativa de GeoTrack.
 * Vive en Supabase Storage (bucket `app-releases`, lectura pública) y se
 * actualiza con `npm run release:publish` después de cada build APK.
 */
export type ReleaseManifest = {
  version: string;
  versionCode?: number;
  apkUrl?: string;
  notes?: string;
  publishedAt?: string;
};

export type ApkUpdate = {
  version: string;
  versionCode?: number;
  apkUrl: string;
  notes: string | null;
};

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim()?.replace(/\/+$/, '');

export const UPDATE_MANIFEST_URL =
  process.env.EXPO_PUBLIC_UPDATE_MANIFEST_URL?.trim() ||
  (SUPABASE_URL
    ? `${SUPABASE_URL}/storage/v1/object/public/app-releases/latest.json`
    : null);

/** Versión de la app que está corriendo (la del binario nativo instalado). */
export function currentAppVersion(): string {
  return Constants.expoConfig?.version ?? '1.0.0';
}

/** Código de build nativo (versionCode en Android, buildNumber en iOS). */
export function currentNativeBuild(): string {
  return Constants.nativeBuildVersion ?? '';
}

/** Compara versiones semánticas ("1.2.3", "1.2.3-beta.1"). Devuelve > 0 si `a` es más nueva que `b`. */
export function compareVersions(a: string, b: string): number {
  const splitPre = (value: string) => {
    const clean = value.trim().replace(/^v/i, '').split('+')[0];
    const dashIndex = clean.indexOf('-');
    const core = (dashIndex === -1 ? clean : clean.slice(0, dashIndex))
      .split('.')
      .map((part) => Number.parseInt(part, 10));
    const pre = dashIndex === -1 ? null : clean.slice(dashIndex + 1);
    return { core, pre };
  };
  const left = splitPre(a);
  const right = splitPre(b);
  const length = Math.max(left.core.length, right.core.length);
  for (let index = 0; index < length; index += 1) {
    const x = Number.isFinite(left.core[index]) ? left.core[index] : 0;
    const y = Number.isFinite(right.core[index]) ? right.core[index] : 0;
    if (x !== y) return x - y;
  }
  if (left.pre === right.pre) return 0;
  // Una versión estable ("1.2.0") es mayor que una pre-release ("1.2.0-beta.1").
  if (left.pre === null) return 1;
  if (right.pre === null) return -1;
  return left.pre.localeCompare(right.pre, undefined, { numeric: true });
}

export async function fetchReleaseManifest(timeoutMs = 8000): Promise<ReleaseManifest> {
  if (!UPDATE_MANIFEST_URL) {
    throw new Error('No hay un canal de actualizaciones configurado.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(UPDATE_MANIFEST_URL, {
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`El servidor de versiones respondió ${response.status}.`);
    }
    const data: unknown = await response.json();
    if (!data || typeof data !== 'object') {
      throw new Error('El manifiesto de versiones no es válido.');
    }
    const raw = data as Record<string, unknown>;
    if (typeof raw.version !== 'string' || !raw.version.trim()) {
      throw new Error('El manifiesto de versiones no indica la versión.');
    }
    const apkUrl =
      typeof raw.apkUrl === 'string' && /^https:\/\//i.test(raw.apkUrl.trim())
        ? raw.apkUrl.trim()
        : undefined;
    const rawCode = Number(raw.versionCode);
    const versionCode =
      Number.isFinite(rawCode) && rawCode > 0 ? Math.trunc(rawCode) : undefined;
    return {
      version: raw.version.trim(),
      versionCode,
      apkUrl,
      notes: typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : undefined,
      publishedAt: typeof raw.publishedAt === 'string' ? raw.publishedAt : undefined,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Comprueba si hay un APK más reciente que el binario instalado.
 * Lanza error si no se pudo consultar el manifiesto; devuelve null si ya
 * estás en la última versión.
 */
export async function checkAndroidApkUpdate(): Promise<ApkUpdate | null> {
  const manifest = await fetchReleaseManifest();
  if (!manifest.apkUrl) return null;
  const cmp = compareVersions(manifest.version, currentAppVersion());
  if (cmp < 0) return null;
  if (cmp === 0) {
    const installedCode = Number.parseInt(currentNativeBuild(), 10);
    if (
      !manifest.versionCode ||
      !Number.isFinite(installedCode) ||
      manifest.versionCode <= installedCode
    ) {
      return null;
    }
  }
  return {
    version: manifest.version,
    versionCode: manifest.versionCode,
    apkUrl: manifest.apkUrl,
    notes: manifest.notes ?? null,
  };
}
