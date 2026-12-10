import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Wallet,
  TrendingDown,
  TrendingUp,
  Trash2,
  Edit2,
  Eye,
  CheckCircle2,
  Building2,
} from 'lucide-react';
import type {
  Company,
  DailyRevenue,
  FinanceEntry,
  FinanceExpense,
  FinanceExpenseCategory,
  FinanceInvoice,
  OperatingExpense,
  User,
} from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useCompany } from '../../context/CompanyContext';
import { useToast } from '../../context/ToastContext';
import { DataService } from '../../services/data/dataService';
import { PARENT_COMPANY_ID } from '../../config/companies';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import {
  dayKeyOf,
  formatCount,
  formatEGP,
  resolveInvoiceEffectiveStatus,
  roundCurrency,
  UnifiedFinanceSummary,
} from '../../utils/finance';

interface OverviewTabProps {
  selectedMonth: string;
  revenues: DailyRevenue[];
  operating: OperatingExpense[];
  expenses: FinanceExpense[];
  entries: FinanceEntry[];
  invoices: FinanceInvoice[];
  companies: Company[];
  summary: UnifiedFinanceSummary;
  search: string;
  onFocusRevenue: (focus: () => void) => void;
  onOpenInvoiceModal: (direction: 'issued' | 'received', invoice?: FinanceInvoice) => void;
  onReviewEntry: (entry: FinanceEntry) => void;
}

export function OverviewTab({
  selectedMonth,
  revenues,
  operating,
  expenses,
  entries,
  invoices,
  companies,
  summary,
  search,
  onFocusRevenue,
  onOpenInvoiceModal,
  onReviewEntry,
}: OverviewTabProps) {
  const { currentUser } = useAuth();
  const { activeCompanyId, defaultWriteCompanyId } = useCompany();
  const { showToast } = useToast();
  const revenueInputRef = useRef<HTMLInputElement>(null);

  const today = useMemo(() => new Date(), []);
  const todayKey = dayKeyOf(today);
  const writeCompanyId = activeCompanyId === PARENT_COMPANY_ID ? defaultWriteCompanyId : activeCompanyId;
  const companyMap = useMemo(() => Object.fromEntries(companies.map(c => [c.id, c])), [companies]);

  // Quick-add states
  const [revenueAmount, setRevenueAmount] = useState('');
  const [revenueDate, setRevenueDate] = useState(todayKey);
  const [revenueNote, setRevenueNote] = useState('');
  const [isSavingRevenue, setIsSavingRevenue] = useState(false);

  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseCategory, setExpenseCategory] = useState<FinanceExpenseCategory>('صيانة');
  const [expenseNote, setExpenseNote] = useState('');
  const [isSavingExpense, setIsSavingExpense] = useState(false);

  // Quick-add withdrawal states
  const [withdrawalAmount, setWithdrawalAmount] = useState('');
  const [withdrawalReason, setWithdrawalReason] = useState('');
  const [withdrawalResponsible, setWithdrawalResponsible] = useState('');
  const [withdrawalPaidNow, setWithdrawalPaidNow] = useState(true);
  const [isSavingWithdrawal, setIsSavingWithdrawal] = useState(false);

  // Operating fixed expense modal
  const [isOpModalOpen, setIsOpModalOpen] = useState(false);
  const [editingOp, setEditingOp] = useState<OperatingExpense | null>(null);
  const [opLabel, setOpLabel] = useState('');
  const [opAmount, setOpAmount] = useState('');
  const [opActiveFrom, setOpActiveFrom] = useState(selectedMonth);
  const [opActiveTo, setOpActiveTo] = useState('');

  // Edit daily revenue modal
  const [editingRevenue, setEditingRevenue] = useState<DailyRevenue | null>(null);
  const [editRevAmount, setEditRevAmount] = useState('');
  const [editRevDate, setEditRevDate] = useState('');
  const [editRevNote, setEditRevNote] = useState('');

  // Edit variable expense modal
  const [editingExpense, setEditingExpense] = useState<FinanceExpense | null>(null);
  const [editExpAmount, setEditExpAmount] = useState('');
  const [editExpCategory, setEditExpCategory] = useState<FinanceExpenseCategory>('صيانة');
  const [editExpNote, setEditExpNote] = useState('');

  // Details review modal for revenue / expense
  const [reviewItem, setReviewItem] = useState<
    | { kind: 'revenue'; item: DailyRevenue }
    | { kind: 'expense'; item: FinanceExpense }
    | { kind: 'operating'; item: OperatingExpense }
    | null
  >(null);

  const [invoiceTab, setInvoiceTab] = useState<'issued' | 'received'>('issued');
  const [deductionTab, setDeductionTab] = useState<'expenses' | 'fixed' | 'withdrawals'>('expenses');

  useEffect(() => {
    onFocusRevenue(() => revenueInputRef.current?.focus());
  }, [onFocusRevenue]);

  const projectedRevenue = summary.monthlyRevenue + (Number(revenueAmount) || 0);
  const projectedNet = projectedRevenue - summary.totalDeductions;

  const monthRevenues = useMemo(
    () =>
      revenues
        .filter(row => (row.date || '').slice(0, 7) === selectedMonth)
        .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt.localeCompare(a.createdAt)),
    [revenues, selectedMonth]
  );

  const todayMoves = useMemo(
    () => monthRevenues.filter(row => (row.date || '').slice(0, 10) === todayKey),
    [monthRevenues, todayKey]
  );

  const monthExpenses = useMemo(
    () =>
      expenses
        .filter(row => (row.date || '').slice(0, 7) === selectedMonth)
        .sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [expenses, selectedMonth]
  );

  const activeOperating = useMemo(
    () =>
      operating.filter(
        row => row.activeFrom <= selectedMonth && (!row.activeTo || row.activeTo >= selectedMonth)
      ),
    [operating, selectedMonth]
  );

  const monthWithdrawals = useMemo(
    () =>
      entries
        .filter(
          e =>
            e.type === 'withdrawal' &&
            e.status !== 'cancelled' &&
            (e.date || '').slice(0, 7) === selectedMonth
        )
        .sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [entries, selectedMonth]
  );

  const saveRevenue = async () => {
    if (!currentUser) return;
    const amount = Number(revenueAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('أدخل قيمة إيراد صحيحة أكبر من صفر', 'error');
      return;
    }
    setIsSavingRevenue(true);
    try {
      await DataService.createDailyRevenue(
        {
          companyId: writeCompanyId,
          date: (revenueDate || todayKey).slice(0, 10),
          amount,
          currency: 'EGP',
          note: revenueNote.trim() || undefined,
        },
        currentUser
      );
      setRevenueAmount('');
      setRevenueNote('');
      showToast('تم حفظ الإيراد اليومي وتحديث الإيراد الشهري', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الإيراد', 'error');
    } finally {
      setIsSavingRevenue(false);
    }
  };

  const handleSaveEditRevenue = async () => {
    if (!currentUser || !editingRevenue) return;
    const amount = Number(editRevAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('أدخل قيمة صحيحة أكبر من صفر', 'error');
      return;
    }
    try {
      await DataService.updateDailyRevenue(
        editingRevenue.id,
        {
          amount,
          date: editRevDate.slice(0, 10),
          note: editRevNote.trim() || undefined,
        },
        currentUser
      );
      setEditingRevenue(null);
      showToast('تم تعديل الإيراد اليومي بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تعديل الإيراد', 'error');
    }
  };

  const deleteRevenue = async (row: DailyRevenue) => {
    if (!currentUser) return;
    try {
      await DataService.deleteDailyRevenue(row.id, currentUser);
      showToast('تم حذف الإيراد اليومي', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف الإيراد', 'error');
    }
  };

  const saveExpense = async () => {
    if (!currentUser) return;
    const amount = Number(expenseAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('أدخل قيمة مصروف صحيحة أكبر من صفر', 'error');
      return;
    }
    setIsSavingExpense(true);
    try {
      await DataService.createFinanceExpense(
        {
          companyId: writeCompanyId,
          category: expenseCategory,
          amount,
          date: `${selectedMonth === todayKey.slice(0, 7) ? todayKey : `${selectedMonth}-01`}T12:00:00.000Z`,
          note: expenseNote.trim() || undefined,
        },
        currentUser
      );
      setExpenseAmount('');
      setExpenseNote('');
      showToast('تم حفظ المصروف التشغيلي وخصمه من الإيرادات', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ المصروف', 'error');
    } finally {
      setIsSavingExpense(false);
    }
  };

  const handleSaveEditExpense = async () => {
    if (!currentUser || !editingExpense) return;
    const amount = Number(editExpAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('أدخل قيمة صحيحة أكبر من صفر', 'error');
      return;
    }
    try {
      await DataService.updateFinanceExpense(
        editingExpense.id,
        {
          amount,
          category: editExpCategory,
          note: editExpNote.trim() || undefined,
        },
        currentUser
      );
      setEditingExpense(null);
      showToast('تم تحديث المصروف التشغيلي', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث المصروف', 'error');
    }
  };

  const deleteExpense = async (row: FinanceExpense) => {
    if (!currentUser) return;
    try {
      await DataService.deleteFinanceExpense(row.id, currentUser);
      showToast('تم حذف المصروف', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف المصروف', 'error');
    }
  };

  const saveWithdrawal = async () => {
    if (!currentUser) return;
    const amount = Number(withdrawalAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('أدخل قيمة مسحوبات صحيحة أكبر من صفر', 'error');
      return;
    }
    if (!withdrawalReason.trim()) {
      showToast('أدخل سبب المسحوبات', 'error');
      return;
    }
    setIsSavingWithdrawal(true);
    try {
      const responsible = withdrawalResponsible.trim() || currentUser.displayName || 'غير محدد';
      await DataService.createFinanceEntry(
        {
          companyId: writeCompanyId,
          type: 'withdrawal',
          category: responsible,
          title: withdrawalReason.trim(),
          amount,
          currency: 'EGP',
          date: selectedMonth === todayKey.slice(0, 7) ? todayKey : `${selectedMonth}-01`,
          status: withdrawalPaidNow ? 'paid' : 'pending',
          paymentMethod: 'نقدي',
          notes: `المسؤول: ${responsible}`,
        },
        currentUser
      );
      setWithdrawalAmount('');
      setWithdrawalReason('');
      setWithdrawalResponsible('');
      showToast(
        withdrawalPaidNow
          ? 'تم تسجيل المسحوب وصرفه وخصمه من الرصيد'
          : 'تم تسجيل المسحوب كمعلق (لن يُخصم حتى تنفيذ الصرف الفعلي)',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل المسحوبات', 'error');
    } finally {
      setIsSavingWithdrawal(false);
    }
  };

  const executeWithdrawalDisbursement = async (entry: FinanceEntry) => {
    if (!currentUser) return;
    try {
      await DataService.updateFinanceEntry(
        entry.id,
        { status: 'paid' },
        currentUser
      );
      showToast('تم تنفيذ صرف المسحوب وخصمه من الرصيد الفعلي', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تنفيذ الصرف', 'error');
    }
  };

  const openOpModal = (item?: OperatingExpense) => {
    if (item) {
      setEditingOp(item);
      setOpLabel(item.label);
      setOpAmount(String(item.amount));
      setOpActiveFrom(item.activeFrom);
      setOpActiveTo(item.activeTo || '');
    } else {
      setEditingOp(null);
      setOpLabel('');
      setOpAmount('');
      setOpActiveFrom(selectedMonth);
      setOpActiveTo('');
    }
    setIsOpModalOpen(true);
  };

  const saveOperatingExpense = async () => {
    if (!currentUser) return;
    const amount = Number(opAmount);
    if (!opLabel.trim() || !Number.isFinite(amount) || amount <= 0) {
      showToast('أدخل اسم المصروف الثابت وقيمة أكبر من صفر', 'error');
      return;
    }
    try {
      if (editingOp) {
        await DataService.updateOperatingExpense(
          editingOp.id,
          {
            label: opLabel.trim(),
            amount: roundCurrency(amount),
            activeFrom: opActiveFrom,
            activeTo: opActiveTo.trim() || undefined,
          },
          currentUser
        );
        showToast('تم تحديث المصروف التشغيلي الثابت', 'success');
      } else {
        await DataService.createOperatingExpense(
          {
            companyId: writeCompanyId,
            label: opLabel.trim(),
            amount: roundCurrency(amount),
            cadence: 'monthly',
            activeFrom: opActiveFrom,
            activeTo: opActiveTo.trim() || undefined,
          },
          currentUser
        );
        showToast('تمت إضافة المصروف التشغيلي الثابت', 'success');
      }
      setIsOpModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ المصروف الثابت', 'error');
    }
  };

  const deleteOperatingExpense = async (item: OperatingExpense) => {
    if (!currentUser) return;
    try {
      await DataService.deleteOperatingExpense(item.id, currentUser);
      showToast('تم حذف المصروف التشغيلي الثابت', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حذف المصروف الثابت', 'error');
    }
  };

  const toggleInvoicePaid = async (invoice: FinanceInvoice) => {
    if (!currentUser) return;
    const effective = resolveInvoiceEffectiveStatus(invoice, todayKey);
    const nextPaid = effective !== 'paid';
    try {
      await DataService.updateFinanceInvoice(
        invoice.id,
        {
          status: nextPaid ? 'paid' : 'sent',
          amountPaid: nextPaid ? invoice.total : 0,
        },
        currentUser,
        { syncFinanceEntry: false }
      );
      showToast(
        nextPaid ? 'تم تحديد الفاتورة كمسددة' : 'تمت إعادة الفاتورة إلى غير مسددة',
        'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث حالة الفاتورة', 'error');
    }
  };

  const monthDate = useMemo(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    return new Date(y || today.getFullYear(), (m || today.getMonth() + 1) - 1, 1);
  }, [selectedMonth, today]);

  const monthName = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    month: 'long',
    year: 'numeric',
  }).format(monthDate);

  const issuedInvoices = useMemo(
    () => invoices.filter(inv => (inv.direction || 'issued') === 'issued' && inv.status !== 'cancelled'),
    [invoices]
  );
  const receivedInvoices = useMemo(
    () => invoices.filter(inv => inv.direction === 'received' && inv.status !== 'cancelled'),
    [invoices]
  );

  const filteredInvoices = useMemo(() => {
    const list = invoiceTab === 'issued' ? issuedInvoices : receivedInvoices;
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(inv =>
      `${inv.invoiceNumber} ${inv.clientName} ${inv.notes || ''} ${companyMap[inv.companyId]?.name || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [invoiceTab, issuedInvoices, receivedInvoices, search, companyMap]);

  const movementCount = formatCount(todayMoves.length, 'حركة واحدة', 'حركتان', 'حركات', 'حركة');
  const expenseCount = formatCount(monthExpenses.length, 'مصروف واحد', 'مصروفان', 'مصروفات', 'مصروف');

  return (
    <div className="space-y-5">
      {/* Main 2-column grid: Revenues | Deductions (Salaries + Operating + Withdrawals) */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,.85fr)] gap-4">
        {/* Revenues Card */}
        <section className="rounded-2xl border border-line bg-white p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-green-tint text-green-700 flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </span>
                <h3 className="text-[15px] font-bold text-ink">الإيرادات</h3>
              </div>
              <span className="rounded-full bg-page-2 border border-line px-3 py-1 text-[11px] font-medium text-ink-3">
                {monthName}
              </span>
            </div>

            <div className="mt-4 flex items-end gap-6">
              <div>
                <p className="text-[11px] text-ink-3">إيراد اليوم</p>
                <p className="text-2xl font-bold text-green-700 tabular-nums mt-0.5">
                  {formatEGP(summary.dailyRevenueToday)}
                </p>
              </div>
              <div className="border-r border-line pr-6">
                <p className="text-[11px] text-ink-3">الإيراد الشهري (تلقائي)</p>
                <p className="text-lg font-bold text-ink tabular-nums mt-0.5">
                  {formatEGP(summary.monthlyRevenue)}
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap sm:flex-nowrap items-end gap-2">
              <label className="flex-1 min-w-[120px] text-[11px] font-semibold text-ink-3">
                قيمة الإيراد (EGP)
                <input
                  ref={revenueInputRef}
                  aria-label="إيراد جديد"
                  value={revenueAmount}
                  onChange={e => setRevenueAmount(e.target.value)}
                  type="number"
                  min="0"
                  placeholder="0"
                  className="mt-1 h-10 w-full rounded-full bg-field px-4 text-sm font-bold text-ink outline-none focus:ring-2 focus:ring-green/20 focus:bg-white transition-all"
                />
              </label>
              <label className="w-32 text-[11px] font-semibold text-ink-3">
                التاريخ
                <input
                  aria-label="تاريخ الإيراد"
                  value={revenueDate}
                  onChange={e => setRevenueDate(e.target.value)}
                  type="date"
                  className="mt-1 h-10 w-full rounded-full bg-field px-3 text-xs text-ink outline-none focus:bg-white"
                />
              </label>
              <label className="flex-1 min-w-[120px] text-[11px] font-semibold text-ink-3">
                بيان / ملاحظة
                <input
                  aria-label="ملاحظة الإيراد"
                  value={revenueNote}
                  onChange={e => setRevenueNote(e.target.value)}
                  type="text"
                  placeholder="اختياري..."
                  className="mt-1 h-10 w-full rounded-full bg-field px-4 text-xs text-ink outline-none focus:bg-white"
                />
              </label>
              <button
                type="button"
                disabled={isSavingRevenue}
                onClick={saveRevenue}
                className="h-10 rounded-full bg-green px-5 text-xs font-semibold text-white hover:bg-green-600 disabled:opacity-50 cursor-pointer shrink-0 transition-colors"
              >
                + حفظ
              </button>
            </div>
            <p className="mt-2 text-[11px] text-green-700 tabular-nums">
              بعد الحفظ · الإيراد الشهري {formatEGP(projectedRevenue)} · الصافي {formatEGP(projectedNet)}
            </p>
          </div>

          <div className="mt-4 border-t border-line pt-3">
            <div className="mb-2 flex justify-between items-center">
              <span className="text-xs font-bold text-ink">أحدث الإيرادات ({monthRevenues.length})</span>
              <span dir="rtl" className="text-[11px] text-ink-3 whitespace-nowrap">
                اليوم: {movementCount}
              </span>
            </div>
            {monthRevenues.length === 0 ? (
              <p className="text-xs text-ink-4 py-3 text-center">لا توجد إيرادات مسجّلة في هذا الشهر بعد.</p>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-line">
                {monthRevenues.slice(0, 6).map(row => (
                  <div key={row.id} className="group flex items-center justify-between py-2 text-xs gap-2 hover:bg-page-2/60 px-1.5 rounded-lg transition-colors">
                    <div className="min-w-0">
                      <span className="text-ink-2 font-medium tabular-nums">{row.date}</span>
                      {row.note && (
                        <span className="mr-2 text-ink-4 truncate">· {row.note}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="font-bold text-green-700 tabular-nums ml-2">
                        {formatEGP(row.amount)}
                      </span>
                      <button
                        type="button"
                        aria-label="مراجعة تفاصيل الإيراد"
                        onClick={() => setReviewItem({ kind: 'revenue', item: row })}
                        className="w-7 h-7 rounded-full text-ink-3 hover:text-ink hover:bg-white flex items-center justify-center cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="تعديل الإيراد"
                        onClick={() => {
                          setEditingRevenue(row);
                          setEditRevAmount(String(row.amount));
                          setEditRevDate(row.date);
                          setEditRevNote(row.note || '');
                        }}
                        className="w-7 h-7 rounded-full text-ink-3 hover:text-ink hover:bg-white flex items-center justify-center cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="حذف الإيراد"
                        onClick={() => deleteRevenue(row)}
                        className="w-7 h-7 rounded-full text-red hover:bg-red-tint flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Deductions Card: Compact Summary + Smooth Switcher */}
        <section className="rounded-2xl border border-line bg-white p-5 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-red-tint text-red flex items-center justify-center">
                  <TrendingDown className="w-4 h-4" />
                </span>
                <h3 className="text-[15px] font-bold text-ink">الاستقطاعات والمصروفات</h3>
              </div>
              <span className="text-sm font-bold text-red tabular-nums">
                {formatEGP(summary.totalDeductions)}
              </span>
            </div>

            {/* Compact Overview Rows */}
            <div className="grid grid-cols-3 gap-2 rounded-2xl bg-page-2 p-2.5 border border-line">
              <div className="text-center">
                <p className="text-[10px] text-ink-3">الرواتب المصروفة</p>
                <p className="text-xs font-bold text-ink tabular-nums mt-0.5">{formatEGP(summary.paidSalaries)}</p>
                {summary.pendingSalaries > 0 && (
                  <p className="text-[9.5px] text-amber tabular-nums">معلق: {formatEGP(summary.pendingSalaries)}</p>
                )}
              </div>
              <div className="text-center border-x border-line px-1">
                <p className="text-[10px] text-ink-3">التشغيل والمصاريف</p>
                <p className="text-xs font-bold text-ink tabular-nums mt-0.5">{formatEGP(summary.totalOperatingExpenses)}</p>
              </div>
              <div className="text-center">
                <p className="text-[10px] text-ink-3">المسحوبات المصروفة</p>
                <p className="text-xs font-bold text-purple tabular-nums mt-0.5">{formatEGP(summary.paidWithdrawals)}</p>
                {summary.pendingWithdrawals > 0 && (
                  <p className="text-[9.5px] text-amber tabular-nums">معلق: {formatEGP(summary.pendingWithdrawals)}</p>
                )}
              </div>
            </div>

            {/* Smooth Segmented Control for Deductions */}
            <div className="flex items-center gap-1 rounded-full bg-page-2 p-1 border border-line">
              <button
                type="button"
                onClick={() => setDeductionTab('expenses')}
                className={`flex-1 rounded-full py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                  deductionTab === 'expenses' ? 'bg-ink text-white' : 'text-ink-2 hover:text-ink'
                }`}
              >
                مصاريف تشغيلية ({monthExpenses.length})
              </button>
              <button
                type="button"
                onClick={() => setDeductionTab('fixed')}
                className={`flex-1 rounded-full py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                  deductionTab === 'fixed' ? 'bg-ink text-white' : 'text-ink-2 hover:text-ink'
                }`}
              >
                ثابتة شهرية ({activeOperating.length})
              </button>
              <button
                type="button"
                onClick={() => setDeductionTab('withdrawals')}
                className={`flex-1 rounded-full py-1.5 text-[11px] font-bold transition-colors cursor-pointer ${
                  deductionTab === 'withdrawals' ? 'bg-ink text-white' : 'text-ink-2 hover:text-ink'
                }`}
              >
                مسحوبات ({monthWithdrawals.length})
              </button>
            </div>

            {/* Sub-tab 1: Variable Operating Expenses */}
            {deductionTab === 'expenses' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-2">
                  <input
                    aria-label="مبلغ المصروف"
                    value={expenseAmount}
                    onChange={e => setExpenseAmount(e.target.value)}
                    type="number"
                    placeholder="المبلغ"
                    className="h-9 min-w-20 flex-1 rounded-full bg-field px-3 text-xs font-semibold outline-none focus:bg-white"
                  />
                  <select
                    aria-label="تصنيف المصروف"
                    value={expenseCategory}
                    onChange={e => setExpenseCategory(e.target.value as FinanceExpenseCategory)}
                    className="h-9 rounded-full bg-field px-3 text-xs outline-none"
                  >
                    {(['صيانة', 'نقل', 'مستلزمات', 'ضيافة', 'أخرى'] as FinanceExpenseCategory[]).map(
                      category => (
                        <option key={category} value={category}>
                          {category}
                        </option>
                      )
                    )}
                  </select>
                  <input
                    aria-label="تفاصيل المصروف"
                    value={expenseNote}
                    onChange={e => setExpenseNote(e.target.value)}
                    type="text"
                    placeholder="تفاصيل..."
                    className="h-9 min-w-24 flex-1 rounded-full bg-field px-3 text-xs outline-none focus:bg-white"
                  />
                  <button
                    type="button"
                    disabled={isSavingExpense}
                    onClick={saveExpense}
                    className="h-9 rounded-full bg-green px-3.5 text-xs font-semibold text-white hover:bg-green-600 cursor-pointer"
                  >
                    + حفظ
                  </button>
                </div>
                {monthExpenses.length === 0 ? (
                  <p className="text-xs text-ink-4 py-3 text-center">لا توجد مصاريف تشغيلية مسجلة هذا الشهر.</p>
                ) : (
                  <div className="max-h-44 overflow-y-auto divide-y divide-line">
                    {monthExpenses.slice(0, 6).map(row => (
                      <div key={row.id} className="flex items-center justify-between py-2 text-xs gap-2">
                        <div className="min-w-0">
                          <span className="font-semibold text-ink">{row.category}</span>
                          {row.note && <span className="mr-1.5 text-ink-4 truncate">· {row.note}</span>}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-bold text-red tabular-nums ml-1">{formatEGP(row.amount)}</span>
                          <button type="button" onClick={() => setReviewItem({ kind: 'expense', item: row })} className="text-ink-3 hover:text-ink cursor-pointer" title="مراجعة">
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingExpense(row);
                              setEditExpAmount(String(row.amount));
                              setEditExpCategory(row.category);
                              setEditExpNote(row.note || '');
                            }}
                            className="text-ink-3 hover:text-ink cursor-pointer"
                            title="تعديل"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => deleteExpense(row)} className="text-red cursor-pointer" title="حذف">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Sub-tab 2: Fixed Monthly Operating Expenses */}
            {deductionTab === 'fixed' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-ink-3">بنود شهرية ثابتة تُخصم تلقائياً</span>
                  <button
                    type="button"
                    onClick={() => openOpModal()}
                    className="rounded-full bg-green-tint border border-green-line px-3 py-1 text-[11px] font-semibold text-green-ink hover:bg-green-tint-2 cursor-pointer"
                  >
                    + إضافة بند ثابت
                  </button>
                </div>
                {activeOperating.length === 0 ? (
                  <p className="text-xs text-ink-4 py-3 text-center">لا توجد مصاريف ثابتة نشطة في {selectedMonth}.</p>
                ) : (
                  <div className="max-h-44 overflow-y-auto divide-y divide-line">
                    {activeOperating.map(op => (
                      <div key={op.id} className="flex items-center justify-between text-xs py-2">
                        <span className="font-semibold text-ink">{op.label}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-red tabular-nums">{formatEGP(op.amount)}</span>
                          <button type="button" onClick={() => openOpModal(op)} className="text-ink-3 hover:text-ink cursor-pointer" title="تعديل">
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button type="button" onClick={() => deleteOperatingExpense(op)} className="text-red cursor-pointer" title="حذف">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Sub-tab 3: Withdrawals */}
            {deductionTab === 'withdrawals' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <input
                    aria-label="قيمة المسحوب"
                    value={withdrawalAmount}
                    onChange={e => setWithdrawalAmount(e.target.value)}
                    type="number"
                    placeholder="القيمة"
                    className="h-9 rounded-full bg-field px-3 text-xs font-semibold outline-none focus:bg-white"
                  />
                  <input
                    aria-label="سبب المسحوب"
                    value={withdrawalReason}
                    onChange={e => setWithdrawalReason(e.target.value)}
                    type="text"
                    placeholder="السبب"
                    className="h-9 rounded-full bg-field px-3 text-xs outline-none focus:bg-white"
                  />
                  <input
                    aria-label="المسؤول عن المسحوب"
                    value={withdrawalResponsible}
                    onChange={e => setWithdrawalResponsible(e.target.value)}
                    type="text"
                    placeholder="المسؤول"
                    className="h-9 rounded-full bg-field px-3 text-xs outline-none focus:bg-white"
                  />
                  <button
                    type="button"
                    disabled={isSavingWithdrawal}
                    onClick={saveWithdrawal}
                    className="h-9 rounded-full bg-ink px-3 text-xs font-semibold text-white hover:bg-neutral-800 cursor-pointer"
                  >
                    + تسجيل
                  </button>
                </div>
                <label className="inline-flex items-center gap-2 text-[11px] text-ink-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={withdrawalPaidNow}
                    onChange={e => setWithdrawalPaidNow(e.target.checked)}
                    className="rounded border-line-2 text-green-600"
                  />
                  <span>تم تنفيذ الصرف الفعلي (يُخصم فوراً من الرصيد)</span>
                </label>
                {monthWithdrawals.length === 0 ? (
                  <p className="text-xs text-ink-4 py-2 text-center">لا توجد مسحوبات مسجلة هذا الشهر.</p>
                ) : (
                  <div className="max-h-36 overflow-y-auto divide-y divide-line">
                    {monthWithdrawals.slice(0, 5).map(w => (
                      <div key={w.id} className="flex items-center justify-between py-2 text-xs gap-2">
                        <div className="min-w-0">
                          <span className="font-semibold text-ink">{w.title}</span>
                          <span className="mr-1.5 text-[11px] text-ink-3">({w.category})</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className={`font-bold tabular-nums ${w.status === 'paid' ? 'text-purple' : 'text-amber'}`}>
                            {formatEGP(w.amount)}
                          </span>
                          {w.status !== 'paid' && (
                            <button
                              type="button"
                              onClick={() => executeWithdrawalDisbursement(w)}
                              className="rounded-full bg-green-tint px-2 py-0.5 text-[10px] font-bold text-green-ink border border-green-line cursor-pointer"
                            >
                              تنفيذ الصرف
                            </button>
                          )}
                          <button type="button" onClick={() => onReviewEntry(w)} className="text-ink-3 hover:text-ink cursor-pointer" title="تفاصيل">
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-xs">
            <span className="font-bold text-ink">إجمالي المستقطع الفعلي ({expenseCount})</span>
            <span className="text-sm font-bold text-red tabular-nums">{formatEGP(summary.totalDeductions)}</span>
          </div>
        </section>
      </div>

      {/* Invoices Section (Issued vs Received) */}
      <section className="rounded-2xl border border-line bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold text-ink">الفواتير</h3>
            <p className="text-[11px] text-ink-4 mt-0.5 tabular-nums">
              صادرة غير مسددة (مستحق لنا): {formatEGP(summary.issuedUnpaid)} · واردة غير مسددة (مستحق علينا): {formatEGP(summary.receivedUnpaid)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div role="tablist" className="w-fit rounded-full border border-line bg-page-2 p-1">
              <button
                role="tab"
                aria-selected={invoiceTab === 'issued'}
                onClick={() => setInvoiceTab('issued')}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                  invoiceTab === 'issued' ? 'bg-ink text-white' : 'text-ink-2'
                }`}
              >
                فواتير صادرة ({issuedInvoices.length})
              </button>
              <button
                role="tab"
                aria-selected={invoiceTab === 'received'}
                onClick={() => setInvoiceTab('received')}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${
                  invoiceTab === 'received' ? 'bg-ink text-white' : 'text-ink-2'
                }`}
              >
                فواتير واردة ({receivedInvoices.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => onOpenInvoiceModal(invoiceTab)}
              className="h-9 rounded-full bg-green px-3.5 text-xs font-semibold text-white hover:bg-green-600 cursor-pointer"
            >
              <Plus className="inline w-3.5 h-3.5 ml-1" />
              إضافة فاتورة {invoiceTab === 'issued' ? 'صادرة' : 'واردة'}
            </button>
          </div>
        </div>

        {filteredInvoices.length === 0 ? (
          <EmptyMessage />
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full caption-bottom">
              <caption className="sr-only">
                جدول فواتير {invoiceTab === 'issued' ? 'صادرة' : 'واردة'}
              </caption>
              <thead>
                <tr className="border-b border-line text-[11px] text-ink-3 text-right">
                  <th className="py-3 px-2">رقم الفاتورة</th>
                  <th className="py-3 px-2">الشركة المرتبطة</th>
                  <th className="py-3 px-2">الوصف</th>
                  <th className="py-3 px-2">التاريخ</th>
                  <th className="py-3 px-2">القيمة</th>
                  <th className="py-3 px-2">حالة السداد</th>
                  <th className="py-3 px-2">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {filteredInvoices.map(invoice => {
                  const effective = resolveInvoiceEffectiveStatus(invoice, todayKey);
                  const isPaid = effective === 'paid';
                  const isOverdue = effective === 'overdue';
                  const desc = invoice.notes || invoice.items?.[0]?.description || '—';
                  return (
                    <tr
                      key={invoice.id}
                      className={`border-b border-line text-xs ${
                        isOverdue ? 'bg-red-tint/40' : 'hover:bg-page-2'
                      }`}
                    >
                      <td className="py-3 px-2 font-mono font-semibold text-ink-2">
                        {invoice.invoiceNumber}
                      </td>
                      <td className="py-3 px-2">
                        <div className="font-semibold text-ink">{invoice.clientName}</div>
                        <div className="text-[10px] text-ink-4 flex items-center gap-1">
                          <Building2 className="w-3 h-3" />
                          {companyMap[invoice.companyId]?.name || invoice.companyId}
                        </div>
                      </td>
                      <td className="py-3 px-2 text-ink-2 max-w-[200px] truncate">{desc}</td>
                      <td className="py-3 px-2 tabular-nums text-ink-3">
                        <div>{invoice.issueDate}</div>
                        {!isPaid && (
                          <div className={`text-[10px] ${isOverdue ? 'text-red font-bold' : ''}`}>
                            استحقاق: {invoice.dueDate}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-2 font-bold tabular-nums">{formatEGP(invoice.total)}</td>
                      <td className="py-3 px-2">
                        <button
                          type="button"
                          aria-pressed={isPaid}
                          onClick={() => toggleInvoicePaid(invoice)}
                          className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold cursor-pointer ${
                            isPaid
                              ? 'border-green-line bg-green-tint text-green-ink'
                              : 'border-amber-line bg-amber-tint text-amber'
                          }`}
                        >
                          <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-current" />
                          {isPaid ? 'مسددة' : 'غير مسددة'}
                        </button>
                      </td>
                      <td className="py-3 px-2">
                        <button
                          type="button"
                          onClick={() => onOpenInvoiceModal(invoice.direction || 'issued', invoice)}
                          className="text-ink-3 hover:text-ink cursor-pointer"
                          title="تعديل / مراجعة"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-[11px] text-ink-4">{monthName} · مرتبط بقاعدة البيانات الفعلية · تحديث لحظي</p>

      {/* Edit Daily Revenue Modal */}
      <Modal
        isOpen={!!editingRevenue}
        onClose={() => setEditingRevenue(null)}
        title="تعديل الإيراد اليومي"
        maxWidth="sm"
      >
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-ink-2">
            القيمة (EGP)
            <input
              type="number"
              min="0"
              value={editRevAmount}
              onChange={e => setEditRevAmount(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line-2 px-3 py-2 text-sm font-bold"
            />
          </label>
          <label className="block text-xs font-semibold text-ink-2">
            التاريخ
            <input
              type="date"
              value={editRevDate}
              onChange={e => setEditRevDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line-2 px-3 py-2 text-xs"
            />
          </label>
          <label className="block text-xs font-semibold text-ink-2">
            ملاحظات
            <input
              type="text"
              value={editRevNote}
              onChange={e => setEditRevNote(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line-2 px-3 py-2 text-xs"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button size="sm" variant="outline" onClick={() => setEditingRevenue(null)}>
              إلغاء
            </Button>
            <Button size="sm" variant="primary" onClick={handleSaveEditRevenue}>
              حفظ التعديل
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Variable Expense Modal */}
      <Modal
        isOpen={!!editingExpense}
        onClose={() => setEditingExpense(null)}
        title="تعديل المصروف التشغيلي"
        maxWidth="sm"
      >
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-ink-2">
            القيمة (EGP)
            <input
              type="number"
              min="0"
              value={editExpAmount}
              onChange={e => setEditExpAmount(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line-2 px-3 py-2 text-sm font-bold"
            />
          </label>
          <label className="block text-xs font-semibold text-ink-2">
            التصنيف
            <select
              value={editExpCategory}
              onChange={e => setEditExpCategory(e.target.value as FinanceExpenseCategory)}
              className="mt-1 w-full rounded-xl border border-line-2 px-3 py-2 text-xs"
            >
              {(['صيانة', 'نقل', 'مستلزمات', 'ضيافة', 'أخرى'] as FinanceExpenseCategory[]).map(cat => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-semibold text-ink-2">
            التفاصيل
            <input
              type="text"
              value={editExpNote}
              onChange={e => setEditExpNote(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line-2 px-3 py-2 text-xs"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button size="sm" variant="outline" onClick={() => setEditingExpense(null)}>
              إلغاء
            </Button>
            <Button size="sm" variant="primary" onClick={handleSaveEditExpense}>
              حفظ التعديل
            </Button>
          </div>
        </div>
      </Modal>

      {/* Fixed Operating Expense Modal */}
      <Modal
        isOpen={isOpModalOpen}
        onClose={() => setIsOpModalOpen(false)}
        title={editingOp ? 'تعديل مصروف تشغيلي ثابت' : 'إضافة مصروف تشغيلي ثابت'}
        maxWidth="sm"
      >
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-ink-2">
            البند (مثل: إيجار المقر، كهرباء وإنترنت)
            <input
              type="text"
              value={opLabel}
              onChange={e => setOpLabel(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line-2 px-3 py-2 text-xs"
            />
          </label>
          <label className="block text-xs font-semibold text-ink-2">
            القيمة الشهرية (EGP)
            <input
              type="number"
              min="0"
              value={opAmount}
              onChange={e => setOpAmount(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line-2 px-3 py-2 text-sm font-bold"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-semibold text-ink-2">
              من شهر
              <input
                type="month"
                value={opActiveFrom}
                onChange={e => setOpActiveFrom(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line-2 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs font-semibold text-ink-2">
              إلى شهر (اختياري)
              <input
                type="month"
                value={opActiveTo}
                onChange={e => setOpActiveTo(e.target.value)}
                className="mt-1 w-full rounded-xl border border-line-2 px-3 py-2 text-xs"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button size="sm" variant="outline" onClick={() => setIsOpModalOpen(false)}>
              إلغاء
            </Button>
            <Button size="sm" variant="primary" onClick={saveOperatingExpense}>
              حفظ
            </Button>
          </div>
        </div>
      </Modal>

      {/* Review Details Modal */}
      <Modal
        isOpen={!!reviewItem}
        onClose={() => setReviewItem(null)}
        title="مراجعة تفاصيل العملية"
        maxWidth="sm"
      >
        {reviewItem && (
          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between py-1.5 border-b border-line">
              <span className="text-ink-3">النوع:</span>
              <span className="font-bold text-ink">
                {reviewItem.kind === 'revenue'
                  ? 'إيراد يومي'
                  : reviewItem.kind === 'expense'
                  ? 'مصروف تشغيلي'
                  : 'مصروف ثابت'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-line">
              <span className="text-ink-3">الشركة:</span>
              <span className="font-semibold text-ink">
                {companyMap[reviewItem.item.companyId]?.name || reviewItem.item.companyId}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-line">
              <span className="text-ink-3">القيمة:</span>
              <span className="font-bold text-green-700 tabular-nums">
                {formatEGP(reviewItem.item.amount)}
              </span>
            </div>
            {reviewItem.kind === 'revenue' && (
              <>
                <div className="flex justify-between py-1.5 border-b border-line">
                  <span className="text-ink-3">التاريخ:</span>
                  <span className="tabular-nums">{reviewItem.item.date}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-line">
                  <span className="text-ink-3">ملاحظات:</span>
                  <span>{reviewItem.item.note || '—'}</span>
                </div>
              </>
            )}
            {reviewItem.kind === 'expense' && (
              <>
                <div className="flex justify-between py-1.5 border-b border-line">
                  <span className="text-ink-3">التصنيف:</span>
                  <span className="font-semibold">{reviewItem.item.category}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-line">
                  <span className="text-ink-3">التاريخ:</span>
                  <span className="tabular-nums">{(reviewItem.item.date || '').slice(0, 10)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-line">
                  <span className="text-ink-3">التفاصيل:</span>
                  <span>{reviewItem.item.note || '—'}</span>
                </div>
              </>
            )}
            <div className="flex justify-between py-1.5">
              <span className="text-ink-3">تاريخ الإنشاء:</span>
              <span className="tabular-nums">
                {new Date(reviewItem.item.createdAt).toLocaleString('ar-EG-u-nu-latn')}
              </span>
            </div>
            <div className="flex justify-end pt-2">
              <Button size="sm" variant="outline" onClick={() => setReviewItem(null)}>
                إغلاق
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function StatCard({
  label,
  value,
  tint,
  icon,
  caption,
  chip,
}: {
  label: string;
  value: string;
  tint: 'green' | 'red' | 'blue' | 'amber' | 'purple';
  icon: React.ReactNode;
  caption: string;
  chip?: string;
}) {
  const tintClass =
    tint === 'green'
      ? 'bg-green-tint text-green-700'
      : tint === 'red'
      ? 'bg-red-tint text-red'
      : tint === 'blue'
      ? 'bg-blue-tint text-blue'
      : tint === 'amber'
      ? 'bg-amber-tint text-amber'
      : 'bg-purple-tint text-purple';
  const valueClass =
    tint === 'green' ? 'text-green-700' : tint === 'red' ? 'text-red' : 'text-ink';
  return (
    <div className="rounded-2xl border border-line bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,.04)]">
      <div className="flex items-center justify-between">
        <span className="text-xs text-ink-3">{label}</span>
        <span className={`w-10 h-10 rounded-xl flex items-center justify-center ${tintClass}`}>
          {icon}
        </span>
      </div>
      <p className={`mt-3 text-2xl font-bold tabular-nums ${valueClass}`}>{value}</p>
      <div className="mt-1 flex items-center justify-between">
        <p className="text-[11px] text-ink-4">{caption}</p>
        {chip && (
          <span className="rounded-full bg-green-tint px-2 py-0.5 text-[10px] font-semibold text-green-ink">
            {chip}
          </span>
        )}
      </div>
    </div>
  );
}

function DeductionRow({
  label,
  tag,
  amount,
  caption,
}: {
  label: string;
  tag?: string;
  amount: string;
  caption: string;
}) {
  return (
    <div className="flex items-center justify-between border-b border-line py-3">
      <div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-ink">{label}</span>
          {tag && (
            <span className="rounded-full bg-field-2 px-2 py-0.5 text-[10px] text-ink-3">
              {tag}
            </span>
          )}
        </div>
        <p className="text-[11px] text-ink-4">{caption}</p>
      </div>
      <span className="text-sm font-bold text-red tabular-nums">{amount}</span>
    </div>
  );
}

function EmptyMessage() {
  return (
    <div className="py-10 text-center text-xs text-ink-4">
      <CheckCircle2 className="w-6 h-6 mx-auto mb-2 text-ink-4" />
      لا توجد فواتير مطابقة للبحث.
    </div>
  );
}
