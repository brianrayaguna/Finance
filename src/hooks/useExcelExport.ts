import { useCallback, useState } from 'react';
import { toast } from '../store/ui';

type ExcelModule = typeof import('../export/excel');

/** Muat modul Excel secara lazy dan tangani status sibuk + notifikasi gagal di satu tempat. */
export function useExcelExport() {
  const [exporting, setExporting] = useState(false);

  const run = useCallback(async (task: (excel: ExcelModule) => Promise<void>): Promise<boolean> => {
    setExporting(true);
    try {
      const excel = await import('../export/excel');
      await task(excel);
      return true;
    } catch (e) {
      console.error(e);
      toast('Ekspor gagal', { tone: 'danger' });
      return false;
    } finally {
      setExporting(false);
    }
  }, []);

  return { exporting, run };
}
