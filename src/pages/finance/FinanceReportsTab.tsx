import React, { useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  History,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  ActivityLog,
  Company,
  FinanceEntry,
  FinanceInvoice,
  FinanceSalary,
} from '../../types';
import {
  computeCompanyFinanceBreakdown,
  computeDailyFinanceSeries,
  computeMonthlyFinanceReport,
  formatFinanceAmount,
  getCurrentMonthYM,
  getEntryStatusLabel,
  getEntryTypeLabel,
} from '../../utils/finance';
import { formatLocalDate } from '../../utils/sanitize';
import { Card, EmptyState } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';

interface FinanceReportsTabProps {
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  invoices: FinanceInvoice[];
  companies: Company[];
  activityLogs: ActivityLog[];
  isExporting: boolean;
  onExportExcel: () => void;
  onInspectEntry: (entry: FinanceEntry) => void;
}

type ReportScopeMode = 'day' | 'month' | 'all';

function getFinanceActionArabicLabel(action: string): string {
  switch (action) {
    case 'Finance Entry Created':
      return 'إضافة حركة مالية';
    case 'Finance Entry Updated':
      return 'تعديل حركة مالية';
    case 'Finance Entry Reviewed':
      return 'مراجعة واعتماد حركة';
    case 'Finance Entry Deleted':
      return 'حذف حركة مالية';
    case 'Salary Created':
      return 'إضافة سجل راتب';
    case 'Salary Updated':
      return 'تحديث سجل راتب';
    case 'Salary Paid':
      return 'صرف راتب';
    case 'Salary Deleted':
      return 'حذف سجل راتب';
    case 'Salary Profile Updated':
      return 'تحديث الراتب الثابت';
    case 'Invoice Created':
      return 'إنشاء فاتورة';
    case 'Invoice Updated':
      return 'تحديث فاتورة';
    case 'Invoice Deleted':
      return 'حذف فاتورة';
    case 'Fixed Expense Created':
      return 'إضافة مصروف ثابت';
    case 'Fixed Expense Updated':
      return 'تحديث مصروف ثابت';
    case 'Fixed Expense Deleted':
      return 'حذف مصروف ثابت';
    default:
      return action;
  }
}

export function FinanceReportsTab({
  entries,
  salaries,
  invoices,
  companies,
  activityLogs,
  isExporting,
  onExportExcel,
  onInspectEntry,
}: FinanceReportsTabProps) {
  const [periodMode, setPeriodMode] = useState<ReportScopeMode>('month');
  const [selectedDay, setSelectedDay] = useState<string>(() => formatLocalDate(new Date()));
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentMonthYM());
  const [auditSearch, setAuditSearch] = useState('');
  const [auditFilter, setAuditFilter] = useState<'all' | 'entries' | 'salaries' | 'invoices' | 'reviewed'>('all');

  const companyMap = useMemo(() => Object.fromEntries(companies.map(c => [c.id, c])), [companies]);
  const entryMap = useMemo(() => Object.fromEntries(entries.map(e => [e.id, e])), [entries]);
  const salaryMap = useMemo(() => Object.fromEntries(salaries.map(s => [s.id, s])), [salaries]);
  const invoiceMap = useMemo(() => Object.fromEntries(invoices.map(i => [i.id, i])), [invoices]);

  const companyRows = useMemo(
    () =>
      computeCompanyFinanceBreakdown({
        companies,
        entries,
        salaries,
        invoices,
        day: periodMode === 'day' ? selectedDay : '',
        month: periodMode === 'month' ? selectedMonth : '',
      }),
    [companies, entries, salaries, invoices, periodMode, selectedDay, selectedMonth]
  );

  const periodTotals = useMemo(() => {
    return companyRows.reduce(
      (acc, r) => ({
        income: acc.income + r.income,
        operatingExpense: acc.operatingExpense + r.operatingExpense,
        generalExpense: acc.generalExpense + r.generalExpense,
        salariesPaid: acc.salariesPaid + r.salariesPaid,
        salariesPending: acc.salariesPending + r.salariesPending,
        withdrawalsPaid: acc.withdrawalsPaid + r.withdrawalsPaid,
        withdrawalsPending: acc.withdrawalsPending + r.withdrawalsPending,
        outgoingUnpaid: acc.outgoingUnpaid + r.outgoingUnpaid,
        incomingUnpaid: acc.incomingUnpaid + r.incomingUnpaid,
        netBalance: acc.netBalance + r.netBalance,
      }),
      {
        income: 0,
        operatingExpense: 0,
        generalExpense: 0,
        salariesPaid: 0,
        salariesPending: 0,
        withdrawalsPaid: 0,
        withdrawalsPending: 0,
        outgoingUnpaid: 0,
        incomingUnpaid: 0,
        netBalance: 0,
      }
    );
  }, [companyRows]);

  const monthlySummary = useMemo(
    () =>
      computeMonthlyFinanceReport({
        entries,
        salaries,
        invoices,
        month: selectedMonth,
      }),
    [entries, salaries, invoices, selectedMonth]
  );

  const dailyRows = useMemo(
    () =>
      computeDailyFinanceSeries({
        entries,
        salaries,
        invoices,
        month: periodMode === 'month' ? selectedMonth : undefined,
      }),
    [entries, salaries, invoices, periodMode, selectedMonth]
  );

  const financeAuditEvents = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    const logs = activityLogs
      .filter(l => {
        const isFin =
          l.action.includes('Finance') ||
          l.action.includes('Salary') ||
          l.action.includes('Invoice') ||
          l.action.includes('Fixed Expense');
        if (!isFin) return false;
        if (auditFilter === 'entries' && !l.action.includes('Finance Entry')) return false;
        if (auditFilter === 'salaries' && !l.action.includes('Salary')) return false;
        if (auditFilter === 'invoices' && !l.action.includes('Invoice')) return false;
        if (auditFilter === 'reviewed' && l.action !== 'Finance Entry Reviewed') return false;
        return true;
      })
      .map(log => {
        const linkedEntry = log.targetId ? entryMap[log.targetId] : undefined;
        const linkedSalary = log.targetId ? salaryMap[log.targetId] : undefined;
        const linkedInvoice = log.targetId ? invoiceMap[log.targetId] : undefined;

        let resolvedDetail = log.metadata || log.target;
        if (linkedEntry) {
          resolvedDetail = `${getEntryTypeLabel(linkedEntry.type)} — ${linkedEntry.title} (${formatFinanceAmount(linkedEntry.amount, linkedEntry.currency)})`;
        } else if (linkedSalary) {
          resolvedDetail = `راتب ${linkedSalary.employeeName} (${linkedSalary.month}) — ${formatFinanceAmount(linkedSalary.netSalary, linkedSalary.currency)}`;
        } else if (linkedInvoice) {
          resolvedDetail = `فاتورة ${linkedInvoice.invoiceNumber} — ${linkedInvoice.clientName} (${formatFinanceAmount(linkedInvoice.total, linkedInvoice.currency)})`;
        }

        return {
          id: log.id,
          timestamp: log.timestamp,
          companyName: companyMap[log.companyId || '']?.name || log.companyId || 'المجموعة',
          actorName: log.actorName,
          actionLabel: getFinanceActionArabicLabel(log.action),
          action: log.action,
          detail: resolvedDetail,
          linkedEntry,
        };
      });

    return logs.filter(item => {
      if (!q) return true;
      return `${item.actionLabel} ${item.detail} ${item.actorName} ${item.companyName}`
        .toLowerCase()
        .includes(q);
    });
  }, [activityLogs, auditFilter, auditSearch, companyMap, entryMap, invoiceMap, salaryMap]);

  return (
    <div className="space-y-5">
      {/* Period Controls + Export */}
      <Card className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-[#F1F3F5] p-1 rounded-full">
            <button
              type="button"
              onClick={() => setPeriodMode('day')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                periodMode === 'day' ? 'bg-[#18181B] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              تقرير يومي
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('month')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                periodMode === 'month' ? 'bg-[#18181B] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              تقرير شهري
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('all')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                periodMode === 'all' ? 'bg-[#18181B] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              إجمالي كل الفترات
            </button>
          </div>

          {periodMode === 'day' && (
            <input
              type="date"
              value={selectedDay}
              onChange={e => setSelectedDay(e.target.value)}
              className="px-3.5 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 focus:bg-white focus:border-[#22C55E] focus:outline-none"
            />
          )}

          {periodMode === 'month' && (
            <input
              type="month"
              value={selectedMonth}
              onChange={e => setSelectedMonth(e.target.value)}
              className="px-3.5 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 focus:bg-white focus:border-[#22C55E] focus:outline-none"
            />
          )}
        </div>

        <Button
          size="sm"
          variant="outline"
          isLoading={isExporting}
          leftIcon={<FileSpreadsheet className="w-4 h-4 text-emerald-600" />}
          onClick={onExportExcel}
        >
          تصدير التقرير الكامل (Excel)
        </Button>
      </Card>

      {/* Period KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        <Card className="p-4">
          <p className="text-[11px] font-semibold text-slate-500">الإيرادات المحققة</p>
          <p className="text-sm font-extrabold text-emerald-700 mt-1 tabular-nums">
            {formatFinanceAmount(periodTotals.income)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold text-slate-500">المصاريف التشغيلية</p>
          <p className="text-sm font-extrabold text-orange-700 mt-1 tabular-nums">
            {formatFinanceAmount(periodTotals.operatingExpense)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold text-slate-500">الرواتب المصروفة</p>
          <p className="text-sm font-extrabold text-slate-900 mt-1 tabular-nums">
            {formatFinanceAmount(periodTotals.salariesPaid)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] font-semibold text-slate-500">المسحوبات المنصرفة</p>
          <p className="text-sm font-extrabold text-purple-700 mt-1 tabular-nums">
            {formatFinanceAmount(periodTotals.withdrawalsPaid)}
          </p>
        </Card>
        <Card className="p-4 col-span-2 md:col-span-1">
          <p className="text-[11px] font-semibold text-slate-500">صافي الرصيد الفعلي</p>
          <p
            className={`text-sm font-extrabold mt-1 tabular-nums ${
              periodTotals.netBalance >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatFinanceAmount(periodTotals.netBalance)}
          </p>
        </Card>
      </div>

      {/* Comparative Breakdown by Company */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#16A34A]" />
            <h3 className="text-sm font-bold text-slate-900">
              التقرير المالي المقارن حسب الشركة
              {periodMode === 'day'
                ? ` — يوم ${selectedDay}`
                : periodMode === 'month'
                ? ` — شهر ${selectedMonth}`
                : ' — الإجمالي التراكمي'}
            </h3>
          </div>
          {periodMode === 'month' && (
            <span className="text-[11px] text-slate-500 tabular-nums">
              أيام النشاط في الشهر: {monthlySummary.daysWithActivity} يوم
            </span>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200/80">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3 font-bold">الشركة</th>
                <th className="py-2.5 px-3 font-bold">الإيرادات</th>
                <th className="py-2.5 px-3 font-bold">مصاريف تشغيلية</th>
                <th className="py-2.5 px-3 font-bold">الرواتب المصروفة</th>
                <th className="py-2.5 px-3 font-bold">مسحوبات منصرفة</th>
                <th className="py-2.5 px-3 font-bold">صادرة غير مسددة</th>
                <th className="py-2.5 px-3 font-bold">واردة غير مسددة</th>
                <th className="py-2.5 px-3 font-bold">صافي الرصيد الفعلي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {companyRows.map(row => (
                <tr key={row.companyId} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-2.5 px-3 font-bold text-slate-900">{row.companyName}</td>
                  <td className="py-2.5 px-3 tabular-nums font-bold text-emerald-700">
                    {formatFinanceAmount(row.income)}
                  </td>
                  <td className="py-2.5 px-3 tabular-nums text-orange-700">
                    {formatFinanceAmount(row.operatingExpense)}
                  </td>
                  <td className="py-2.5 px-3 tabular-nums text-slate-800">
                    {formatFinanceAmount(row.salariesPaid)}
                    {row.salariesPending > 0 && (
                      <div className="text-[10px] text-amber-600">
                        متبقي: {formatFinanceAmount(row.salariesPending)}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 tabular-nums text-purple-700">
                    {formatFinanceAmount(row.withdrawalsPaid)}
                    {row.withdrawalsPending > 0 && (
                      <div className="text-[10px] text-slate-400">
                        معلق: {formatFinanceAmount(row.withdrawalsPending)}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-3 tabular-nums text-amber-700">
                    {formatFinanceAmount(row.outgoingUnpaid)}
                  </td>
                  <td className="py-2.5 px-3 tabular-nums text-rose-700">
                    {formatFinanceAmount(row.incomingUnpaid)}
                  </td>
                  <td
                    className={`py-2.5 px-3 tabular-nums font-extrabold ${
                      row.netBalance >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {formatFinanceAmount(row.netBalance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Daily Timeline Table */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-[#16A34A]" />
          <h3 className="text-sm font-bold text-slate-900">
            سجل التدفقات اليومية {periodMode === 'month' ? `(${selectedMonth})` : ''}
          </h3>
        </div>
        {dailyRows.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">لا توجد حركات مالية مسجلة في هذه الفترة.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200/80 max-h-72">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 font-bold">التاريخ</th>
                  <th className="py-2.5 px-3 font-bold">الإيراد اليومي</th>
                  <th className="py-2.5 px-3 font-bold">مصاريف تشغيلية</th>
                  <th className="py-2.5 px-3 font-bold">رواتب مصروفة</th>
                  <th className="py-2.5 px-3 font-bold">مسحوبات منصرفة</th>
                  <th className="py-2.5 px-3 font-bold">صافي اليوم</th>
                  <th className="py-2.5 px-3 font-bold">الحركات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dailyRows.map(d => (
                  <tr key={d.date} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-bold tabular-nums text-slate-800">{d.date}</td>
                    <td className="py-2.5 px-3 tabular-nums font-bold text-emerald-700">
                      {formatFinanceAmount(d.income)}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-orange-700">
                      {formatFinanceAmount(d.operatingExpense + d.generalExpense)}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-slate-800">
                      {formatFinanceAmount(d.salariesPaid)}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-purple-700">
                      {formatFinanceAmount(d.withdrawalsPaid)}
                    </td>
                    <td
                      className={`py-2.5 px-3 tabular-nums font-extrabold ${
                        d.net >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatFinanceAmount(d.net)}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-slate-500">{d.transactionsCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Audit & History Log */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#16A34A]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">سجل العمليات المالية السابقة والتدقيق</h3>
              <p className="text-[11px] text-slate-500">
                تتبع تاريخ الإضافة والتعديل والصرف والمراجعة لكافة المعاملات المالية.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                value={auditSearch}
                onChange={e => setAuditSearch(e.target.value)}
                placeholder="بحث في السجل..."
                className="w-full pr-9 pl-3 py-1.5 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-[#22C55E] focus:outline-none"
              />
            </div>
            <select
              value={auditFilter}
              onChange={e =>
                setAuditFilter(
                  e.target.value as 'all' | 'entries' | 'salaries' | 'invoices' | 'reviewed'
                )
              }
              className="px-3.5 py-1.5 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
            >
              <option value="all">جميع العمليات</option>
              <option value="entries">الحركات المالية</option>
              <option value="reviewed">عمليات المراجعة والاعتماد</option>
              <option value="salaries">الرواتب</option>
              <option value="invoices">الفواتير</option>
            </select>
          </div>
        </div>

        {financeAuditEvents.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="w-6 h-6" />}
            title="لا توجد عمليات مسجلة في السجل"
            description="ستظهر هنا كل عمليات الإضافة والتعديل والصرف والمراجعة فور تنفيذها."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200/80 max-h-96">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 font-bold">التاريخ والوقت</th>
                  <th className="py-2.5 px-3 font-bold">الشركة</th>
                  <th className="py-2.5 px-3 font-bold">الإجراء</th>
                  <th className="py-2.5 px-3 font-bold">التفاصيل</th>
                  <th className="py-2.5 px-3 font-bold">بواسطة</th>
                  <th className="py-2.5 px-3 font-bold text-center">مراجعة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {financeAuditEvents.slice(0, 100).map(ev => (
                  <tr key={ev.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 tabular-nums text-slate-500 whitespace-nowrap">
                      {(ev.timestamp || '').slice(0, 16).replace('T', ' ')}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 font-medium">{ev.companyName}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          ev.action === 'Finance Entry Reviewed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : ev.action.includes('Deleted')
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {ev.action === 'Finance Entry Reviewed' && (
                          <CheckCircle2 className="w-3 h-3" />
                        )}
                        {ev.actionLabel}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 font-medium">
                      {ev.detail}
                      {ev.linkedEntry && (
                        <span className="text-[10px] text-slate-400 mr-2">
                          ({getEntryStatusLabel(ev.linkedEntry.status, ev.linkedEntry.type)})
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{ev.actorName}</td>
                    <td className="py-2.5 px-3 text-center">
                      {ev.linkedEntry ? (
                        <button
                          type="button"
                          onClick={() => onInspectEntry(ev.linkedEntry!)}
                          className="px-2.5 py-1 rounded-full bg-[#E8F8EE] hover:bg-[#DCFCE7] text-[#15803D] text-[11px] font-bold cursor-pointer"
                        >
                          مراجعة التفاصيل
                        </button>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
