const fs = require('node:fs');
const path = require('node:path');

/**
 * Extiende app.json para inyectar google-services.json desde la variable de
 * archivo secreta GOOGLE_SERVICES_JSON en EAS Build (o el archivo local
 * ignorado por git), evitando exponer la API key de Firebase en GitHub.
 */
module.exports = ({ config }) => {
  const envFile = process.env.GOOGLE_SERVICES_JSON?.trim();
  const localFile = './google-services.json';
  const hasLocal = fs.existsSync(path.resolve(__dirname, localFile));
  const googleServicesFile = envFile || (hasLocal ? localFile : undefined);

  return {
    ...config,
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
  };
};
