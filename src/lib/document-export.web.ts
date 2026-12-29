import type { ExportFormat, ExportOutcome } from './history-report';
import type { ExportDocument } from './document-export';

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

/** En web: el CSV se descarga y el PDF se abre para guardarlo/ imprimirlo. */
export async function exportDocument(
  document: ExportDocument,
  format: ExportFormat,
): Promise<ExportOutcome> {
  if (format === 'csv') {
    const blob = new Blob([document.csv], {
      type: 'text/csv;charset=utf-8',
    });
    downloadBlob(document.filename, blob);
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
  printWindow.document.write(document.html);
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
