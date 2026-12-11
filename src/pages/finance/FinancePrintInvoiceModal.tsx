import React from 'react';
import { Printer } from 'lucide-react';
import { Client, Company, FinanceInvoice, Project } from '../../types';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import {
  formatFinanceAmount,
  getInvoiceDirection,
  getInvoiceDirectionLabel,
  getInvoicePaymentStateLabel,
  getInvoiceStatusLabel,
  resolveInvoiceEffectiveStatus,
  roundCurrency,
} from '../../utils/finance';

interface FinancePrintInvoiceModalProps {
  invoice: FinanceInvoice | null;
  company?: Company;
  client?: Client;
  project?: Project;
  onClose: () => void;
}

export function FinancePrintInvoiceModal({
  invoice,
  company,
  client,
  project,
  onClose,
}: FinancePrintInvoiceModalProps) {
  if (!invoice) return null;

  const direction = getInvoiceDirection(invoice);
  const isIncoming = direction === 'incoming';
  const effectiveStatus = resolveInvoiceEffectiveStatus(invoice);
  const paymentStateLabel = getInvoicePaymentStateLabel(invoice);
  const taxAmount = roundCurrency((invoice.subtotal * (Number(invoice.taxPercent) || 0)) / 100);
  const remaining = Math.max(0, roundCurrency((Number(invoice.total) || 0) - (Number(invoice.amountPaid) || 0)));

  return (
    <Modal
      isOpen={Boolean(invoice)}
      onClose={onClose}
      title={`${getInvoiceDirectionLabel(direction)} رقم ${invoice.invoiceNumber}`}
      subtitle="معاينة رسمية قابلة للطباعة"
      maxWidth="3xl"
    >
      <div className="space-y-6" dir="rtl">
        <div
          id="printable-invoice-sheet"
          className="rounded-2xl border border-slate-200 bg-white p-6 space-y-6 print:border-0 print:p-0"
        >
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div className="space-y-1">
              <p className="text-lg font-extrabold text-slate-900">
                {company?.name || invoice.companyId}
              </p>
              {company?.arabicName && (
                <p className="text-xs font-medium text-slate-500">{company.arabicName}</p>
              )}
              {company?.businessSector && (
                <p className="text-[11px] text-slate-400">{company.businessSector}</p>
              )}
            </div>

            <div className="text-right sm:text-left space-y-1">
              <p className="text-xs font-semibold text-slate-400">
                {isIncoming ? 'فاتورة واردة — مورد / جهة خارجية' : 'فاتورة صادرة — مطالبة عميل'}
              </p>
              <p className="text-base font-extrabold text-slate-900 font-mono">
                {invoice.invoiceNumber}
              </p>
              <div className="flex items-center sm:justify-end gap-1.5">
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    effectiveStatus === 'paid'
                      ? 'bg-emerald-50 text-emerald-700'
                      : effectiveStatus === 'overdue'
                      ? 'bg-rose-50 text-rose-700'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {paymentStateLabel} ({getInvoiceStatusLabel(effectiveStatus)})
                </span>
              </div>
            </div>
          </div>

          {/* Client/Vendor & Dates */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl bg-slate-50 p-4 space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-400">
                {isIncoming ? 'بيانات المورد / الجهة' : 'بيانات العميل'}
              </p>
              <p className="font-bold text-slate-900 text-sm">
                {client?.name || invoice.clientName}
              </p>
              {client?.company && <p className="text-slate-600">{client.company}</p>}
              {client?.phone && <p className="text-slate-500 font-mono">{client.phone}</p>}
              {client?.email && <p className="text-slate-500">{client.email}</p>}
              {invoice.description && (
                <p className="text-slate-600 pt-1">الوصف: {invoice.description}</p>
              )}
              {project && (
                <p className="text-emerald-700 font-semibold pt-1">المشروع: {project.name}</p>
              )}
            </div>

            <div className="rounded-xl bg-slate-50 p-4 space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-400">تفاصيل التواريخ والعملة</p>
              <div className="flex justify-between">
                <span className="text-slate-500">تاريخ الإصدار:</span>
                <span className="font-semibold text-slate-900 tabular-nums">{invoice.issueDate}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">تاريخ الاستحقاق:</span>
                <span className="font-semibold text-slate-900 tabular-nums">{invoice.dueDate}</span>
              </div>
              {invoice.paidAt && (
                <div className="flex justify-between">
                  <span className="text-slate-500">تاريخ السداد:</span>
                  <span className="font-semibold text-emerald-700 tabular-nums">{invoice.paidAt}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-slate-500">العملة:</span>
                <span className="font-semibold text-slate-900">جنيه مصري (EGP)</span>
              </div>
            </div>
          </div>

          {/* Items Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 font-bold">#</th>
                  <th className="py-2.5 px-3 font-bold">البند / الوصف</th>
                  <th className="py-2.5 px-3 font-bold">الكمية</th>
                  <th className="py-2.5 px-3 font-bold">سعر الوحدة</th>
                  <th className="py-2.5 px-3 font-bold">الإجمالي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoice.items.map((item, idx) => {
                  const lineTotal = roundCurrency((Number(item.quantity) || 0) * (Number(item.unitPrice) || 0));
                  return (
                    <tr key={`${item.description}-${idx}`}>
                      <td className="py-2.5 px-3 text-slate-400 tabular-nums">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-medium text-slate-900">{item.description}</td>
                      <td className="py-2.5 px-3 tabular-nums">{item.quantity}</td>
                      <td className="py-2.5 px-3 tabular-nums">
                        {formatFinanceAmount(item.unitPrice, invoice.currency)}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 tabular-nums">
                        {formatFinanceAmount(lineTotal, invoice.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Totals Summary */}
          <div className="flex flex-col sm:items-end">
            <div className="w-full sm:w-80 rounded-xl bg-slate-50 p-4 space-y-2 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>المجموع الفرعي</span>
                <span className="font-semibold tabular-nums">
                  {formatFinanceAmount(invoice.subtotal, invoice.currency)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>الضريبة ({invoice.taxPercent}%)</span>
                <span className="font-semibold tabular-nums">
                  {formatFinanceAmount(taxAmount, invoice.currency)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-extrabold text-slate-900 border-t border-slate-200 pt-2">
                <span>الإجمالي النهائي</span>
                <span className="tabular-nums">
                  {formatFinanceAmount(invoice.total, invoice.currency)}
                </span>
              </div>
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>المدفوع</span>
                <span className="tabular-nums">
                  {formatFinanceAmount(invoice.amountPaid, invoice.currency)}
                </span>
              </div>
              <div className="flex justify-between text-amber-700 font-bold">
                <span>المتبقي المستحق</span>
                <span className="tabular-nums">
                  {formatFinanceAmount(remaining, invoice.currency)}
                </span>
              </div>
            </div>
          </div>

          {invoice.notes && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-600">
              <p className="font-bold text-slate-700 mb-1">ملاحظات:</p>
              <p className="whitespace-pre-line">{invoice.notes}</p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={onClose}>
            إغلاق
          </Button>
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Printer className="w-4 h-4" />}
            onClick={() => window.print()}
          >
            طباعة الفاتورة
          </Button>
        </div>
      </div>
    </Modal>
  );
}
