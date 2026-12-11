import React, { useState } from 'react';
import { Upload, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Client, Company, Project, User } from '../../types';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { DataService } from '../../services/data/dataService';
import {
  ExcelImportParseResult,
  parseFinanceExcelImport,
} from '../../utils/financeExport';
import { formatFinanceAmount, getEntryStatusLabel, getEntryTypeLabel } from '../../utils/finance';

interface FinanceExcelImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  actor: User;
  companies: Company[];
  clients: Client[];
  projects: Project[];
  defaultCompanyId: string;
  onImported: (count: number) => void;
  onError: (msg: string) => void;
}

export function FinanceExcelImportModal({
  isOpen,
  onClose,
  actor,
  companies,
  clients,
  projects,
  defaultCompanyId,
  onImported,
  onError,
}: FinanceExcelImportModalProps) {
  const [fileName, setFileName] = useState('');
  const [parseResult, setParseResult] = useState<ExcelImportParseResult | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  const resetState = () => {
    setFileName('');
    setParseResult(null);
    setIsParsing(false);
    setIsImporting(false);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setIsParsing(true);
    try {
      const result = await parseFinanceExcelImport({
        file,
        actor,
        companies,
        clients,
        projects,
        defaultCompanyId,
      });
      setParseResult(result);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'تعذر قراءة ملف Excel');
      setParseResult(null);
    } finally {
      setIsParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!parseResult || parseResult.validRows.length === 0) return;
    setIsImporting(true);
    let savedCount = 0;
    try {
      for (const row of parseResult.validRows) {
        await DataService.createFinanceEntry(
          {
            companyId: row.companyId,
            type: row.type,
            category: row.category,
            title: row.title,
            amount: row.amount,
            currency: row.currency,
            date: row.date,
            status: row.status,
            reason: row.reason,
            responsiblePerson: row.responsiblePerson,
            disbursedAt: row.disbursedAt,
            clientId: row.clientId,
            projectId: row.projectId,
            paymentMethod: row.paymentMethod,
            notes: row.notes,
          },
          actor
        );
        savedCount += 1;
      }
      resetState();
      onImported(savedCount);
    } catch (err) {
      onError(
        err instanceof Error
          ? `تم حفظ ${savedCount} سجل ثم تعذر الاستكمال: ${err.message}`
          : 'حدث خطأ أثناء استيراد البيانات'
      );
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="استيراد حركات مالية من Excel"
      subtitle="ارفع ملف (.xlsx) متوافق مع قالب التصدير لمعاينة السجلات والتحقق منها قبل الحفظ (العملة الافتراضية: جنيه مصري)"
      maxWidth="3xl"
    >
      <div className="space-y-4" dir="rtl">
        <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center cursor-pointer hover:border-[#22C55E] hover:bg-emerald-50/30 transition-colors">
          <Upload className="w-7 h-7 text-slate-400" />
          <span className="text-xs font-bold text-slate-700">
            {fileName ? `الملف المختار: ${fileName}` : 'اضغط لاختيار ملف Excel (.xlsx)'}
          </span>
          <span className="text-[11px] text-slate-500">
            الأعمدة المدعومة: التاريخ، النوع (إيرادات / مصروفات / مصاريف تشغيلية / مسحوبات)، التصنيف، العنوان، المبلغ، الحالة، السبب، المسؤول عنه، تاريخ الصرف الفعلي، العميل، المشروع، طريقة الدفع، ملاحظات
          </span>
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={handleFileChange}
          />
        </label>

        {isParsing && (
          <div className="py-4 text-center text-xs font-semibold text-slate-500">
            جارِ تحليل ومراجعة بيانات الملف...
          </div>
        )}

        {parseResult && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex items-center gap-2.5 text-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="font-bold text-emerald-900">
                  سجلات صالحة للاستيراد: {parseResult.validRows.length}
                </span>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 flex items-center gap-2.5 text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span className="font-bold text-amber-900">
                  أخطاء التحقق: {parseResult.errors.length}
                </span>
              </div>
            </div>

            {parseResult.errors.length > 0 && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 max-h-36 overflow-y-auto space-y-1 text-xs text-rose-800">
                {parseResult.errors.map((err, i) => (
                  <p key={`${err.sheetName}-${err.rowNumber}-${i}`}>
                    <span className="font-bold">
                      [{err.sheetName} - صف {err.rowNumber}]:
                    </span>{' '}
                    {err.message}
                  </p>
                ))}
              </div>
            )}

            {parseResult.validRows.length > 0 && (
              <div className="overflow-x-auto max-h-60 rounded-xl border border-slate-200">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="py-2 px-3 font-bold">الشركة</th>
                      <th className="py-2 px-3 font-bold">التاريخ</th>
                      <th className="py-2 px-3 font-bold">النوع</th>
                      <th className="py-2 px-3 font-bold">العنوان</th>
                      <th className="py-2 px-3 font-bold">المبلغ</th>
                      <th className="py-2 px-3 font-bold">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parseResult.validRows.map((row, idx) => (
                      <tr key={`${row.sheetName}-${row.rowNumber}-${idx}`}>
                        <td className="py-2 px-3 font-semibold text-slate-800">{row.companyName}</td>
                        <td className="py-2 px-3 tabular-nums text-slate-600">{row.date}</td>
                        <td className="py-2 px-3">{getEntryTypeLabel(row.type)}</td>
                        <td className="py-2 px-3 font-medium text-slate-900">{row.title}</td>
                        <td className="py-2 px-3 font-bold tabular-nums">
                          {formatFinanceAmount(row.amount, row.currency)}
                        </td>
                        <td className="py-2 px-3">{getEntryStatusLabel(row.status)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="outline" size="sm" onClick={handleClose}>
            إلغاء
          </Button>
          <Button
            variant="primary"
            size="sm"
            isLoading={isImporting}
            disabled={!parseResult || parseResult.validRows.length === 0}
            onClick={handleConfirmImport}
          >
            استيراد وحفظ ({parseResult?.validRows.length || 0})
          </Button>
        </div>
      </div>
    </Modal>
  );
}
