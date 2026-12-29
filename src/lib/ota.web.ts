export type OtaCheckInfo = {
  available: boolean;
  updateId: string | null;
  error: string | null;
};

export async function checkOtaUpdate(): Promise<OtaCheckInfo> {
  return { available: false, updateId: null, error: null };
}

export async function hasOtaUpdate(): Promise<boolean> {
  return false;
}

export function currentOtaSummary(): string | null {
  return null;
}

export async function applyOtaUpdate(): Promise<void> {
  throw new Error('Las actualizaciones OTA solo están disponibles en la app para Android e iOS.');
}
