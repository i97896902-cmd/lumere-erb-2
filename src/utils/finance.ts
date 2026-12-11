import {
  Client,
  Company,
  FinanceEntry,
  FinanceEntryStatus,
  FinanceEntryType,
  FinanceInvoice,
  FinanceInvoiceDirection,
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

export const FINANCE_PRIMARY_CURRENCY = 'EGP' as const;

export const FINANCE_CATEGORIES = [
  'عملاء',
  'مشاريع',
  'رواتب',
  'إيجار',
  'تشغيل ومرافق',
  'اشتراكات وبرامج',
  'صيانة',
  'معدات',
  'نقل ولوجستيات',
  'مشتريات موردين',
  'فواتير واردة',
  'تسويق',
  'مسحوبات شخصية',
  'توزيع أرباح',
  'أخرى',
] as const;

export const FINANCE_OPERATING_CATEGORIES = [
  'إيجار',
  'تشغيل ومرافق',
  'اشتراكات وبرامج',
  'صيانة',
  'تسويق',
  'معدات',
  'نقل ولوجستيات',
  'مشتريات موردين',
  'فواتير واردة',
  'أخرى',
] as const;

export const FINANCE_WITHDRAWAL_REASONS = [
  'مسحوبات شخصية',
  'توزيع أرباح',
  'سلفة إدارة',
  'مصروفات طارئة',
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

export const FINANCE_CURRENCIES = ['EGP'] as const;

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

export function getInvoiceDirection(
  invoice: Pick<FinanceInvoice, 'direction'>
): FinanceInvoiceDirection {
  return invoice.direction === 'incoming' ? 'incoming' : 'outgoing';
}

export function getInvoiceDirectionLabel(direction?: FinanceInvoiceDirection): string {
  return direction === 'incoming' ? 'فاتورة واردة' : 'فاتورة صادرة';
}

export function suggestNextInvoiceNumber(
  invoices: Pick<FinanceInvoice, 'companyId' | 'invoiceNumber' | 'direction'>[],
  companyId: string,
  year: number = new Date().getFullYear(),
  direction: FinanceInvoiceDirection = 'outgoing'
): string {
  const prefix = direction === 'incoming' ? `BILL-${year}-` : `INV-${year}-`;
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
    } else if (getInvoiceDirection(inv) === direction) {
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
  if (
    due &&
    due < todayStr &&
    (invoice.status === 'sent' || invoice.status === 'partial' || invoice.status === 'overdue')
  ) {
    return 'overdue';
  }
  return invoice.status;
}

export function isInvoiceSettled(
  invoice: Pick<FinanceInvoice, 'status' | 'dueDate' | 'amountPaid' | 'total'>,
  todayStr: string = formatLocalDate(new Date())
): boolean {
  return resolveInvoiceEffectiveStatus(invoice, todayStr) === 'paid';
}

export function getInvoicePaymentStateLabel(
  invoice: Pick<FinanceInvoice, 'status' | 'dueDate' | 'amountPaid' | 'total'>,
  todayStr: string = formatLocalDate(new Date())
): 'مسددة' | 'ملغاة' | 'غير مسددة' {
  const effective = resolveInvoiceEffectiveStatus(invoice, todayStr);
  if (effective === 'paid') return 'مسددة';
  if (effective === 'cancelled') return 'ملغاة';
  return 'غير مسددة';
}

export interface EntriesSummary {
  // Realized (paid / disbursed) cashflow ONLY
  totalIncome: number;
  totalGeneralExpense: number;
  totalOperatingExpense: number;
  totalExpense: number;
  totalWithdrawals: number;
  operatingNet: number;
  netBalance: number;
  // Due / Pending obligations (strictly separated, NEVER deducted from netBalance)
  pendingIncome: number;
  pendingGeneralExpense: number;
  pendingOperatingExpense: number;
  pendingWithdrawals: number;
  pendingAmount: number;
  realizedCount: number;
  pendingCount: number;
  count: number;
}

/**
 * Computes realized cashflow (status === 'paid') separately from due/pending items.
 * Withdrawals, expenses, and revenues affect the actual balance ONLY when executed/collected (status === 'paid').
 */
export function computeEntriesSummary(entries: FinanceEntry[]): EntriesSummary {
  let totalIncome = 0;
  let totalGeneralExpense = 0;
  let totalOperatingExpense = 0;
  let totalWithdrawals = 0;

  let pendingIncome = 0;
  let pendingGeneralExpense = 0;
  let pendingOperatingExpense = 0;
  let pendingWithdrawals = 0;

  let realizedCount = 0;
  let pendingCount = 0;

  for (const entry of entries) {
    const amount = Number.isFinite(Number(entry.amount)) ? Math.max(0, Number(entry.amount)) : 0;
    if (entry.status === 'cancelled') continue;

    const isRealized = entry.status === 'paid';
    const isPendingOrOverdue = entry.status === 'pending' || entry.status === 'overdue';

    if (isRealized) {
      realizedCount += 1;
      if (entry.type === 'income') {
        totalIncome += amount;
      } else if (entry.type === 'expense') {
        totalGeneralExpense += amount;
      } else if (entry.type === 'operating_expense') {
        totalOperatingExpense += amount;
      } else if (entry.type === 'withdrawal') {
        totalWithdrawals += amount;
      }
    } else if (isPendingOrOverdue) {
      pendingCount += 1;
      if (entry.type === 'income') {
        pendingIncome += amount;
      } else if (entry.type === 'expense') {
        pendingGeneralExpense += amount;
      } else if (entry.type === 'operating_expense') {
        pendingOperatingExpense += amount;
      } else if (entry.type === 'withdrawal') {
        pendingWithdrawals += amount;
      }
    }
  }

  const roundedIncome = roundCurrency(totalIncome);
  const roundedGeneralExpense = roundCurrency(totalGeneralExpense);
  const roundedOperatingExpense = roundCurrency(totalOperatingExpense);
  const roundedExpense = roundCurrency(roundedGeneralExpense + roundedOperatingExpense);
  const roundedWithdrawals = roundCurrency(totalWithdrawals);
  const operatingNet = roundCurrency(roundedIncome - roundedExpense);

  const roundedPendingIncome = roundCurrency(pendingIncome);
  const roundedPendingGeneral = roundCurrency(pendingGeneralExpense);
  const roundedPendingOpEx = roundCurrency(pendingOperatingExpense);
  const roundedPendingWithdrawals = roundCurrency(pendingWithdrawals);
  const pendingAmount = roundCurrency(
    roundedPendingIncome + roundedPendingGeneral + roundedPendingOpEx + roundedPendingWithdrawals
  );

  return {
    totalIncome: roundedIncome,
    totalGeneralExpense: roundedGeneralExpense,
    totalOperatingExpense: roundedOperatingExpense,
    totalExpense: roundedExpense,
    totalWithdrawals: roundedWithdrawals,
    operatingNet,
    netBalance: roundCurrency(operatingNet - roundedWithdrawals),
    pendingIncome: roundedPendingIncome,
    pendingGeneralExpense: roundedPendingGeneral,
    pendingOperatingExpense: roundedPendingOpEx,
    pendingWithdrawals: roundedPendingWithdrawals,
    pendingAmount,
    realizedCount,
    pendingCount,
    count: entries.length,
  };
}

export interface DailyFinanceBreakdownRow {
  date: string; // 'YYYY-MM-DD'
  income: number; // Realized daily revenue
  operatingExpense: number; // Realized operating expenses
  generalExpense: number; // Realized non-salary general expenses
  salariesPaid: number; // Realized payroll paid that day
  withdrawalsPaid: number; // Realized withdrawals disbursed that day
  net: number; // income - operatingExpense - generalExpense - salariesPaid - withdrawalsPaid
  pendingIncome: number;
  pendingExpenses: number;
  pendingWithdrawals: number;
  transactionsCount: number;
}

export interface MonthlyFinanceReport {
  month: string; // 'YYYY-MM'
  dailyRows: DailyFinanceBreakdownRow[];
  daysWithActivity: number;
  // Auto-computed strictly from sum of dailyRows.income
  monthlyIncome: number;
  monthlyOperatingExpense: number;
  monthlyGeneralExpense: number; // Non-salary realized general expenses
  monthlySalariesTotal: number;
  monthlySalariesPaid: number;
  monthlySalariesPending: number;
  monthlySalariesCount: number;
  monthlyWithdrawalsPaid: number;
  monthlyWithdrawalsPending: number;
  monthlyNetBeforeWithdrawals: number;
  monthlyActualNetBalance: number;
  monthlyNetAfterPendingSalaries: number;
}

function getEffectiveEntryDate(entry: FinanceEntry): string {
  if (entry.type === 'withdrawal' && entry.status === 'paid' && entry.disbursedAt) {
    return entry.disbursedAt.slice(0, 10);
  }
  return (entry.date || entry.createdAt || '').slice(0, 10);
}

/**
 * Builds day-by-day realized cashflow + separated pending amounts without double counting
 * linked salary or invoice ledger records.
 */
export function computeDailyFinanceSeries(params: {
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  invoices: FinanceInvoice[];
  month?: string; // optional 'YYYY-MM' filter
  companyId?: string | 'all';
}): DailyFinanceBreakdownRow[] {
  const { entries, salaries, invoices, month = '', companyId = 'all' } = params;
  const scopedEntries = entries.filter(e => {
    if (e.status === 'cancelled') return false;
    if (companyId && companyId !== 'all' && companyId !== PARENT_COMPANY_ID && e.companyId !== companyId) {
      return false;
    }
    return true;
  });
  const scopedSalaries = salaries.filter(s => {
    if (companyId && companyId !== 'all' && companyId !== PARENT_COMPANY_ID && s.companyId !== companyId) {
      return false;
    }
    return true;
  });
  const scopedInvoices = invoices.filter(inv => {
    if (inv.status === 'cancelled') return false;
    if (companyId && companyId !== 'all' && companyId !== PARENT_COMPANY_ID && inv.companyId !== companyId) {
      return false;
    }
    return true;
  });

  const syncedSalaryIds = new Set(
    scopedEntries
      .filter(e => e.sourceType === 'salary' && e.sourceId)
      .map(e => e.sourceId as string)
  );
  const syncedInvoiceIds = new Set(
    scopedEntries
      .filter(e => e.sourceType === 'invoice' && e.sourceId)
      .map(e => e.sourceId as string)
  );

  const dayMap = new Map<string, DailyFinanceBreakdownRow>();
  const ensureDay = (dateStr: string): DailyFinanceBreakdownRow => {
    const cleanDate = dateStr.slice(0, 10);
    let row = dayMap.get(cleanDate);
    if (!row) {
      row = {
        date: cleanDate,
        income: 0,
        operatingExpense: 0,
        generalExpense: 0,
        salariesPaid: 0,
        withdrawalsPaid: 0,
        net: 0,
        pendingIncome: 0,
        pendingExpenses: 0,
        pendingWithdrawals: 0,
        transactionsCount: 0,
      };
      dayMap.set(cleanDate, row);
    }
    return row;
  };

  for (const entry of scopedEntries) {
    const dateStr = getEffectiveEntryDate(entry);
    if (!dateStr) continue;
    if (month && dateStr.slice(0, 7) !== month) continue;

    const amount = Number.isFinite(Number(entry.amount)) ? Math.max(0, Number(entry.amount)) : 0;
    const row = ensureDay(dateStr);
    row.transactionsCount += 1;

    if (entry.status === 'paid') {
      if (entry.type === 'income') {
        row.income += amount;
      } else if (entry.type === 'operating_expense') {
        row.operatingExpense += amount;
      } else if (entry.type === 'withdrawal') {
        row.withdrawalsPaid += amount;
      } else if (entry.type === 'expense') {
        if (entry.sourceType === 'salary') {
          row.salariesPaid += amount;
        } else {
          row.generalExpense += amount;
        }
      }
    } else if (entry.status === 'pending' || entry.status === 'overdue') {
      if (entry.type === 'income') {
        row.pendingIncome += amount;
      } else if (entry.type === 'withdrawal') {
        row.pendingWithdrawals += amount;
      } else {
        row.pendingExpenses += amount;
      }
    }
  }

  // Reconcile paid salaries not yet synced into finance_entries (zero double-counting)
  for (const salary of scopedSalaries) {
    if (salary.status !== 'paid' || syncedSalaryIds.has(salary.id)) continue;
    const dateStr = (salary.paidAt || `${salary.month}-28`).slice(0, 10);
    if (month && dateStr.slice(0, 7) !== month) continue;
    const net = Number.isFinite(Number(salary.netSalary)) ? Math.max(0, Number(salary.netSalary)) : 0;
    if (net <= 0) continue;
    const row = ensureDay(dateStr);
    row.salariesPaid += net;
    row.transactionsCount += 1;
  }

  // Reconcile paid invoices not yet synced into finance_entries (zero double-counting)
  for (const inv of scopedInvoices) {
    const paid = Number.isFinite(Number(inv.amountPaid)) ? Math.max(0, Number(inv.amountPaid)) : 0;
    if (paid <= 0 || syncedInvoiceIds.has(inv.id)) continue;
    const dateStr = (inv.paidAt || inv.issueDate || '').slice(0, 10);
    if (!dateStr) continue;
    if (month && dateStr.slice(0, 7) !== month) continue;
    const row = ensureDay(dateStr);
    if (getInvoiceDirection(inv) === 'incoming') {
      row.operatingExpense += paid;
    } else {
      row.income += paid;
    }
    row.transactionsCount += 1;
  }

  const rows = Array.from(dayMap.values()).map(r => {
    const income = roundCurrency(r.income);
    const operatingExpense = roundCurrency(r.operatingExpense);
    const generalExpense = roundCurrency(r.generalExpense);
    const salariesPaid = roundCurrency(r.salariesPaid);
    const withdrawalsPaid = roundCurrency(r.withdrawalsPaid);
    const net = roundCurrency(income - operatingExpense - generalExpense - salariesPaid - withdrawalsPaid);
    return {
      ...r,
      income,
      operatingExpense,
      generalExpense,
      salariesPaid,
      withdrawalsPaid,
      net,
      pendingIncome: roundCurrency(r.pendingIncome),
      pendingExpenses: roundCurrency(r.pendingExpenses),
      pendingWithdrawals: roundCurrency(r.pendingWithdrawals),
    };
  });

  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Computes monthly finance report where Monthly Revenue is ALWAYS derived automatically
 * from the sum of Daily Revenues for that month, linked to that month's salaries.
 */
export function computeMonthlyFinanceReport(params: {
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  invoices: FinanceInvoice[];
  month: string; // 'YYYY-MM'
  companyId?: string | 'all';
}): MonthlyFinanceReport {
  const { entries, salaries, invoices, month, companyId = 'all' } = params;
  const dailyRows = computeDailyFinanceSeries({
    entries,
    salaries,
    invoices,
    month,
    companyId,
  });

  // Monthly Revenue strictly calculated from daily revenues
  const monthlyIncome = roundCurrency(dailyRows.reduce((sum, d) => sum + d.income, 0));
  const monthlyOperatingExpense = roundCurrency(
    dailyRows.reduce((sum, d) => sum + d.operatingExpense, 0)
  );
  const monthlyGeneralExpense = roundCurrency(
    dailyRows.reduce((sum, d) => sum + d.generalExpense, 0)
  );
  const monthlyWithdrawalsPaid = roundCurrency(
    dailyRows.reduce((sum, d) => sum + d.withdrawalsPaid, 0)
  );
  const monthlyWithdrawalsPending = roundCurrency(
    dailyRows.reduce((sum, d) => sum + d.pendingWithdrawals, 0)
  );

  // Linked monthly salaries for this month (`s.month === month`), plus any paid salary entries dated in `month` whose salary record is in a different month
  const scopedMonthSalaries = salaries.filter(s => {
    if (companyId && companyId !== 'all' && companyId !== PARENT_COMPANY_ID && s.companyId !== companyId) {
      return false;
    }
    return s.month === month;
  });

  let salariesTotal = 0;
  let salariesPaidFromPayroll = 0;
  let salariesPending = 0;

  for (const sal of scopedMonthSalaries) {
    const net = Number.isFinite(Number(sal.netSalary)) ? Math.max(0, Number(sal.netSalary)) : 0;
    salariesTotal += net;
    if (sal.status === 'paid') {
      salariesPaidFromPayroll += net;
    } else {
      salariesPending += net;
    }
  }

  // Also include any standalone manual salary entries (not tied to a FinanceSalary doc in scopedMonthSalaries) dated in this month
  const monthSalaryIds = new Set(scopedMonthSalaries.map(s => s.id));
  const manualOrOtherMonthPaidSalaries = entries
    .filter(e => {
      if (e.status !== 'paid') return false;
      if (companyId && companyId !== 'all' && companyId !== PARENT_COMPANY_ID && e.companyId !== companyId) {
        return false;
      }
      if (e.type !== 'expense') return false;
      if (getEffectiveEntryDate(e).slice(0, 7) !== month) return false;
      if (e.sourceType === 'salary' && e.sourceId && monthSalaryIds.has(e.sourceId)) return false;
      return e.sourceType === 'salary' || e.category === 'رواتب';
    })
    .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  const monthlySalariesPaid = roundCurrency(salariesPaidFromPayroll + manualOrOtherMonthPaidSalaries);
  const monthlySalariesPending = roundCurrency(salariesPending);
  const monthlySalariesTotal = roundCurrency(salariesTotal + manualOrOtherMonthPaidSalaries);

  const monthlyNetBeforeWithdrawals = roundCurrency(
    monthlyIncome - monthlyOperatingExpense - monthlyGeneralExpense - monthlySalariesPaid
  );
  const monthlyActualNetBalance = roundCurrency(
    monthlyNetBeforeWithdrawals - monthlyWithdrawalsPaid
  );
  const monthlyNetAfterPendingSalaries = roundCurrency(
    monthlyActualNetBalance - monthlySalariesPending
  );

  return {
    month,
    dailyRows,
    daysWithActivity: dailyRows.length,
    monthlyIncome,
    monthlyOperatingExpense,
    monthlyGeneralExpense,
    monthlySalariesTotal,
    monthlySalariesPaid,
    monthlySalariesPending,
    monthlySalariesCount: scopedMonthSalaries.length,
    monthlyWithdrawalsPaid,
    monthlyWithdrawalsPending,
    monthlyNetBeforeWithdrawals,
    monthlyActualNetBalance,
    monthlyNetAfterPendingSalaries,
  };
}

export interface FinanceOverviewSummary {
  // Realized totals (never double-counted)
  totalIncome: number;
  todayIncome: number;
  currentMonthIncome: number;
  totalGeneralExpense: number;
  totalOperatingExpense: number;
  totalExpense: number;
  totalWithdrawals: number;
  pendingWithdrawals: number;
  operatingNet: number;
  netBalance: number;
  // Separated due / pending amounts
  pendingIncome: number;
  pendingGeneralExpense: number;
  pendingOperatingExpense: number;
  pendingAmount: number;
  // Salaries
  totalPayroll: number;
  paidPayroll: number;
  pendingPayroll: number;
  currentMonthPayrollTotal: number;
  currentMonthPayrollPaid: number;
  currentMonthPayrollPending: number;
  // Invoices (Outgoing + Incoming separated and combined)
  totalInvoiced: number;
  paidInvoicesAmount: number;
  unpaidInvoicesAmount: number;
  overdueInvoicesCount: number;
  outgoingInvoicesCount: number;
  outgoingInvoicedTotal: number;
  outgoingCollectedAmount: number;
  outgoingUnpaidAmount: number;
  outgoingUnpaidCount: number;
  incomingInvoicesCount: number;
  incomingInvoicedTotal: number;
  incomingPaidAmount: number;
  incomingUnpaidAmount: number;
  incomingUnpaidCount: number;
}

export function computeFinanceOverview(params: {
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  invoices: FinanceInvoice[];
  todayStr?: string;
  monthYM?: string;
}): FinanceOverviewSummary {
  const {
    entries,
    salaries,
    invoices,
    todayStr = formatLocalDate(new Date()),
    monthYM = todayStr.slice(0, 7),
  } = params;

  const entriesSummary = computeEntriesSummary(entries);

  const syncedSalaryIds = new Set(
    entries
      .filter(e => e.status !== 'cancelled' && e.sourceType === 'salary' && e.sourceId)
      .map(e => e.sourceId as string)
  );
  const syncedInvoiceIds = new Set(
    entries
      .filter(e => e.status !== 'cancelled' && e.sourceType === 'invoice' && e.sourceId)
      .map(e => e.sourceId as string)
  );

  let totalPayroll = 0;
  let paidPayroll = 0;
  let pendingPayroll = 0;
  let unsyncedPaidPayroll = 0;

  let currentMonthPayrollTotal = 0;
  let currentMonthPayrollPaid = 0;
  let currentMonthPayrollPending = 0;

  for (const salary of salaries) {
    const net = Number.isFinite(Number(salary.netSalary)) ? Math.max(0, Number(salary.netSalary)) : 0;
    totalPayroll += net;
    if (salary.status === 'paid') {
      paidPayroll += net;
      if (!syncedSalaryIds.has(salary.id)) {
        unsyncedPaidPayroll += net;
      }
    } else {
      pendingPayroll += net;
    }

    if (salary.month === monthYM) {
      currentMonthPayrollTotal += net;
      if (salary.status === 'paid') {
        currentMonthPayrollPaid += net;
      } else {
        currentMonthPayrollPending += net;
      }
    }
  }

  let totalInvoiced = 0;
  let paidInvoicesAmount = 0;
  let unpaidInvoicesAmount = 0;
  let overdueInvoicesCount = 0;

  let outgoingInvoicesCount = 0;
  let outgoingInvoicedTotal = 0;
  let outgoingCollectedAmount = 0;
  let outgoingUnpaidAmount = 0;
  let outgoingUnpaidCount = 0;

  let incomingInvoicesCount = 0;
  let incomingInvoicedTotal = 0;
  let incomingPaidAmount = 0;
  let incomingUnpaidAmount = 0;
  let incomingUnpaidCount = 0;

  let unsyncedOutgoingPaid = 0;
  let unsyncedIncomingPaid = 0;
  let unsyncedTodayOutgoingPaid = 0;

  for (const inv of invoices) {
    const effectiveStatus = resolveInvoiceEffectiveStatus(inv, todayStr);
    if (effectiveStatus === 'cancelled') continue;
    const total = Number.isFinite(Number(inv.total)) ? Math.max(0, Number(inv.total)) : 0;
    const paid = Number.isFinite(Number(inv.amountPaid))
      ? Math.max(0, Math.min(total, Number(inv.amountPaid)))
      : 0;
    const remaining = Math.max(0, roundCurrency(total - paid));
    const dir = getInvoiceDirection(inv);

    totalInvoiced += total;
    paidInvoicesAmount += paid;
    if (effectiveStatus !== 'paid') {
      unpaidInvoicesAmount += remaining;
    }
    if (effectiveStatus === 'overdue') {
      overdueInvoicesCount += 1;
    }

    if (dir === 'incoming') {
      incomingInvoicesCount += 1;
      incomingInvoicedTotal += total;
      incomingPaidAmount += paid;
      if (effectiveStatus !== 'paid') {
        incomingUnpaidAmount += remaining;
        incomingUnpaidCount += 1;
      }
      if (paid > 0 && !syncedInvoiceIds.has(inv.id)) {
        unsyncedIncomingPaid += paid;
      }
    } else {
      outgoingInvoicesCount += 1;
      outgoingInvoicedTotal += total;
      outgoingCollectedAmount += paid;
      if (effectiveStatus !== 'paid') {
        outgoingUnpaidAmount += remaining;
        outgoingUnpaidCount += 1;
      }
      if (paid > 0 && !syncedInvoiceIds.has(inv.id)) {
        unsyncedOutgoingPaid += paid;
        const invDate = (inv.paidAt || inv.issueDate || '').slice(0, 10);
        if (invDate === todayStr) {
          unsyncedTodayOutgoingPaid += paid;
        }
      }
    }
  }

  const todayEntriesIncome = entries
    .filter(
      e =>
        e.status === 'paid' &&
        e.type === 'income' &&
        getEffectiveEntryDate(e) === todayStr
    )
    .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

  const monthlyReport = computeMonthlyFinanceReport({
    entries,
    salaries,
    invoices,
    month: monthYM,
  });

  const totalIncome = roundCurrency(entriesSummary.totalIncome + unsyncedOutgoingPaid);
  const totalGeneralExpense = roundCurrency(entriesSummary.totalGeneralExpense + unsyncedPaidPayroll);
  const totalOperatingExpense = roundCurrency(
    entriesSummary.totalOperatingExpense + unsyncedIncomingPaid
  );
  const totalExpense = roundCurrency(totalGeneralExpense + totalOperatingExpense);
  const operatingNet = roundCurrency(totalIncome - totalExpense);
  const netBalance = roundCurrency(operatingNet - entriesSummary.totalWithdrawals);

  const pendingAmount = roundCurrency(
    entriesSummary.pendingAmount +
      pendingPayroll +
      outgoingUnpaidAmount +
      incomingUnpaidAmount
  );

  return {
    totalIncome,
    todayIncome: roundCurrency(todayEntriesIncome + unsyncedTodayOutgoingPaid),
    currentMonthIncome: monthlyReport.monthlyIncome,
    totalGeneralExpense,
    totalOperatingExpense,
    totalExpense,
    totalWithdrawals: entriesSummary.totalWithdrawals,
    pendingWithdrawals: entriesSummary.pendingWithdrawals,
    operatingNet,
    netBalance,
    pendingIncome: entriesSummary.pendingIncome,
    pendingGeneralExpense: entriesSummary.pendingGeneralExpense,
    pendingOperatingExpense: entriesSummary.pendingOperatingExpense,
    pendingAmount,
    totalPayroll: roundCurrency(totalPayroll),
    paidPayroll: roundCurrency(paidPayroll),
    pendingPayroll: roundCurrency(pendingPayroll),
    currentMonthPayrollTotal: roundCurrency(currentMonthPayrollTotal),
    currentMonthPayrollPaid: roundCurrency(currentMonthPayrollPaid),
    currentMonthPayrollPending: roundCurrency(currentMonthPayrollPending),
    totalInvoiced: roundCurrency(totalInvoiced),
    paidInvoicesAmount: roundCurrency(paidInvoicesAmount),
    unpaidInvoicesAmount: roundCurrency(unpaidInvoicesAmount),
    overdueInvoicesCount,
    outgoingInvoicesCount,
    outgoingInvoicedTotal: roundCurrency(outgoingInvoicedTotal),
    outgoingCollectedAmount: roundCurrency(outgoingCollectedAmount),
    outgoingUnpaidAmount: roundCurrency(outgoingUnpaidAmount),
    outgoingUnpaidCount,
    incomingInvoicesCount,
    incomingInvoicedTotal: roundCurrency(incomingInvoicedTotal),
    incomingPaidAmount: roundCurrency(incomingPaidAmount),
    incomingUnpaidAmount: roundCurrency(incomingUnpaidAmount),
    incomingUnpaidCount,
  };
}

export interface CompanyFinanceReportRow {
  companyId: string;
  companyName: string;
  income: number;
  operatingExpense: number;
  generalExpense: number;
  salariesPaid: number;
  salariesPending: number;
  withdrawalsPaid: number;
  withdrawalsPending: number;
  outgoingUnpaid: number;
  incomingUnpaid: number;
  netBalance: number;
}

/**
 * Computes comparative financial breakdown per subsidiary for a given Day, Month, or All-Time.
 */
export function computeCompanyFinanceBreakdown(params: {
  companies: Company[];
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  invoices: FinanceInvoice[];
  month?: string;
  day?: string;
  todayStr?: string;
}): CompanyFinanceReportRow[] {
  const {
    companies,
    entries,
    salaries,
    invoices,
    month = '',
    day = '',
    todayStr = formatLocalDate(new Date()),
  } = params;

  const subsidiaries = companies.filter(c => c.id !== PARENT_COMPANY_ID && c.type !== 'parent');

  return subsidiaries.map(sub => {
    const matchesPeriod = (dateStr: string | undefined): boolean => {
      const clean = (dateStr || '').slice(0, 10);
      if (day) return clean === day;
      if (month) return clean.slice(0, 7) === month;
      return true;
    };

    const subEntries = entries.filter(
      e => e.companyId === sub.id && matchesPeriod(getEffectiveEntryDate(e))
    );
    const subSalaries = salaries.filter(s => {
      if (s.companyId !== sub.id) return false;
      if (day) return (s.paidAt || '').slice(0, 10) === day;
      if (month) return s.month === month;
      return true;
    });
    const subInvoices = invoices.filter(
      inv => inv.companyId === sub.id && matchesPeriod(inv.paidAt || inv.issueDate)
    );

    const overview = computeFinanceOverview({
      entries: subEntries,
      salaries: subSalaries,
      invoices: subInvoices,
      todayStr,
      monthYM: month || todayStr.slice(0, 7),
    });

    // Separate paid payroll from non-salary general expenses cleanly
    const paidSalaryEntries = subEntries
      .filter(e => e.status === 'paid' && e.type === 'expense' && e.sourceType === 'salary')
      .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const nonSalaryGeneralExpense = Math.max(
      0,
      roundCurrency(
        overview.totalGeneralExpense - Math.max(paidSalaryEntries, overview.paidPayroll)
      )
    );

    return {
      companyId: sub.id,
      companyName: sub.arabicName ? `${sub.name} — ${sub.arabicName}` : sub.name,
      income: overview.totalIncome,
      operatingExpense: overview.totalOperatingExpense,
      generalExpense: nonSalaryGeneralExpense,
      salariesPaid: overview.paidPayroll,
      salariesPending: overview.pendingPayroll,
      withdrawalsPaid: overview.totalWithdrawals,
      withdrawalsPending: overview.pendingWithdrawals,
      outgoingUnpaid: overview.outgoingUnpaidAmount,
      incomingUnpaid: overview.incomingUnpaidAmount,
      netBalance: overview.netBalance,
    };
  });
}

export interface FinanceEntryFilters {
  companyId?: string | 'all';
  month?: string; // 'YYYY-MM'
  day?: string; // 'YYYY-MM-DD'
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
    day = '',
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
  const normalizedDay = day.trim();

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
    if (normalizedDay && entryDate !== normalizedDay) {
      return false;
    }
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
        entry.reason || '',
        entry.responsiblePerson || '',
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

export function formatFinanceAmount(amount: number, currency: string = FINANCE_PRIMARY_CURRENCY): string {
  const safeAmount = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const normalizedCurr = (currency || FINANCE_PRIMARY_CURRENCY).trim().toUpperCase();
  const unitLabel = normalizedCurr === 'EGP' ? 'ج.م' : normalizedCurr;
  try {
    const formatted = new Intl.NumberFormat('ar-EG', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(safeAmount);
    return `${formatted} ${unitLabel}`;
  } catch {
    return `${safeAmount.toFixed(2)} ${unitLabel}`;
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

export function getEntryStatusLabel(status: FinanceEntryStatus, type?: FinanceEntryType): string {
  if (type === 'withdrawal') {
    switch (status) {
      case 'paid':
        return 'منصرف فعلياً';
      case 'pending':
        return 'قيد الانتظار (لم يُصرف)';
      case 'overdue':
        return 'متأخر';
      case 'cancelled':
        return 'ملغي';
      default:
        return status;
    }
  }
  switch (status) {
    case 'paid':
      return 'مدفوع / محصّل';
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
      return 'غير مسددة';
    case 'partial':
      return 'مسددة جزئياً';
    case 'paid':
      return 'مسددة';
    case 'overdue':
      return 'متأخرة (غير مسددة)';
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
