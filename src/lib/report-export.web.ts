import {
  buildHistoryCsv,
  buildHistoryHtml,
  reportFilename,
  type ExportFormat,
  type ExportOutcome,
  type HistoryReport,
} from './history-report';

function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
}

/**
 * En la web no hay hoja de compartir archivos locales: el CSV se descarga y el
 * PDF se abre en una pestaña con el diálogo de impresión («Guardar como PDF»).
 */
export async function exportHistoryReport(
  report: HistoryReport,
  format: ExportFormat,
): Promise<ExportOutcome> {
  if (report.rows.length === 0) {
    throw new Error('No hay envíos en el historial para exportar.');
  }

  const filename = reportFilename(report, format);

  if (format === 'csv') {
    const blob = new Blob([buildHistoryCsv(report)], {
      type: 'text/csv;charset=utf-8',
    });
    downloadBlob(filename, blob);
    return 'downloaded';
  }

  const printWindow = window.open('', '_blank', 'width=1120,height=820');
  if (!printWindow) {
    throw new Error(
      'El navegador bloqueó la ventana de impresión. Permite las ventanas emergentes para exportar el PDF.',
    );
  }
  printWindow.opener = null;

  printWindow.document.open();
  printWindow.document.write(buildHistoryHtml(report));
  printWindow.document.close();
  printWindow.focus();

  await new Promise<void>((resolve) => {
    window.setTimeout(() => {
      try {
        printWindow.print();
      } catch {
        // Si el navegador bloquea la impresión automática, el usuario puede
        // usar Ctrl+P en la pestaña que quedó abierta.
      }
      resolve();
    }, 450);
  });

  return 'print';
}
