import {
  Client,
  FinanceEntry,
  FinanceEntryStatus,
  FinanceEntryType,
  FinanceInvoice,
  FinanceInvoiceItem,
  FinanceInvoiceStatus,
  FinanceSalary,
  FinanceSalaryStatus,
  Project,
} from '../types';
import { PARENT_COMPANY_ID } from '../config/companies';
import { formatLocalDate } from './sanitize';
import type {
  DailyRevenue,
  FinanceExpense,
  OperatingExpense,
  InvoiceRecord,
} from '../types';

export const FINANCE_CATEGORIES = [
  'عملاء',
  'مشاريع',
  'رواتب',
  'إيجار',
  'تشغيل ومرافق',
  'اشتراكات وبرامج',
  'صيانة',
  'معدات',
  'تسويق',
  'مسحوبات شخصية',
  'أخرى',
] as const;

export const FINANCE_PAYMENT_METHODS = [
  'تحويل بنكي',
  'نقدي',
  'إنستاباي',
  'فودافون كاش',
  'بطاقة ائتمان',
  'شيك',
  'أخرى',
] as const;

export const FINANCE_CURRENCIES = ['EGP', 'USD', 'SAR', 'AED', 'EUR'] as const;

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function getCurrentMonthYM(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function computeSalaryNet(
  baseSalary: number,
  bonus: number = 0,
  deductions: number = 0
): number {
  const safeBase = Number.isFinite(Number(baseSalary)) ? Math.max(0, Number(baseSalary)) : 0;
  const safeBonus = Number.isFinite(Number(bonus)) ? Math.max(0, Number(bonus)) : 0;
  const safeDeductions = Number.isFinite(Number(deductions)) ? Math.max(0, Number(deductions)) : 0;
  return Math.max(0, roundCurrency(safeBase + safeBonus - safeDeductions));
}

export function computeInvoiceTotals(
  items: FinanceInvoiceItem[],
  taxPercent: number = 0
): { subtotal: number; taxAmount: number; total: number } {
  const safeItems = Array.isArray(items) ? items : [];
  const subtotal = roundCurrency(
    safeItems.reduce((sum, item) => {
      const qty = Number.isFinite(Number(item.quantity)) ? Math.max(0, Number(item.quantity)) : 0;
      const price = Number.isFinite(Number(item.unitPrice)) ? Math.max(0, Number(item.unitPrice)) : 0;
      return sum + qty * price;
    }, 0)
  );
  const safeTax = Number.isFinite(Number(taxPercent))
    ? Math.min(100, Math.max(0, Number(taxPercent)))
    : 0;
  const taxAmount = roundCurrency((subtotal * safeTax) / 100);
  const total = roundCurrency(subtotal + taxAmount);
  return { subtotal, taxAmount, total };
}

export function suggestNextInvoiceNumber(
  invoices: Pick<FinanceInvoice, 'companyId' | 'invoiceNumber'>[],
  companyId: string,
  year: number = new Date().getFullYear()
): string {
  const prefix = `INV-${year}-`;
  let maxSeq = 0;

  for (const inv of invoices) {
    if (companyId && inv.companyId !== companyId) continue;
    const raw = (inv.invoiceNumber || '').trim();
    if (!raw) continue;
    if (raw.startsWith(prefix)) {
      const tail = raw.slice(prefix.length);
      const parsed = Number.parseInt(tail, 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    } else {
      const match = raw.match(/(\d+)$/);
      if (match && raw.includes(String(year))) {
        const parsed = Number.parseInt(match[1], 10);
        if (Number.isFinite(parsed) && parsed > maxSeq) {
          maxSeq = parsed;
        }
      }
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function resolveInvoiceEffectiveStatus(
  invoice: Pick<FinanceInvoice, 'status' | 'dueDate' | 'amountPaid' | 'total'>,
  todayStr: string = formatLocalDate(new Date())
): FinanceInvoiceStatus {
  if (invoice.status === 'cancelled' || invoice.status === 'draft') {
    return invoice.status;
  }
  const total = Number(invoice.total) || 0;
  const paid = Number(invoice.amountPaid) || 0;
  if (invoice.status === 'paid' || (total > 0 && paid >= total)) {
    return 'paid';
  }
  const due = (invoice.dueDate || '').slice(0, 10);
  if (due && due < todayStr && (invoice.status === 'sent' || invoice.status === 'partial' || invoice.status === 'overdue')) {
    return 'overdue';
  }
  return invoice.status;
}

export interface EntriesSummary {
  totalIncome: number;
  totalGeneralExpense: number;
  totalOperatingExpense: number;
  totalExpense: number;
  totalWithdrawals: number;
  operatingNet: number;
  netBalance: number;
  pendingAmount: number;
  count: number;
}

export function computeEntriesSummary(entries: FinanceEntry[]): EntriesSummary {
  let totalIncome = 0;
  let totalGeneralExpense = 0;
  let totalOperatingExpense = 0;
  let totalWithdrawals = 0;
  let pendingAmount = 0;

  for (const entry of entries) {
    const amount = Number.isFinite(Number(entry.amount)) ? Math.max(0, Number(entry.amount)) : 0;
    if (entry.status === 'cancelled') continue;

    if (entry.type === 'income') {
      totalIncome += amount;
    } else if (entry.type === 'expense') {
      totalGeneralExpense += amount;
    } else if (entry.type === 'operating_expense') {
      totalOperatingExpense += amount;
    } else if (entry.type === 'withdrawal') {
      totalWithdrawals += amount;
    }

    if (entry.status === 'pending' || entry.status === 'overdue') {
      pendingAmount += amount;
    }
  }

  const roundedIncome = roundCurrency(totalIncome);
  const roundedGeneralExpense = roundCurrency(totalGeneralExpense);
  const roundedOperatingExpense = roundCurrency(totalOperatingExpense);
  const roundedExpense = roundCurrency(roundedGeneralExpense + roundedOperatingExpense);
  const roundedWithdrawals = roundCurrency(totalWithdrawals);
  const operatingNet = roundCurrency(roundedIncome - roundedExpense);

  return {
    totalIncome: roundedIncome,
    totalGeneralExpense: roundedGeneralExpense,
    totalOperatingExpense: roundedOperatingExpense,
    totalExpense: roundedExpense,
    totalWithdrawals: roundedWithdrawals,
    operatingNet,
    netBalance: roundCurrency(operatingNet - roundedWithdrawals),
    pendingAmount: roundCurrency(pendingAmount),
    count: entries.length,
  };
}

export interface FinanceOverviewSummary {
  totalIncome: number;
  totalGeneralExpense: number;
  totalOperatingExpense: number;
  totalExpense: number;
  totalWithdrawals: number;
  operatingNet: number;
  netBalance: number;
  pendingAmount: number;
  totalPayroll: number;
  paidPayroll: number;
  pendingPayroll: number;
  totalInvoiced: number;
  paidInvoicesAmount: number;
  unpaidInvoicesAmount: number;
  overdueInvoicesCount: number;
}

export function computeFinanceOverview(params: {
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  invoices: FinanceInvoice[];
  todayStr?: string;
}): FinanceOverviewSummary {
  const { entries, salaries, invoices, todayStr = formatLocalDate(new Date()) } = params;
  const entriesSummary = computeEntriesSummary(entries);

  let totalPayroll = 0;
  let paidPayroll = 0;
  let pendingPayroll = 0;

  for (const salary of salaries) {
    const net = Number.isFinite(Number(salary.netSalary)) ? Math.max(0, Number(salary.netSalary)) : 0;
    totalPayroll += net;
    if (salary.status === 'paid') {
      paidPayroll += net;
    } else {
      pendingPayroll += net;
    }
  }

  let totalInvoiced = 0;
  let paidInvoicesAmount = 0;
  let unpaidInvoicesAmount = 0;
  let overdueInvoicesCount = 0;

  for (const inv of invoices) {
    const effectiveStatus = resolveInvoiceEffectiveStatus(inv, todayStr);
    if (effectiveStatus === 'cancelled') continue;
    const total = Number.isFinite(Number(inv.total)) ? Math.max(0, Number(inv.total)) : 0;
    const paid = Number.isFinite(Number(inv.amountPaid)) ? Math.max(0, Math.min(total, Number(inv.amountPaid))) : 0;
    const remaining = Math.max(0, roundCurrency(total - paid));

    totalInvoiced += total;
    paidInvoicesAmount += paid;
    if (effectiveStatus !== 'paid') {
      unpaidInvoicesAmount += remaining;
    }
    if (effectiveStatus === 'overdue') {
      overdueInvoicesCount += 1;
    }
  }

  return {
    totalIncome: entriesSummary.totalIncome,
    totalGeneralExpense: entriesSummary.totalGeneralExpense,
    totalOperatingExpense: entriesSummary.totalOperatingExpense,
    totalExpense: entriesSummary.totalExpense,
    totalWithdrawals: entriesSummary.totalWithdrawals,
    operatingNet: entriesSummary.operatingNet,
    netBalance: entriesSummary.netBalance,
    pendingAmount: entriesSummary.pendingAmount,
    totalPayroll: roundCurrency(totalPayroll),
    paidPayroll: roundCurrency(paidPayroll),
    pendingPayroll: roundCurrency(pendingPayroll),
    totalInvoiced: roundCurrency(totalInvoiced),
    paidInvoicesAmount: roundCurrency(paidInvoicesAmount),
    unpaidInvoicesAmount: roundCurrency(unpaidInvoicesAmount),
    overdueInvoicesCount,
  };
}

export interface FinanceEntryFilters {
  companyId?: string | 'all';
  month?: string; // 'YYYY-MM'
  startDate?: string; // 'YYYY-MM-DD'
  endDate?: string; // 'YYYY-MM-DD'
  type?: FinanceEntryType | 'all';
  status?: FinanceEntryStatus | 'all';
  search?: string;
  clientsMap?: Record<string, Client>;
  projectsMap?: Record<string, Project>;
}

export function filterFinanceEntries(
  entries: FinanceEntry[],
  filters: FinanceEntryFilters
): FinanceEntry[] {
  const {
    companyId = 'all',
    month = '',
    startDate = '',
    endDate = '',
    type = 'all',
    status = 'all',
    search = '',
    clientsMap = {},
    projectsMap = {},
  } = filters;

  const normalizedSearch = search.trim().toLowerCase();
  const normalizedMonth = month.trim();

  return entries.filter(entry => {
    if (companyId && companyId !== 'all' && companyId !== PARENT_COMPANY_ID) {
      if (entry.companyId !== companyId) return false;
    }

    if (type !== 'all' && entry.type !== type) {
      return false;
    }

    if (status !== 'all' && entry.status !== status) {
      return false;
    }

    const entryDate = (entry.date || '').slice(0, 10);
    if (normalizedMonth && entryDate.slice(0, 7) !== normalizedMonth) {
      return false;
    }
    if (startDate && entryDate && entryDate < startDate) {
      return false;
    }
    if (endDate && entryDate && entryDate > endDate) {
      return false;
    }

    if (normalizedSearch) {
      const clientName = entry.clientId ? (clientsMap[entry.clientId]?.name || '') : '';
      const projectName = entry.projectId ? (projectsMap[entry.projectId]?.name || '') : '';
      const haystack = [
        entry.title,
        entry.category,
        entry.notes || '',
        entry.paymentMethod || '',
        clientName,
        projectName,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(normalizedSearch)) {
        return false;
      }
    }

    return true;
  });
}

export function formatFinanceAmount(amount: number, currency: string = 'EGP'): string {
  const safeAmount = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  try {
    const formatted = new Intl.NumberFormat('ar-EG', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(safeAmount);
    return `${formatted} ${currency || 'EGP'}`;
  } catch {
    return `${safeAmount.toFixed(2)} ${currency || 'EGP'}`;
  }
}

export function sanitizeExcelSheetName(name: string): string {
  const cleaned = (name || 'Sheet')
    .replace(/[\\/*?:[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const capped = cleaned.slice(0, 31).trim();
  return capped || 'Sheet';
}

export function getEntryTypeLabel(type: FinanceEntryType): string {
  switch (type) {
    case 'income':
      return 'إيرادات';
    case 'expense':
      return 'مصروفات';
    case 'operating_expense':
      return 'مصاريف تشغيلية';
    case 'withdrawal':
      return 'مسحوبات';
    default:
      return type;
  }
}

export function getEntryStatusLabel(status: FinanceEntryStatus): string {
  switch (status) {
    case 'paid':
      return 'مدفوع';
    case 'pending':
      return 'قيد الانتظار';
    case 'overdue':
      return 'متأخر';
    case 'cancelled':
      return 'ملغي';
    default:
      return status;
  }
}

export function getSalaryStatusLabel(status: FinanceSalaryStatus): string {
  return status === 'paid' ? 'تم الصرف' : 'قيد الانتظار';
}

export function getInvoiceStatusLabel(status: FinanceInvoiceStatus): string {
  switch (status) {
    case 'draft':
      return 'مسودة';
    case 'sent':
      return 'مرسلة';
    case 'partial':
      return 'مدفوعة جزئياً';
    case 'paid':
      return 'مدفوعة';
    case 'overdue':
      return 'متأخرة';
    case 'cancelled':
      return 'ملغاة';
    default:
      return status;
  }
}

function cairoDateParts(date: Date, timeZone = 'Africa/Cairo'): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
  };
}

export function monthKeyOf(date: Date, timeZone = 'Africa/Cairo'): string {
  const parts = cairoDateParts(date, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}`;
}

export function dayKeyOf(date: Date, timeZone = 'Africa/Cairo'): string {
  const parts = cairoDateParts(date, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export interface FinanceSummary {
  revenue: number;
  salaries: number;
  operating: number;
  expenses: number;
  deductions: number;
  net: number;
}

export function computeFinanceSummary(input: {
  revenues: DailyRevenue[];
  salaries: { netSalary: number; month: string }[];
  operating: OperatingExpense[];
  expenses: FinanceExpense[];
  month: string;
}): FinanceSummary {
  const revenue = roundCurrency(
    input.revenues
      .filter(row => (row.date || '').slice(0, 7) === input.month)
      .reduce((sum, row) => sum + (Number(row.amount) > 0 ? Number(row.amount) : 0), 0)
  );
  const salaries = roundCurrency(
    input.salaries
      .filter(row => row.month === input.month)
      .reduce((sum, row) => sum + (Number(row.netSalary) > 0 ? Number(row.netSalary) : 0), 0)
  );
  const operating = roundCurrency(
    input.operating
      .filter(row =>
        row.activeFrom <= input.month &&
        (!row.activeTo || row.activeTo >= input.month)
      )
      .reduce((sum, row) => sum + (Number(row.amount) > 0 ? Number(row.amount) : 0), 0)
  );
  const expenses = roundCurrency(
    input.expenses
      .filter(row => (row.date || '').slice(0, 7) === input.month)
      .reduce((sum, row) => sum + (Number(row.amount) > 0 ? Number(row.amount) : 0), 0)
  );
  const deductions = roundCurrency(salaries + operating + expenses);
  return {
    revenue,
    salaries,
    operating,
    expenses,
    deductions,
    net: roundCurrency(revenue - deductions),
  };
}

export function invoiceDeadline(invoice: InvoiceRecord, today: Date): {
  days: number;
  label: string;
  overdue: boolean;
  tone: 'paid' | 'today' | 'soon' | 'far' | 'late';
} {
  if (invoice.state === 'paid') {
    return { days: 0, label: '', overdue: false, tone: 'paid' };
  }

  const due = new Date(`${invoice.dueDate}T12:00:00Z`);
  const todayCairo = `${dayKeyOf(today)}T12:00:00Z`;
  const todayDate = new Date(todayCairo);
  const days = Math.round((due.getTime() - todayDate.getTime()) / 86400000);

  if (days < 0) {
    return { days, label: `متأخر ${Math.abs(days)} أيام`, overdue: true, tone: 'late' };
  }
  if (days === 0) return { days, label: 'آخر يوم', overdue: false, tone: 'today' };
  if (days === 1) return { days, label: 'غدًا', overdue: false, tone: 'soon' };
  if (days <= 10) return { days, label: `متبقي ${days} أيام`, overdue: false, tone: 'soon' };
  return { days, label: `متبقي ${days} يومًا`, overdue: false, tone: 'far' };
}

export function formatEGP(value: number): string {
  const safe = Number.isFinite(Number(value)) ? Number(value) : 0;
  const formatted = new Intl.NumberFormat('ar-EG-u-nu-latn', {
    maximumFractionDigits: 0,
  }).format(safe);
  return `${formatted} ج.م`;
}

export function formatDay(date: Date): string {
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'long',
  }).format(date);
}

export function formatCount(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}

export interface UnifiedFinanceSummary {
  month: string;
  todayKey: string;
  // Revenues
  dailyRevenueToday: number;
  monthlyRevenueFromDaily: number;
  otherPaidIncome: number;
  monthlyRevenue: number;
  // Salaries
  totalSalaries: number;
  paidSalaries: number;
  pendingSalaries: number;
  // Operating & General Expenses
  fixedOperating: number;
  variableExpenses: number;
  manualPaidExpenses: number;
  manualPendingExpenses: number;
  totalOperatingExpenses: number;
  // Withdrawals (only paid withdrawals are deducted from realized balance)
  paidWithdrawals: number;
  pendingWithdrawals: number;
  // Totals & Balances (Realized vs Due)
  totalDeductions: number;
  realizedNetBalance: number;
  totalPendingObligations: number;
  totalReceivables: number;
  projectedNetBalance: number;
  // Invoices (Issued vs Received)
  issuedCount: number;
  issuedTotal: number;
  issuedPaid: number;
  issuedUnpaid: number;
  receivedCount: number;
  receivedTotal: number;
  receivedPaid: number;
  receivedUnpaid: number;
  overdueInvoicesCount: number;
}

export function computeUnifiedFinanceSummary(input: {
  revenues: DailyRevenue[];
  operatingExpenses: OperatingExpense[];
  expenses: FinanceExpense[];
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  invoices: FinanceInvoice[];
  month?: string; // 'YYYY-MM', if empty includes all months
  todayKey?: string;
}): UnifiedFinanceSummary {
  const todayKey = input.todayKey || dayKeyOf(new Date());
  const month = (input.month ?? monthKeyOf(new Date())).trim();
  const inMonth = (dateStr?: string) => !month || (dateStr || '').slice(0, 7) === month;

  // 1. Daily & Monthly Revenues (deduplicated by id)
  const seenRevIds = new Set<string>();
  let dailyRevenueToday = 0;
  let monthlyRevenueFromDaily = 0;
  for (const row of input.revenues) {
    if (seenRevIds.has(row.id)) continue;
    seenRevIds.add(row.id);
    const amt = Number.isFinite(Number(row.amount)) ? Math.max(0, Number(row.amount)) : 0;
    const d = (row.date || '').slice(0, 10);
    if (d === todayKey) {
      dailyRevenueToday += amt;
    }
    if (inMonth(d)) {
      monthlyRevenueFromDaily += amt;
    }
  }

  // 2. Entries (prevent double-counting linked salary/invoice entries)
  const seenEntryIds = new Set<string>();
  const seenSourceKeys = new Set<string>();
  let otherPaidIncome = 0;
  let manualPaidExpenses = 0;
  let manualPendingExpenses = 0;
  let paidWithdrawals = 0;
  let pendingWithdrawals = 0;

  for (const entry of input.entries) {
    if (entry.status === 'cancelled') continue;
    if (seenEntryIds.has(entry.id)) continue;
    seenEntryIds.add(entry.id);

    if (entry.sourceType && entry.sourceId) {
      const sourceKey = `${entry.sourceType}:${entry.sourceId}`;
      if (seenSourceKeys.has(sourceKey)) continue;
      seenSourceKeys.add(sourceKey);
    }

    if (!inMonth(entry.date)) continue;
    const amt = Number.isFinite(Number(entry.amount)) ? Math.max(0, Number(entry.amount)) : 0;

    if (entry.type === 'income') {
      if (entry.status === 'paid' && entry.sourceType !== 'invoice') {
        otherPaidIncome += amt;
      }
    } else if (entry.type === 'expense' || entry.type === 'operating_expense') {
      // Skip auto-synced salary entries because salaries are computed directly from FinanceSalary
      if (entry.sourceType === 'salary') continue;
      if (entry.status === 'paid') {
        manualPaidExpenses += amt;
      } else if (entry.status === 'pending' || entry.status === 'overdue') {
        manualPendingExpenses += amt;
      }
    } else if (entry.type === 'withdrawal') {
      if (entry.status === 'paid') {
        paidWithdrawals += amt;
      } else if (entry.status === 'pending' || entry.status === 'overdue') {
        pendingWithdrawals += amt;
      }
    }
  }

  // 3. Monthly Salaries
  const seenSalaryIds = new Set<string>();
  let paidSalaries = 0;
  let pendingSalaries = 0;
  for (const sal of input.salaries) {
    if (seenSalaryIds.has(sal.id)) continue;
    seenSalaryIds.add(sal.id);
    if (month && sal.month !== month) continue;
    const net = Number.isFinite(Number(sal.netSalary)) ? Math.max(0, Number(sal.netSalary)) : 0;
    if (sal.status === 'paid') {
      paidSalaries += net;
    } else {
      pendingSalaries += net;
    }
  }
  const totalSalaries = roundCurrency(paidSalaries + pendingSalaries);

  // 4. Operating Expenses (Fixed monthly + Variable FinanceExpense)
  const seenOpIds = new Set<string>();
  let fixedOperating = 0;
  for (const op of input.operatingExpenses) {
    if (seenOpIds.has(op.id)) continue;
    seenOpIds.add(op.id);
    const active = !month || (op.activeFrom <= month && (!op.activeTo || op.activeTo >= month));
    if (!active) continue;
    const amt = Number.isFinite(Number(op.amount)) ? Math.max(0, Number(op.amount)) : 0;
    fixedOperating += amt;
  }

  const seenExpIds = new Set<string>();
  let variableExpenses = 0;
  for (const exp of input.expenses) {
    if (seenExpIds.has(exp.id)) continue;
    seenExpIds.add(exp.id);
    if (!inMonth(exp.date)) continue;
    const amt = Number.isFinite(Number(exp.amount)) ? Math.max(0, Number(exp.amount)) : 0;
    variableExpenses += amt;
  }

  // 5. Invoices (Issued vs Received)
  const seenInvIds = new Set<string>();
  let issuedCount = 0;
  let issuedTotal = 0;
  let issuedPaid = 0;
  let issuedUnpaid = 0;
  let receivedCount = 0;
  let receivedTotal = 0;
  let receivedPaid = 0;
  let receivedUnpaid = 0;
  let overdueInvoicesCount = 0;

  for (const inv of input.invoices) {
    if (seenInvIds.has(inv.id)) continue;
    seenInvIds.add(inv.id);
    const effectiveStatus = resolveInvoiceEffectiveStatus(inv, todayKey);
    if (effectiveStatus === 'cancelled') continue;
    if (month && !inMonth(inv.issueDate)) continue;

    const total = Number.isFinite(Number(inv.total)) ? Math.max(0, Number(inv.total)) : 0;
    const paid = Number.isFinite(Number(inv.amountPaid))
      ? Math.max(0, Math.min(total, Number(inv.amountPaid)))
      : 0;
    const remaining = effectiveStatus === 'paid' ? 0 : Math.max(0, roundCurrency(total - paid));

    if (effectiveStatus === 'overdue') {
      overdueInvoicesCount += 1;
    }

    const dir = inv.direction === 'received' ? 'received' : 'issued';
    if (dir === 'issued') {
      issuedCount += 1;
      issuedTotal += total;
      issuedPaid += effectiveStatus === 'paid' ? total : paid;
      issuedUnpaid += remaining;
    } else {
      receivedCount += 1;
      receivedTotal += total;
      receivedPaid += effectiveStatus === 'paid' ? total : paid;
      receivedUnpaid += remaining;
    }
  }

  const monthlyRevenue = roundCurrency(monthlyRevenueFromDaily + otherPaidIncome);
  const totalOperatingExpenses = roundCurrency(fixedOperating + variableExpenses + manualPaidExpenses);
  const totalDeductions = roundCurrency(paidSalaries + totalOperatingExpenses + paidWithdrawals);
  const realizedNetBalance = roundCurrency(monthlyRevenue - totalDeductions);
  const totalPendingObligations = roundCurrency(
    pendingSalaries + pendingWithdrawals + manualPendingExpenses + receivedUnpaid
  );
  const totalReceivables = roundCurrency(issuedUnpaid);
  const projectedNetBalance = roundCurrency(
    realizedNetBalance - totalPendingObligations + totalReceivables
  );

  return {
    month,
    todayKey,
    dailyRevenueToday: roundCurrency(dailyRevenueToday),
    monthlyRevenueFromDaily: roundCurrency(monthlyRevenueFromDaily),
    otherPaidIncome: roundCurrency(otherPaidIncome),
    monthlyRevenue,
    totalSalaries,
    paidSalaries: roundCurrency(paidSalaries),
    pendingSalaries: roundCurrency(pendingSalaries),
    fixedOperating: roundCurrency(fixedOperating),
    variableExpenses: roundCurrency(variableExpenses),
    manualPaidExpenses: roundCurrency(manualPaidExpenses),
    manualPendingExpenses: roundCurrency(manualPendingExpenses),
    totalOperatingExpenses,
    paidWithdrawals: roundCurrency(paidWithdrawals),
    pendingWithdrawals: roundCurrency(pendingWithdrawals),
    totalDeductions,
    realizedNetBalance,
    totalPendingObligations,
    totalReceivables,
    projectedNetBalance,
    issuedCount,
    issuedTotal: roundCurrency(issuedTotal),
    issuedPaid: roundCurrency(issuedPaid),
    issuedUnpaid: roundCurrency(issuedUnpaid),
    receivedCount,
    receivedTotal: roundCurrency(receivedTotal),
    receivedPaid: roundCurrency(receivedPaid),
    receivedUnpaid: roundCurrency(receivedUnpaid),
    overdueInvoicesCount,
  };
}

export interface DailyReportRow {
  date: string;
  revenue: number;
  expenses: number;
  withdrawals: number;
  net: number;
  count: number;
}

export function computeFinanceReportByDay(input: {
  revenues: DailyRevenue[];
  expenses: FinanceExpense[];
  entries: FinanceEntry[];
  month?: string;
}): DailyReportRow[] {
  const month = (input.month || '').trim();
  const map = new Map<string, DailyReportRow>();
  const ensure = (date: string): DailyReportRow => {
    const key = date.slice(0, 10);
    const existing = map.get(key);
    if (existing) return existing;
    const row: DailyReportRow = { date: key, revenue: 0, expenses: 0, withdrawals: 0, net: 0, count: 0 };
    map.set(key, row);
    return row;
  };

  for (const rev of input.revenues) {
    const key = (rev.date || '').slice(0, 10);
    if (!key || (month && key.slice(0, 7) !== month)) continue;
    const row = ensure(key);
    row.revenue = roundCurrency(row.revenue + Math.max(0, Number(rev.amount) || 0));
    row.count += 1;
  }

  for (const exp of input.expenses) {
    const key = (exp.date || '').slice(0, 10);
    if (!key || (month && key.slice(0, 7) !== month)) continue;
    const row = ensure(key);
    row.expenses = roundCurrency(row.expenses + Math.max(0, Number(exp.amount) || 0));
    row.count += 1;
  }

  for (const entry of input.entries) {
    if (entry.status !== 'paid' || entry.sourceType === 'salary') continue;
    const key = (entry.date || '').slice(0, 10);
    if (!key || (month && key.slice(0, 7) !== month)) continue;
    const amt = Math.max(0, Number(entry.amount) || 0);
    const row = ensure(key);
    if (entry.type === 'income' && entry.sourceType !== 'invoice') {
      row.revenue = roundCurrency(row.revenue + amt);
      row.count += 1;
    } else if (entry.type === 'expense' || entry.type === 'operating_expense') {
      row.expenses = roundCurrency(row.expenses + amt);
      row.count += 1;
    } else if (entry.type === 'withdrawal') {
      row.withdrawals = roundCurrency(row.withdrawals + amt);
      row.count += 1;
    }
  }

  return Array.from(map.values())
    .map(r => ({ ...r, net: roundCurrency(r.revenue - r.expenses - r.withdrawals) }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export interface MonthlyReportRow {
  month: string;
  revenue: number;
  salaries: number;
  operating: number;
  withdrawals: number;
  net: number;
}

export function computeFinanceReportByMonth(input: {
  revenues: DailyRevenue[];
  operatingExpenses: OperatingExpense[];
  expenses: FinanceExpense[];
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  invoices: FinanceInvoice[];
}): MonthlyReportRow[] {
  const months = new Set<string>();
  for (const r of input.revenues) if (r.date) months.add(r.date.slice(0, 7));
  for (const e of input.expenses) if (e.date) months.add(e.date.slice(0, 7));
  for (const e of input.entries) if (e.date) months.add(e.date.slice(0, 7));
  for (const s of input.salaries) if (s.month) months.add(s.month);

  return Array.from(months)
    .filter(m => /^\d{4}-\d{2}$/.test(m))
    .sort((a, b) => b.localeCompare(a))
    .map(month => {
      const s = computeUnifiedFinanceSummary({ ...input, month });
      return {
        month,
        revenue: s.monthlyRevenue,
        salaries: s.paidSalaries,
        operating: s.totalOperatingExpenses,
        withdrawals: s.paidWithdrawals,
        net: s.realizedNetBalance,
      };
    });
}

export interface CompanyReportRow {
  companyId: string;
  revenue: number;
  salaries: number;
  operating: number;
  withdrawals: number;
  issuedUnpaid: number;
  receivedUnpaid: number;
  net: number;
}

export function computeFinanceReportByCompany(input: {
  companyIds: string[];
  revenues: DailyRevenue[];
  operatingExpenses: OperatingExpense[];
  expenses: FinanceExpense[];
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  invoices: FinanceInvoice[];
  month?: string;
}): CompanyReportRow[] {
  return input.companyIds.map(companyId => {
    const s = computeUnifiedFinanceSummary({
      revenues: input.revenues.filter(r => r.companyId === companyId),
      operatingExpenses: input.operatingExpenses.filter(o => o.companyId === companyId),
      expenses: input.expenses.filter(e => e.companyId === companyId),
      entries: input.entries.filter(e => e.companyId === companyId),
      salaries: input.salaries.filter(sal => sal.companyId === companyId),
      invoices: input.invoices.filter(inv => inv.companyId === companyId),
      month: input.month,
    });
    return {
      companyId,
      revenue: s.monthlyRevenue,
      salaries: s.paidSalaries,
      operating: s.totalOperatingExpenses,
      withdrawals: s.paidWithdrawals,
      issuedUnpaid: s.issuedUnpaid,
      receivedUnpaid: s.receivedUnpaid,
      net: s.realizedNetBalance,
    };
  });
}
