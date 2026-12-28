export async function hasOtaUpdate(): Promise<boolean> {
  return false;
}

export async function applyOtaUpdate(): Promise<void> {
  throw new Error('Las actualizaciones OTA solo están disponibles en la app para Android e iOS.');
}
