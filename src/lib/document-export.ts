import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import type { ExportFormat, ExportOutcome } from './history-report';

export type ExportDocument = {
  filename: string;
  csv: string;
  html: string;
  emptyMessage?: string;
};

async function assertSharingAvailable(): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error(
      'Este dispositivo no permite compartir archivos. Inténtalo desde otro dispositivo o desde la versión web.',
    );
  }
}

/** Exporta un documento genérico (CSV/PDF) mediante la hoja de compartir nativa. */
export async function exportDocument(
  document: ExportDocument,
  format: ExportFormat,
): Promise<ExportOutcome> {
  await assertSharingAvailable();

  if (format === 'csv') {
    const file = new File(Paths.cache, document.filename);
    file.create({ overwrite: true });
    await file.write(document.csv);
    await Sharing.shareAsync(file.uri, {
      mimeType: 'text/csv',
      dialogTitle: 'Exportar informe (Excel)',
      UTI: 'public.comma-separated-values-text',
    });
    return 'shared';
  }

  const { uri } = await Print.printToFileAsync({ html: document.html });
  const generated = new File(uri);
  const target = new File(Paths.cache, document.filename);
  if (target.exists) target.delete();
  await generated.move(target);

  await Sharing.shareAsync(target.uri, {
    mimeType: 'application/pdf',
    dialogTitle: 'Exportar informe (PDF)',
    UTI: 'com.adobe.pdf',
  });
  return 'shared';
}
