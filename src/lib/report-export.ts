import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import {
  buildHistoryCsv,
  buildHistoryHtml,
  reportFilename,
  type ExportFormat,
  type ExportOutcome,
  type HistoryReport,
} from './history-report';

async function assertSharingAvailable(): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error(
      'Este dispositivo no permite compartir archivos. Inténtalo desde otro dispositivo o desde la versión web.',
    );
  }
}

/**
 * Genera el archivo del historial y abre el menú del sistema para guardarlo o
 * compartirlo (WhatsApp, correo, Drive, Archivos…). No incluye fotografías.
 */
export async function exportHistoryReport(
  report: HistoryReport,
  format: ExportFormat,
): Promise<ExportOutcome> {
  if (report.rows.length === 0) {
    throw new Error('No hay envíos en el historial para exportar.');
  }

  const filename = reportFilename(report, format);
  await assertSharingAvailable();

  if (format === 'csv') {
    const file = new File(Paths.cache, filename);
    file.create({ overwrite: true });
    await file.write(buildHistoryCsv(report));
    await Sharing.shareAsync(file.uri, {
      mimeType: 'text/csv',
      dialogTitle: 'Exportar historial (Excel)',
      UTI: 'public.comma-separated-values-text',
    });
    return 'shared';
  }

  const { uri } = await Print.printToFileAsync({ html: buildHistoryHtml(report) });
  const generated = new File(uri);
  const target = new File(Paths.cache, filename);
  if (target.exists) target.delete();
  await generated.move(target);

  await Sharing.shareAsync(target.uri, {
    mimeType: 'application/pdf',
    dialogTitle: 'Exportar historial (PDF)',
    UTI: 'com.adobe.pdf',
  });
  return 'shared';
}
