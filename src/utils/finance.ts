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
