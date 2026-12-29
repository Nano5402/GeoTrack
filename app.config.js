const fs = require('node:fs');
const path = require('node:path');

/**
 * Extiende app.json para:
 * 1) Inyectar google-services.json desde la variable secreta GOOGLE_SERVICES_JSON
 *    en EAS Build (o el archivo local ignorado por git), fallando temprano en
 *    EAS Android si falta para no publicar nunca un APK sin notificaciones FCM.
 * 2) Omitir REQUEST_INSTALL_PACKAGES en el perfil `production` de tienda
 *    (Google Play), conservándolo en builds `preview` / distribución APK directa.
 */
module.exports = ({ config }) => {
  const envFile = process.env.GOOGLE_SERVICES_JSON?.trim();
  const localFile = './google-services.json';
  const hasLocal = fs.existsSync(path.resolve(__dirname, localFile));
  const googleServicesFile = envFile || (hasLocal ? localFile : undefined);

  if (
    process.env.EAS_BUILD === 'true' &&
    process.env.EAS_BUILD_PLATFORM === 'android' &&
    !googleServicesFile
  ) {
    throw new Error(
      'Falta la variable de archivo secreta GOOGLE_SERVICES_JSON en EAS Build (requerida para notificaciones push FCM V1 en Android).',
    );
  }

  const isStoreProduction = process.env.EAS_BUILD_PROFILE === 'production';
  const basePermissions = Array.isArray(config.android?.permissions)
    ? config.android.permissions
    : [];
  const permissions = isStoreProduction
    ? basePermissions.filter(
        (perm) => perm !== 'android.permission.REQUEST_INSTALL_PACKAGES',
      )
    : basePermissions;

  return {
    ...config,
    android: {
      ...config.android,
      permissions,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
  };
};
