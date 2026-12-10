import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Wallet, TrendingDown, TrendingUp, Trash2 } from 'lucide-react';
import type {
  DailyRevenue,
  FinanceExpense,
  FinanceExpenseCategory,
  FinanceSalary,
  InvoiceRecord,
  OperatingExpense,
  User,
} from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useCompany } from '../../context/CompanyContext';
import { useToast } from '../../context/ToastContext';
import { DataService } from '../../services/data/dataService';
import { PARENT_COMPANY_ID } from '../../config/companies';
import {
  computeFinanceSummary,
  dayKeyOf,
  formatCount,
  formatEGP,
  invoiceDeadline,
  monthKeyOf,
} from '../../utils/finance';

interface OverviewTabProps {
  salaries: FinanceSalary[];
  search: string;
  onFocusRevenue: (focus: () => void) => void;
}

export function OverviewTab({ salaries, search, onFocusRevenue }: OverviewTabProps) {
  const { currentUser, firebaseUser } = useAuth();
  const { activeCompanyId, defaultWriteCompanyId, isGroupView } = useCompany();
  const { showToast } = useToast();
  const revenueInputRef = useRef<HTMLInputElement>(null);
  const [revenues, setRevenues] = useState<DailyRevenue[]>([]);
  const [operating, setOperating] = useState<OperatingExpense[]>([]);
  const [expenses, setExpenses] = useState<FinanceExpense[]>([]);
  const [invoiceRecords, setInvoiceRecords] = useState<InvoiceRecord[]>([]);
  const [revenueAmount, setRevenueAmount] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseCategory, setExpenseCategory] = useState<FinanceExpenseCategory>('صيانة');
  const [invoiceTab, setInvoiceTab] = useState<'issued' | 'received'>('issued');
  const today = useMemo(() => new Date(), []);
  const month = monthKeyOf(today);
  const todayKey = dayKeyOf(today);
  const preview = !firebaseUser;
  const queryCompanyId = isGroupView ? null : activeCompanyId;

  useEffect(() => {
    onFocusRevenue(() => revenueInputRef.current?.focus());
  }, [onFocusRevenue]);

  useEffect(() => {
    if (!currentUser) return;
    if (preview) {
      const previewRevenues: DailyRevenue[] = Array.from({ length: 10 }, (_, index) => ({
        id: `demo-rev-${index + 1}`,
        companyId: defaultWriteCompanyId,
        date: `${month}-${String(index + 1).padStart(2, '0')}`,
        amount: [28000, 42000, 35000, 51000, 39000, 46000, 33000, 54000, 37000, 48000][index],
        currency: 'EGP',
        createdBy: currentUser.id,
        createdAt: `${month}-${String(index + 1).padStart(2, '0')}T09:00:00.000Z`,
        updatedAt: `${month}-${String(index + 1).padStart(2, '0')}T09:00:00.000Z`,
      }));
      setRevenues(previewRevenues);
      setOperating([
        { id: 'demo-op-1', companyId: defaultWriteCompanyId, label: 'إيجار المقر', amount: 22000, cadence: 'monthly', activeFrom: month, createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
        { id: 'demo-op-2', companyId: defaultWriteCompanyId, label: 'كهرباء وإنترنت', amount: 16500, cadence: 'monthly', activeFrom: month, createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
      ]);
      setExpenses([
        { id: 'demo-exp-1', companyId: defaultWriteCompanyId, category: 'صيانة', amount: 4500, date: `${todayKey}T09:00:00.000Z`, createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
        { id: 'demo-exp-2', companyId: defaultWriteCompanyId, category: 'نقل', amount: 1800, date: `${todayKey}T10:00:00.000Z`, createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
        { id: 'demo-exp-3', companyId: defaultWriteCompanyId, category: 'مستلزمات', amount: 6000, date: `${todayKey}T11:00:00.000Z`, createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
      ]);
      setInvoiceRecords([
        { id: 'demo-i1', companyId: defaultWriteCompanyId, direction: 'issued', number: 'S-0142', partyId: 'demo-party-a', partyName: 'عميل أ', issueDate: `${month}-01`, dueDate: `${month}-10`, amount: 65000, currency: 'EGP', state: 'unpaid', createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
        { id: 'demo-i2', companyId: defaultWriteCompanyId, direction: 'issued', number: 'S-0143', partyId: 'demo-party-b', partyName: 'عميل ب', issueDate: `${month}-02`, dueDate: `${month}-20`, amount: 42000, currency: 'EGP', state: 'paid', createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
        { id: 'demo-i3', companyId: defaultWriteCompanyId, direction: 'issued', number: 'S-0144', partyId: 'demo-party-c', partyName: 'عميل ج', issueDate: `${month}-03`, dueDate: todayKey, amount: 28000, currency: 'EGP', state: 'unpaid', createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
        { id: 'demo-i4', companyId: defaultWriteCompanyId, direction: 'issued', number: 'S-0145', partyId: 'demo-party-d', partyName: 'عميل د', issueDate: `${month}-04`, dueDate: `${month}-25`, amount: 35000, currency: 'EGP', state: 'unpaid', createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
        { id: 'demo-i5', companyId: defaultWriteCompanyId, direction: 'issued', number: 'S-0146', partyId: 'demo-party-a', partyName: 'عميل أ', issueDate: `${month}-05`, dueDate: `${month}-28`, amount: 57000, currency: 'EGP', state: 'paid', createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
        { id: 'demo-r1', companyId: defaultWriteCompanyId, direction: 'received', number: 'R-0087', partyId: 'demo-supplier-a', partyName: 'مورد أ', issueDate: `${month}-01`, dueDate: `${month}-08`, amount: 18000, currency: 'EGP', state: 'unpaid', createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
        { id: 'demo-r2', companyId: defaultWriteCompanyId, direction: 'received', number: 'R-0088', partyId: 'demo-supplier-b', partyName: 'مورد ب', issueDate: `${month}-02`, dueDate: `${month}-18`, amount: 22000, currency: 'EGP', state: 'paid', createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
        { id: 'demo-r3', companyId: defaultWriteCompanyId, direction: 'received', number: 'R-0089', partyId: 'demo-supplier-c', partyName: 'مورد ج', issueDate: `${month}-03`, dueDate: `${month}-22`, amount: 16000, currency: 'EGP', state: 'unpaid', createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
        { id: 'demo-r4', companyId: defaultWriteCompanyId, direction: 'received', number: 'R-0090', partyId: 'demo-supplier-a', partyName: 'مورد أ', issueDate: `${month}-04`, dueDate: `${month}-26`, amount: 31000, currency: 'EGP', state: 'paid', createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString() },
      ]);
      return;
    }

    const unsubs = [
      DataService.subscribeDailyRevenues(setRevenues, queryCompanyId, month, currentUser),
      DataService.subscribeOperatingExpenses(setOperating, queryCompanyId, currentUser),
      DataService.subscribeFinanceExpenses(setExpenses, queryCompanyId, month, currentUser),
      DataService.subscribeInvoiceRecords(setInvoiceRecords, queryCompanyId, currentUser),
    ];
    return () => unsubs.forEach(unsub => unsub());
  }, [currentUser, preview, queryCompanyId, month, todayKey, defaultWriteCompanyId, onFocusRevenue]);

  const summary = useMemo(() => computeFinanceSummary({
    revenues,
    salaries,
    operating,
    expenses,
    month,
  }), [revenues, salaries, operating, expenses, month]);

  const projectedRevenue = summary.revenue + (Number(revenueAmount) || 0);
  const projectedNet = projectedRevenue - summary.deductions;
  const todayRevenue = revenues
    .filter(row => row.date === todayKey)
    .reduce((sum, row) => sum + row.amount, 0);
  const todayMoves = revenues.filter(row => row.date === todayKey);
  const lastExpenses = [...expenses].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);

  const saveRevenue = async () => {
    if (!currentUser) return;
    const amount = Number(revenueAmount);
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (preview) {
      setRevenues(rows => [...rows, {
        id: `demo-rev-${Date.now()}`, companyId: defaultWriteCompanyId, date: todayKey,
        amount, currency: 'EGP', createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString(),
      }]);
    } else {
      await DataService.createDailyRevenue({
        companyId: activeCompanyId === PARENT_COMPANY_ID ? defaultWriteCompanyId : activeCompanyId,
        date: todayKey,
        amount,
        currency: 'EGP',
      }, currentUser);
    }
    setRevenueAmount('');
    showToast('تم حفظ الإيراد اليومي', 'success');
  };

  const saveExpense = async () => {
    if (!currentUser) return;
    const amount = Number(expenseAmount);
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (preview) {
      setExpenses(rows => [{
        id: `demo-exp-${Date.now()}`, companyId: defaultWriteCompanyId, category: expenseCategory,
        amount, date: today.toISOString(), createdBy: currentUser.id, createdAt: today.toISOString(), updatedAt: today.toISOString(),
      }, ...rows]);
    } else {
      await DataService.createFinanceExpense({
        companyId: activeCompanyId === PARENT_COMPANY_ID ? defaultWriteCompanyId : activeCompanyId,
        category: expenseCategory,
        amount,
        date: today.toISOString(),
      }, currentUser);
    }
    setExpenseAmount('');
    showToast('تم حفظ المصروف', 'success');
  };

  const deleteRevenue = async (row: DailyRevenue) => {
    if (preview) setRevenues(rows => rows.filter(item => item.id !== row.id));
    else await DataService.deleteDailyRevenue(row.id, currentUser as User);
  };

  const toggleInvoice = async (invoice: InvoiceRecord) => {
    const next = invoice.state === 'paid' ? 'unpaid' : 'paid';
    if (preview) {
      setInvoiceRecords(rows => rows.map(row => row.id === invoice.id
        ? { ...row, state: next, paidAt: next === 'paid' ? today.toISOString() : undefined, updatedAt: today.toISOString() }
        : row));
    } else {
      await DataService.setInvoiceState(invoice.id, next, currentUser as User);
    }
    showToast(next === 'paid' ? 'تم تحديد الفاتورة كمسددة' : 'تمت إعادة الفاتورة إلى غير مسددة', 'info');
  };

  const monthName = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', year: 'numeric' }).format(today);
  const filteredInvoices = invoiceRecords.filter(invoice =>
    invoice.direction === invoiceTab &&
    (!search.trim() || `${invoice.number} ${invoice.partyName}`.toLowerCase().includes(search.trim().toLowerCase()))
  );
  const issued = invoiceRecords.filter(invoice => invoice.direction === 'issued');
  const received = invoiceRecords.filter(invoice => invoice.direction === 'received');
  const paidCount = invoiceRecords.filter(invoice => invoice.state === 'paid').length;
  const unpaid = invoiceRecords.filter(invoice => invoice.state === 'unpaid');
  const overdueCount = unpaid.filter(invoice => invoiceDeadline(invoice, today).overdue).length;
  const movementCount = formatCount(todayMoves.length, 'حركة واحدة', 'حركتان', 'حركات', 'حركة');
  const expenseCount = formatCount(expenses.length, 'مصروف واحد', 'مصروفان', 'مصروفات', 'مصروف');

  return (
    <div className="space-y-5">
      {preview && (
        <div className="space-y-1">
          <span className="inline-flex rounded-full bg-green-tint px-3 py-1 text-[11px] font-semibold text-green-ink">معاينة · بيانات تجريبية</span>
          <p className="text-xs text-ink-3">الأرقام والأسماء وأرقام الفواتير هنا تجريبية</p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <StatCard label="الإيراد الشهري" value={formatEGP(summary.revenue)} tint="green" icon={<TrendingUp className="w-4 h-4" />} chip="صورة الشهر" caption="يُبنى تلقائيًا من الإيراد اليومي" />
        <StatCard label="إجمالي الاستقطاعات" value={formatEGP(summary.deductions)} tint="red" icon={<TrendingDown className="w-4 h-4" />} caption="رواتب + مصاريف تشغيل + مصروفات" />
        <div className="rounded-2xl border border-green-line bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,.04)]" aria-live="polite">
          <div className="flex items-center justify-between"><span className="text-xs text-ink-3">الصافي</span><span className="w-10 h-10 rounded-xl bg-blue-tint text-blue flex items-center justify-center"><Wallet className="w-4 h-4" /></span></div>
          <p className={`mt-3 text-2xl font-bold tabular-nums ${summary.net < 0 ? 'text-red' : 'text-ink'}`}>{formatEGP(summary.net)}</p>
          <p className="text-[11px] text-ink-4 mt-1">{formatEGP(summary.revenue)} − {formatEGP(summary.deductions)}</p>
          <p className="text-[11px] text-ink-4 mt-1">{summary.net < 0 ? 'الصافي بالسالب' : 'يتغيّر مع كل إدخال أو خصم'}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,.85fr)] gap-4">
        <section className="rounded-2xl border border-line bg-white p-5">
          <div className="flex items-center justify-between"><h3 className="text-[15px] font-bold text-ink">الإيراد</h3><span className="text-xs text-ink-4">{monthName}</span></div>
          <div className="mt-4 flex items-end gap-5">
            <div><p className="text-[11px] text-ink-3">اليوم</p><p className="text-2xl font-bold text-green-700 tabular-nums">{formatEGP(todayRevenue)}</p></div>
            <div className="border-r border-line pr-5"><p className="text-[11px] text-ink-3">الشهر</p><p className="text-lg font-bold text-ink tabular-nums">{formatEGP(summary.revenue)}</p></div>
          </div>
          <div className="mt-5 flex items-end gap-2">
            <label className="flex-1 text-xs text-ink-3">
              إيراد جديد
              <input ref={revenueInputRef} aria-label="إيراد جديد" value={revenueAmount} onChange={e => setRevenueAmount(e.target.value)} type="number" min="0" className="mt-1 h-10 w-full rounded-full bg-field px-4 text-[15px] font-semibold text-ink outline-none focus:border-green-line focus:bg-white" />
            </label>
            <button type="button" onClick={saveRevenue} className="h-10 rounded-full bg-green px-4 text-xs font-semibold text-white hover:bg-green-600">حفظ</button>
          </div>
          <p className="mt-2 text-[11px] text-green-700">بعد الحفظ · الإيراد الشهري {formatEGP(projectedRevenue)} · الصافي {formatEGP(projectedNet)}</p>
          <div className="mt-4 border-t border-line pt-3">
            <div className="mb-2 flex justify-between"><span className="text-xs font-bold text-ink">حركات اليوم</span><span dir="rtl" className="text-xs text-ink-3 whitespace-nowrap">{movementCount}</span></div>
            {todayMoves.length === 0 ? <p className="text-xs text-ink-4">لا توجد حركات مسجّلة اليوم بعد.</p> : todayMoves.map(row => (
              <div key={row.id} className="flex items-center justify-between border-b border-line py-2 text-xs">
                <span className="text-ink-3">{new Date(row.createdAt).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' })}</span>
                <span className="font-bold text-green-700 tabular-nums">{formatEGP(row.amount)}</span>
                <button type="button" aria-label="حذف الإيراد" onClick={() => deleteRevenue(row)} className="w-9 h-9 rounded-full border border-line-2 text-red"><Trash2 className="w-3.5 h-3.5 mx-auto" /></button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-white p-5">
          <h3 className="text-[15px] font-bold text-ink">الاستقطاعات</h3>
          <DeductionRow label="الرواتب" tag="تلقائي" amount={formatEGP(summary.salaries)} caption={summary.salaries ? 'تم الخصم · الشهر الحالي' : 'لم تُسجَّل رواتب هذا الشهر بعد'} />
          <DeductionRow label="مصاريف التشغيل" tag="تلقائي" amount={formatEGP(summary.operating)} caption="ثابتة شهريًا" />
          <div className="mt-3 border-t border-line pt-3">
            <div className="flex items-center justify-between"><span className="text-xs font-bold text-ink">المصروفات اليدوية</span><span dir="rtl" className="text-[11px] text-ink-3 whitespace-nowrap">{expenseCount}</span></div>
            <div className="mt-2 flex gap-2">
              <input aria-label="مبلغ المصروف" value={expenseAmount} onChange={e => setExpenseAmount(e.target.value)} type="number" className="h-10 min-w-0 flex-1 rounded-full bg-field px-4 text-[15px] font-semibold" />
              <select aria-label="تصنيف المصروف" value={expenseCategory} onChange={e => setExpenseCategory(e.target.value as FinanceExpenseCategory)} className="h-10 rounded-full bg-field px-3 text-xs">
                {(['صيانة', 'نقل', 'مستلزمات', 'ضيافة', 'أخرى'] as FinanceExpenseCategory[]).map(category => <option key={category}>{category}</option>)}
              </select>
              <button type="button" onClick={saveExpense} className="h-10 rounded-full bg-green px-3 text-xs font-semibold text-white"><Plus className="inline w-3.5 h-3.5 ml-1" />حفظ المصروف</button>
            </div>
            {lastExpenses.map(row => (
              <div key={row.id} className="flex items-center justify-between border-b border-line py-2 text-xs"><span>{row.category}</span><span className="font-bold text-red tabular-nums">{formatEGP(row.amount)}</span></div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-line pt-3"><span className="text-xs font-bold text-ink">إجمالي المستقطع</span><span className="text-base font-bold text-red tabular-nums">{formatEGP(summary.deductions)}</span></div>
        </section>
      </div>

      <section className="rounded-2xl border border-line bg-white p-5">
        <h3 className="text-[15px] font-bold text-ink">الفواتير</h3>
        <div role="tablist" className="mt-3 w-fit rounded-full border border-line bg-page-2 p-1">
          <button role="tab" aria-selected={invoiceTab === 'issued'} onClick={() => setInvoiceTab('issued')} className={`rounded-full px-4 py-2 text-xs ${invoiceTab === 'issued' ? 'bg-ink text-white' : 'text-ink-2'}`}>صادر ({issued.length})</button>
          <button role="tab" aria-selected={invoiceTab === 'received'} onClick={() => setInvoiceTab('received')} className={`rounded-full px-4 py-2 text-xs ${invoiceTab === 'received' ? 'bg-ink text-white' : 'text-ink-2'}`}> وارد ({received.length})</button>
        </div>
        {filteredInvoices.length === 0 ? <EmptyMessage /> : (
          <div className="mt-4 overflow-hidden">
            <table className="w-full caption-bottom">
              <caption className="sr-only">جدول فواتير {invoiceTab === 'issued' ? 'صادر' : 'وارد'}</caption>
              <thead><tr className="border-b border-line text-[11px] text-ink-3"><th className="py-3 text-right">الفاتورة</th><th>الجهة</th><th>التاريخ</th><th>القيمة</th><th>الحالة</th><th>الموعد النهائي</th></tr></thead>
              <tbody>
                {filteredInvoices.map(invoice => {
                  const deadline = invoiceDeadline(invoice, today);
                  return (
                    <tr key={invoice.id} className={`border-b border-line text-xs ${deadline.overdue ? 'bg-red-tint/40' : 'hover:bg-page-2'}`}>
                      <td data-label="الفاتورة" className="py-3 font-mono text-ink-2">{invoice.number}</td>
                      <td data-label="الجهة">{invoice.partyName}</td>
                      <td data-label="التاريخ">{invoice.issueDate}</td>
                      <td data-label="القيمة" className="font-bold tabular-nums">{formatEGP(invoice.amount)}</td>
                      <td data-label="الحالة"><button aria-pressed={invoice.state === 'paid'} onClick={() => toggleInvoice(invoice)} className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold ${invoice.state === 'paid' ? 'border-green-line bg-green-tint text-green-ink' : 'border-amber-line bg-amber-tint text-amber'}`}><span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-current" />{invoice.state === 'paid' ? 'مسدد' : 'غير مسدد'}</button></td>
                      <td data-label="الموعد النهائي" className={deadline.overdue ? 'text-red' : 'text-ink-3'}>{invoice.state === 'paid' ? '—' : `${invoice.dueDate} · ${deadline.label}`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="text-[11px] text-ink-4">{monthName} · تحديث لحظي</p>
    </div>
  );
}

function StatCard({ label, value, tint, icon, caption, chip }: { label: string; value: string; tint: 'green' | 'red' | 'blue' | 'amber' | 'purple'; icon: React.ReactNode; caption: string; chip?: string }) {
  const tintClass = tint === 'green' ? 'bg-green-tint text-green-700' : tint === 'red' ? 'bg-red-tint text-red' : tint === 'blue' ? 'bg-blue-tint text-blue' : tint === 'amber' ? 'bg-amber-tint text-amber' : 'bg-purple-tint text-purple';
  const valueClass = tint === 'green' ? 'text-green-700' : tint === 'red' ? 'text-red' : 'text-ink';
  return (
    <div className="rounded-2xl border border-line bg-white p-5">
      <div className="flex items-center justify-between"><span className="text-xs text-ink-3">{label}</span>{chip ? <span className="rounded-full bg-green-tint px-2 py-1 text-[10px] text-green-ink">{chip}</span> : null}<span className={`w-10 h-10 rounded-xl flex items-center justify-center ${tintClass}`}>{icon}</span></div>
      <p className={`mt-3 text-2xl font-bold tabular-nums ${valueClass}`}>{value}</p>
      <p className="mt-1 text-[11px] text-ink-4">{caption}</p>
    </div>
  );
}

function DeductionRow({ label, tag, amount, caption }: { label: string; tag: string; amount: string; caption: string }) {
  return (
    <div className="mt-3 flex items-center justify-between border-b border-line py-3">
      <div><div className="flex items-center gap-2"><span className="text-xs font-bold text-ink">{label}</span><span className="rounded-full bg-field px-2 py-0.5 text-[10px] text-ink-3">{tag}</span></div><p className="mt-1 text-[11px] text-ink-4">{caption}</p></div>
      <span className="text-base font-bold text-red tabular-nums">{amount}</span>
    </div>
  );
}

function EmptyMessage() {
  return <p className="mt-4 rounded-xl border border-line bg-page-2 py-8 text-center text-xs text-ink-4">لا توجد فواتير مطابقة.</p>;
}
