import React from 'react';
import { CheckCircle2, Clock, FileCheck2, ShieldCheck, UserCheck } from 'lucide-react';
import { Client, Company, FinanceEntry, Project } from '../../types';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import {
  formatFinanceAmount,
  getEntryStatusLabel,
  getEntryTypeLabel,
} from '../../utils/finance';

interface FinanceEntryReviewModalProps {
  entry: FinanceEntry | null;
  company?: Company;
  client?: Client;
  project?: Project;
  isReviewing: boolean;
  onApproveReview: (entry: FinanceEntry) => void;
  onExecuteDisbursement?: (entry: FinanceEntry) => void;
  onEdit: (entry: FinanceEntry) => void;
  onClose: () => void;
}

export function FinanceEntryReviewModal({
  entry,
  company,
  client,
  project,
  isReviewing,
  onApproveReview,
  onExecuteDisbursement,
  onEdit,
  onClose,
}: FinanceEntryReviewModalProps) {
  if (!entry) return null;

  const isWithdrawal = entry.type === 'withdrawal';
  const isPaid = entry.status === 'paid';
  const isReviewed = Boolean(entry.reviewedAt);

  return (
    <Modal
      isOpen={Boolean(entry)}
      onClose={onClose}
      title="مراجعة وتدقيق تفاصيل الحركة المالية"
      subtitle="عرض البيانات المحاسبية الكاملة وحالة الصرف والاعتماد الإداري"
      maxWidth="lg"
    >
      <div className="space-y-4" dir="rtl">
        {/* Top Summary Strip */}
        <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white border border-slate-200 text-slate-700 mb-1.5">
              {getEntryTypeLabel(entry.type)} • {entry.category}
            </span>
            <h4 className="text-sm font-extrabold text-slate-900">{entry.title}</h4>
            <p className="text-xs text-slate-500 mt-0.5">
              {company?.arabicName ? `${company.name} — ${company.arabicName}` : company?.name || entry.companyId}
            </p>
          </div>
          <div className="text-right sm:text-left">
            <p className="text-[11px] text-slate-500">القيمة</p>
            <p className="text-lg font-extrabold text-slate-900 tabular-nums">
              {formatFinanceAmount(entry.amount, entry.currency)}
            </p>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold mt-1 ${
                isPaid
                  ? 'bg-emerald-50 text-emerald-700'
                  : entry.status === 'overdue'
                  ? 'bg-rose-50 text-rose-700'
                  : entry.status === 'cancelled'
                  ? 'bg-slate-100 text-slate-500'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              {getEntryStatusLabel(entry.status, entry.type)}
            </span>
          </div>
        </div>

        {/* Details Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-400">بيانات التواريخ والدفع</p>
            <div className="flex justify-between">
              <span className="text-slate-500">تاريخ الحركة:</span>
              <span className="font-bold text-slate-800 tabular-nums">
                {(entry.date || '').slice(0, 10) || '—'}
              </span>
            </div>
            {isWithdrawal && (
              <div className="flex justify-between">
                <span className="text-slate-500">تاريخ الصرف الفعلي:</span>
                <span className="font-bold text-emerald-700 tabular-nums">
                  {entry.disbursedAt ? entry.disbursedAt.slice(0, 10) : 'لم يُصرف بعد'}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">طريقة الدفع:</span>
              <span className="font-semibold text-slate-800">{entry.paymentMethod || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">العملة:</span>
              <span className="font-semibold text-slate-800">جنيه مصري ({entry.currency || 'EGP'})</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 p-3.5 space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-400">الأطراف والمسؤولية</p>
            {isWithdrawal || entry.reason || entry.responsiblePerson ? (
              <>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 shrink-0">السبب:</span>
                  <span className="font-bold text-slate-800 text-left">{entry.reason || '—'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 shrink-0">المسؤول عنه:</span>
                  <span className="font-bold text-slate-800 text-left">
                    {entry.responsiblePerson || '—'}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 shrink-0">العميل:</span>
                  <span className="font-semibold text-slate-800 text-left">
                    {client?.name || '—'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 shrink-0">المشروع:</span>
                  <span className="font-semibold text-slate-800 text-left">
                    {project?.name || '—'}
                  </span>
                </div>
              </>
            )}
            {entry.sourceType && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 shrink-0">الربط التلقائي:</span>
                <span className="font-semibold text-emerald-700">
                  {entry.sourceType === 'salary' ? 'مرتبط بسجل رواتب' : 'مرتبط بفاتورة'}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Notes */}
        {entry.notes && (
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 text-xs">
            <p className="text-[11px] font-semibold text-slate-500 mb-1">الملاحظات والبيان</p>
            <p className="text-slate-800 whitespace-pre-line leading-relaxed">{entry.notes}</p>
          </div>
        )}

        {/* Review / Audit Status */}
        <div
          className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 text-xs ${
            isReviewed
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
              : 'bg-amber-50/70 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {isReviewed ? (
              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
            ) : (
              <Clock className="w-5 h-5 text-amber-600 shrink-0" />
            )}
            <div>
              <p className="font-bold">
                {isReviewed
                  ? `تمت المراجعة والاعتماد بواسطة ${entry.reviewedByName || 'المدير الأعلى'}`
                  : 'بانتظار مراجعة وتدقيق التفاصيل'}
              </p>
              {isReviewed && entry.reviewedAt && (
                <p className="text-[11px] opacity-80 tabular-nums mt-0.5">
                  تاريخ الاعتماد: {entry.reviewedAt.slice(0, 16).replace('T', ' ')}
                </p>
              )}
            </div>
          </div>

          {!isReviewed && (
            <Button
              size="sm"
              variant="primary"
              isLoading={isReviewing}
              leftIcon={<FileCheck2 className="w-3.5 h-3.5" />}
              onClick={() => onApproveReview(entry)}
            >
              اعتماد المراجعة
            </Button>
          )}
        </div>

        {/* Pending withdrawal warning */}
        {isWithdrawal && entry.status === 'pending' && (
          <div className="rounded-xl bg-purple-50 border border-purple-200 p-3 flex items-center justify-between gap-3 text-xs text-purple-900">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-purple-600 shrink-0" />
              <span>هذا المسحوب قيد الانتظار ولم يُخصم من صافي الرصيد حتى يتم تأكيد الصرف الفعلي.</span>
            </div>
            {onExecuteDisbursement && (
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                onClick={() => onExecuteDisbursement(entry)}
              >
                تنفيذ الصرف الفعلي
              </Button>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <Button variant="outline" size="sm" onClick={onClose}>
            إغلاق
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              onClose();
              onEdit(entry);
            }}
          >
            تعديل البيانات
          </Button>
        </div>
      </div>
    </Modal>
  );
}
