import type ExcelJSType from 'exceljs';
import {
  Client,
  Company,
  FinanceEntry,
  FinanceEntryStatus,
  FinanceEntryType,
  FinanceInvoice,
  FinanceSalary,
  Project,
  User,
} from '../types';
import { DEFAULT_SUBSIDIARY_ID, PARENT_COMPANY_ID } from '../config/companies';
import { formatLocalDate } from './sanitize';
import { isSuperAdmin } from './rbac';
import {
  FINANCE_PRIMARY_CURRENCY,
  computeDailyFinanceSeries,
  computeEmployeeFinanceReport,
  computeFinanceOverview,
  computeMonthlyFinanceReport,
  getCurrentMonthYM,
  getEntryStatusLabel,
  getEntryTypeLabel,
  getInvoiceDirection,
  getInvoiceDirectionLabel,
  getInvoicePaymentStateLabel,
  getInvoiceStatusLabel,
  getSalaryStatusLabel,
  resolveInvoiceEffectiveStatus,
  roundCurrency,
  sanitizeExcelSheetName,
} from './finance';

const MONEY_NUM_FMT = '#,##0.00 "ج.م"';

function getCompanySheetName(company: Company, usedNames: Set<string>): string {
  const preferred =
    company.id === DEFAULT_SUBSIDIARY_ID ? 'LUMÉRÉ' : company.name || company.id;
  let candidate = sanitizeExcelSheetName(preferred);
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    candidate = sanitizeExcelSheetName(`${preferred.slice(0, 31 - suffix.length)}${suffix}`);
    counter += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function styleHeaderRow(row: ExcelJSType.Row, accentHex: string = 'FF065F46') {
  row.height = 24;
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: accentHex },
  };
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  row.eachCell(cell => {
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      bottom: { style: 'medium', color: { argb: 'FF064E3B' } },
      left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
    };
  });
}

function styleTotalsRow(row: ExcelJSType.Row, moneyCols: number[]) {
  row.height = 22;
  row.font = { bold: true, color: { argb: 'FF111827' }, size: 11 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFECFDF5' },
  };
  row.eachCell((cell, colNumber) => {
    if (moneyCols.includes(colNumber)) {
      cell.numFmt = MONEY_NUM_FMT;
    }
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF059669' } },
      bottom: { style: 'double', color: { argb: 'FF059669' } },
      left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      right: { style: 'thin', color: { argb: 'FFD1D5DB' } },
    };
  });
}

function styleDataRows(
  sheet: ExcelJSType.Worksheet,
  startRow: number,
  endRow: number,
  moneyCols: number[]
) {
  for (let r = startRow; r <= endRow; r += 1) {
    const row = sheet.getRow(r);
    row.alignment = { vertical: 'middle', horizontal: 'right', wrapText: true };
    if (r % 2 === 0) {
      row.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF9FAFB' },
      };
    }
    row.eachCell((cell, colNumber) => {
      if (moneyCols.includes(colNumber)) {
        cell.numFmt = MONEY_NUM_FMT;
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
        right: { style: 'thin', color: { argb: 'FFE5E7EB' } },
      };
    });
  }
}

export interface ExportFinanceWorkbookParams {
  actor: User | null | undefined;
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  invoices: FinanceInvoice[];
  companies: Company[];
  clients: Client[];
  projects: Project[];
}

export async function exportFinanceToExcel(params: ExportFinanceWorkbookParams): Promise<string> {
  const { actor, entries, salaries, invoices, companies, clients, projects } = params;

  if (!isSuperAdmin(actor)) {
    throw new Error('صلاحية مرفوضة: تصدير البيانات المالية متاح لمدير المجموعة الأعلى فقط.');
  }

  const excelModule = await import('exceljs');
  const ExcelJS = (excelModule as unknown as { default?: typeof ExcelJSType }).default ?? excelModule;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'LUMÉRÉ GROUP ERP';
  workbook.created = new Date();
  workbook.views = [{ x: 0, y: 0, width: 10000, height: 20000, firstSheet: 0, activeTab: 0, visibility: 'visible' }];

  const subsidiaries = companies.filter(c => c.id !== PARENT_COMPANY_ID && c.type !== 'parent');
  const companyMap = Object.fromEntries(companies.map(c => [c.id, c]));
  const clientMap = Object.fromEntries(clients.map(c => [c.id, c]));
  const projectMap = Object.fromEntries(projects.map(p => [p.id, p]));
  const todayStr = formatLocalDate(new Date());

  const usedSheetNames = new Set<string>([
    'الملخص',
    'الإيرادات اليومية والشهرية',
    'الرواتب',
    'الفواتير',
  ]);

  // 1. Sheet: الملخص (Summary - Strict Realized vs Pending, Zero Double Counting)
  const summarySheet = workbook.addWorksheet('الملخص', {
    views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
  });
  summarySheet.columns = [
    { header: 'الشركة', key: 'company', width: 26 },
    { header: 'الإيرادات المحصلة', key: 'income', width: 22 },
    { header: 'المصاريف التشغيلية المنفذة', key: 'operatingExpense', width: 24 },
    { header: 'المصروفات والرواتب المنفذة', key: 'generalExpense', width: 24 },
    { header: 'المسحوبات المنصرفة فعلياً', key: 'withdrawalsPaid', width: 24 },
    { header: 'المسحوبات قيد الانتظار', key: 'withdrawalsPending', width: 22 },
    { header: 'صافي الرصيد الفعلي المتاح', key: 'netBalance', width: 24 },
    { header: 'إجمالي الرواتب', key: 'salariesTotal', width: 20 },
    { header: 'فواتير صادرة غير مسددة', key: 'outgoingUnpaid', width: 22 },
    { header: 'فواتير واردة غير مسددة', key: 'incomingUnpaid', width: 22 },
  ];
  styleHeaderRow(summarySheet.getRow(1));

  subsidiaries.forEach(sub => {
    const subOverview = computeFinanceOverview({
      entries: entries.filter(e => e.companyId === sub.id),
      salaries: salaries.filter(s => s.companyId === sub.id),
      invoices: invoices.filter(inv => inv.companyId === sub.id),
      todayStr,
    });

    summarySheet.addRow({
      company: sub.arabicName ? `${sub.name} — ${sub.arabicName}` : sub.name,
      income: subOverview.totalIncome,
      operatingExpense: subOverview.totalOperatingExpense,
      generalExpense: subOverview.totalGeneralExpense,
      withdrawalsPaid: subOverview.totalWithdrawals,
      withdrawalsPending: subOverview.pendingWithdrawals,
      netBalance: subOverview.netBalance,
      salariesTotal: subOverview.totalPayroll,
      outgoingUnpaid: subOverview.outgoingUnpaidAmount,
      incomingUnpaid: subOverview.incomingUnpaidAmount,
    });
  });

  const summaryLastDataRow = Math.max(2, 1 + subsidiaries.length);
  if (subsidiaries.length > 0) {
    styleDataRows(summarySheet, 2, summaryLastDataRow, [2, 3, 4, 5, 6, 7, 8, 9, 10]);
  }
  const summaryTotalRowIdx = subsidiaries.length > 0 ? summaryLastDataRow + 1 : 2;
  const summaryTotalRow = summarySheet.getRow(summaryTotalRowIdx);
  if (subsidiaries.length > 0) {
    summaryTotalRow.values = [
      'الإجمالي العام للمجموعة',
      { formula: `SUM(B2:B${summaryLastDataRow})` },
      { formula: `SUM(C2:C${summaryLastDataRow})` },
      { formula: `SUM(D2:D${summaryLastDataRow})` },
      { formula: `SUM(E2:E${summaryLastDataRow})` },
      { formula: `SUM(F2:F${summaryLastDataRow})` },
      { formula: `SUM(G2:G${summaryLastDataRow})` },
      { formula: `SUM(H2:H${summaryLastDataRow})` },
      { formula: `SUM(I2:I${summaryLastDataRow})` },
      { formula: `SUM(J2:J${summaryLastDataRow})` },
    ];
  } else {
    summaryTotalRow.values = ['الإجمالي العام للمجموعة', 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  styleTotalsRow(summaryTotalRow, [2, 3, 4, 5, 6, 7, 8, 9, 10]);

  // 2. Sheet: الإيرادات اليومية والشهرية (Daily -> Monthly Revenue & Payroll Linkage)
  const dailyMonthlySheet = workbook.addWorksheet('الإيرادات اليومية والشهرية', {
    views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
  });
  dailyMonthlySheet.columns = [
    { header: 'التاريخ / الشهر', key: 'period', width: 18 },
    { header: 'النطاق', key: 'scope', width: 22 },
    { header: 'الإيراد اليومي المحقق', key: 'income', width: 22 },
    { header: 'المصاريف التشغيلية', key: 'operatingExpense', width: 20 },
    { header: 'مصروفات عامة', key: 'generalExpense', width: 18 },
    { header: 'الرواتب المصروفة', key: 'salariesPaid', width: 20 },
    { header: 'المسحوبات المنصرفة', key: 'withdrawalsPaid', width: 20 },
    { header: 'صافي التدفق الفعلي', key: 'net', width: 20 },
    { header: 'مستحقات قيد الانتظار', key: 'pending', width: 20 },
    { header: 'عدد الحركات', key: 'transactionsCount', width: 14 },
  ];
  styleHeaderRow(dailyMonthlySheet.getRow(1));

  const dailyRows = computeDailyFinanceSeries({ entries, salaries, invoices });
  dailyRows.forEach(row => {
    const pendingTotal = roundCurrency(
      row.pendingIncome + row.pendingExpenses + row.pendingWithdrawals
    );
    dailyMonthlySheet.addRow({
      period: row.date,
      scope: 'إيراد وتدفق يومي',
      income: row.income,
      operatingExpense: row.operatingExpense,
      generalExpense: row.generalExpense,
      salariesPaid: row.salariesPaid,
      withdrawalsPaid: row.withdrawalsPaid,
      net: row.net,
      pending: pendingTotal,
      transactionsCount: row.transactionsCount,
    });
  });

  if (dailyRows.length > 0) {
    styleDataRows(dailyMonthlySheet, 2, 1 + dailyRows.length, [3, 4, 5, 6, 7, 8, 9]);
  }

  // Monthly rollup rows calculated directly from daily rows + linked salaries
  const monthKeys = new Set<string>([getCurrentMonthYM()]);
  dailyRows.forEach(r => {
    if (r.date.length >= 7) monthKeys.add(r.date.slice(0, 7));
  });
  salaries.forEach(s => {
    if (s.month) monthKeys.add(s.month);
  });

  const sortedMonths = Array.from(monthKeys).sort((a, b) => b.localeCompare(a));
  const monthlySectionHeaderIdx = dailyMonthlySheet.rowCount + 2;
  const monthlyHeaderRow = dailyMonthlySheet.getRow(monthlySectionHeaderIdx);
  monthlyHeaderRow.values = [
    'ملخص الشهر',
    'الإيراد الشهري (مجموع اليومي)',
    'التشغيل الشهري',
    'مصروفات عامة',
    'إجمالي الرواتب الشهرية',
    'رواتب مصروفة',
    'رواتب متبقية',
    'مسحوبات منصرفة',
    'صافي الرصيد الفعلي',
    'أيام النشاط',
  ];
  styleHeaderRow(monthlyHeaderRow, 'FF18181B');

  const monthlyStartDataRow = monthlySectionHeaderIdx + 1;
  sortedMonths.forEach(m => {
    const report = computeMonthlyFinanceReport({
      entries,
      salaries,
      invoices,
      month: m,
    });
    dailyMonthlySheet.addRow([
      m,
      report.monthlyIncome,
      report.monthlyOperatingExpense,
      report.monthlyGeneralExpense,
      report.monthlySalariesTotal,
      report.monthlySalariesPaid,
      report.monthlySalariesPending,
      report.monthlyWithdrawalsPaid,
      report.monthlyActualNetBalance,
      report.daysWithActivity,
    ]);
  });

  if (sortedMonths.length > 0) {
    styleDataRows(
      dailyMonthlySheet,
      monthlyStartDataRow,
      monthlyStartDataRow + sortedMonths.length - 1,
      [2, 3, 4, 5, 6, 7, 8, 9]
    );
  }

  // 3. Sheet: الرواتب (Salaries)
  const salarySheet = workbook.addWorksheet('الرواتب', {
    views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
  });
  salarySheet.columns = [
    { header: 'الشركة', key: 'company', width: 20 },
    { header: 'الشهر', key: 'month', width: 12 },
    { header: 'الموظف', key: 'employeeName', width: 24 },
    { header: 'الراتب الأساسي', key: 'baseSalary', width: 18 },
    { header: 'المكافآت', key: 'bonus', width: 16 },
    { header: 'الخصومات', key: 'deductions', width: 16 },
    { header: 'صافي الراتب', key: 'netSalary', width: 18 },
    { header: 'العملة', key: 'currency', width: 10 },
    { header: 'الحالة', key: 'status', width: 14 },
    { header: 'تاريخ الصرف', key: 'paidAt', width: 16 },
    { header: 'ملاحظات', key: 'notes', width: 28 },
  ];
  styleHeaderRow(salarySheet.getRow(1));

  const sortedSalaries = [...salaries].sort((a, b) => (b.month || '').localeCompare(a.month || ''));
  sortedSalaries.forEach(s => {
    const comp = companyMap[s.companyId];
    salarySheet.addRow({
      company: comp ? comp.name : s.companyId,
      month: s.month,
      employeeName: s.employeeName,
      baseSalary: Number(s.baseSalary) || 0,
      bonus: Number(s.bonus) || 0,
      deductions: Number(s.deductions) || 0,
      netSalary: Number(s.netSalary) || 0,
      currency: s.currency || FINANCE_PRIMARY_CURRENCY,
      status: getSalaryStatusLabel(s.status),
      paidAt: s.paidAt ? s.paidAt.slice(0, 10) : '',
      notes: s.notes || '',
    });
  });

  if (sortedSalaries.length > 0) {
    const lastRow = 1 + sortedSalaries.length;
    styleDataRows(salarySheet, 2, lastRow, [4, 5, 6, 7]);
    const totalRow = salarySheet.getRow(lastRow + 1);
    totalRow.values = [
      'الإجمالي',
      '',
      `${sortedSalaries.length} سجل`,
      { formula: `SUM(D2:D${lastRow})` },
      { formula: `SUM(E2:E${lastRow})` },
      { formula: `SUM(F2:F${lastRow})` },
      { formula: `SUM(G2:G${lastRow})` },
      '',
      '',
      '',
      '',
    ];
    styleTotalsRow(totalRow, [4, 5, 6, 7]);
  }

  // 4. Sheet: الفواتير (Invoices: Outgoing & Incoming)
  const invoiceSheet = workbook.addWorksheet('الفواتير', {
    views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
  });
  invoiceSheet.columns = [
    { header: 'الشركة', key: 'company', width: 18 },
    { header: 'نوع الفاتورة', key: 'direction', width: 16 },
    { header: 'رقم الفاتورة', key: 'invoiceNumber', width: 18 },
    { header: 'العميل / الجهة', key: 'clientName', width: 24 },
    { header: 'الوصف', key: 'description', width: 28 },
    { header: 'تاريخ الإصدار', key: 'issueDate', width: 14 },
    { header: 'تاريخ الاستحقاق', key: 'dueDate', width: 14 },
    { header: 'الإجمالي', key: 'total', width: 18 },
    { header: 'المدفوع', key: 'amountPaid', width: 18 },
    { header: 'المتبقي', key: 'remaining', width: 18 },
    { header: 'العملة', key: 'currency', width: 10 },
    { header: 'حالة السداد', key: 'paymentState', width: 14 },
    { header: 'الحالة التفصيلية', key: 'status', width: 18 },
    { header: 'تاريخ السداد الفعلي', key: 'paidAt', width: 16 },
  ];
  styleHeaderRow(invoiceSheet.getRow(1));

  const sortedInvoices = [...invoices].sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
  sortedInvoices.forEach(inv => {
    const comp = companyMap[inv.companyId];
    const effectiveStatus = resolveInvoiceEffectiveStatus(inv, todayStr);
    const total = Number(inv.total) || 0;
    const paid = Number(inv.amountPaid) || 0;
    const remaining = Math.max(0, roundCurrency(total - paid));
    const dir = getInvoiceDirection(inv);

    invoiceSheet.addRow({
      company: comp ? comp.name : inv.companyId,
      direction: getInvoiceDirectionLabel(dir),
      invoiceNumber: inv.invoiceNumber,
      clientName: inv.clientName || (inv.clientId ? clientMap[inv.clientId]?.name : '') || '',
      description:
        inv.description || inv.items.map(i => i.description).filter(Boolean).join('، '),
      issueDate: (inv.issueDate || '').slice(0, 10),
      dueDate: (inv.dueDate || '').slice(0, 10),
      total,
      amountPaid: paid,
      remaining,
      currency: inv.currency || FINANCE_PRIMARY_CURRENCY,
      paymentState: getInvoicePaymentStateLabel(inv, todayStr),
      status: getInvoiceStatusLabel(effectiveStatus),
      paidAt: inv.paidAt ? inv.paidAt.slice(0, 10) : '',
    });
  });

  if (sortedInvoices.length > 0) {
    const lastRow = 1 + sortedInvoices.length;
    styleDataRows(invoiceSheet, 2, lastRow, [8, 9, 10]);
    const totalRow = invoiceSheet.getRow(lastRow + 1);
    totalRow.values = [
      'الإجمالي',
      '',
      '',
      `${sortedInvoices.length} فاتورة`,
      '',
      '',
      '',
      { formula: `SUM(H2:H${lastRow})` },
      { formula: `SUM(I2:I${lastRow})` },
      { formula: `SUM(J2:J${lastRow})` },
      '',
      '',
      '',
      '',
    ];
    styleTotalsRow(totalRow, [8, 9, 10]);
  }

  // 5. Per-company transaction sheets (LUMÉRÉ, NEX AURA, ORDARK, + any extra subsidiaries)
  subsidiaries.forEach(sub => {
    const sheetName = getCompanySheetName(sub, usedSheetNames);
    const sheet = workbook.addWorksheet(sheetName, {
      views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
    });

    sheet.columns = [
      { header: 'التاريخ', key: 'date', width: 14 },
      { header: 'النوع', key: 'type', width: 16 },
      { header: 'التصنيف', key: 'category', width: 16 },
      { header: 'العنوان', key: 'title', width: 28 },
      { header: 'المبلغ', key: 'amount', width: 18 },
      { header: 'العملة', key: 'currency', width: 10 },
      { header: 'الحالة', key: 'status', width: 18 },
      { header: 'السبب', key: 'reason', width: 22 },
      { header: 'المسؤول عنه', key: 'responsiblePerson', width: 20 },
      { header: 'تاريخ الصرف الفعلي', key: 'disbursedAt', width: 16 },
      { header: 'حالة المراجعة', key: 'reviewedStatus', width: 22 },
      { header: 'العميل', key: 'client', width: 20 },
      { header: 'المشروع', key: 'project', width: 20 },
      { header: 'طريقة الدفع', key: 'paymentMethod', width: 16 },
      { header: 'ملاحظات', key: 'notes', width: 30 },
    ];
    styleHeaderRow(sheet.getRow(1));

    const companyEntries = entries
      .filter(e => e.companyId === sub.id)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    companyEntries.forEach(entry => {
      sheet.addRow({
        date: (entry.date || '').slice(0, 10),
        type: getEntryTypeLabel(entry.type),
        category: entry.category,
        title: entry.title,
        amount: Number(entry.amount) || 0,
        currency: entry.currency || FINANCE_PRIMARY_CURRENCY,
        status: getEntryStatusLabel(entry.status, entry.type),
        reason: entry.reason || '',
        responsiblePerson: entry.responsiblePerson || '',
        disbursedAt: entry.disbursedAt ? entry.disbursedAt.slice(0, 10) : '',
        reviewedStatus: entry.reviewedAt
          ? `تمت المراجعة (${entry.reviewedByName || 'المدير الأعلى'})`
          : 'بانتظار المراجعة',
        client: entry.clientId ? clientMap[entry.clientId]?.name || '' : '',
        project: entry.projectId ? projectMap[entry.projectId]?.name || '' : '',
        paymentMethod: entry.paymentMethod || '',
        notes: entry.notes || '',
      });
    });

    if (companyEntries.length > 0) {
      const lastRow = 1 + companyEntries.length;
      styleDataRows(sheet, 2, lastRow, [5]);
      const totalRow = sheet.getRow(lastRow + 1);
      totalRow.values = [
        'الإجمالي',
        '',
        '',
        `${companyEntries.length} حركة`,
        { formula: `SUM(E2:E${lastRow})` },
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ];
      styleTotalsRow(totalRow, [5]);
    }
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const filename = `lumere-finance-${todayStr}.xlsx`;
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return filename;
}

export interface ImportedFinanceEntryCandidate {
  rowNumber: number;
  sheetName: string;
  companyId: string;
  companyName: string;
  type: FinanceEntryType;
  category: string;
  title: string;
  amount: number;
  currency: string;
  date: string;
  status: FinanceEntryStatus;
  reason?: string;
  responsiblePerson?: string;
  disbursedAt?: string;
  clientId?: string;
  clientName?: string;
  projectId?: string;
  projectName?: string;
  paymentMethod?: string;
  notes?: string;
}

export interface ExcelImportError {
  sheetName: string;
  rowNumber: number;
  message: string;
}

export interface ExcelImportParseResult {
  validRows: ImportedFinanceEntryCandidate[];
  errors: ExcelImportError[];
}

function normalizeCellString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return formatLocalDate(val);
  }
  if (typeof val === 'object' && 'result' in (val as Record<string, unknown>)) {
    return normalizeCellString((val as { result?: unknown }).result);
  }
  if (typeof val === 'object' && 'text' in (val as Record<string, unknown>)) {
    return normalizeCellString((val as { text?: unknown }).text);
  }
  return String(val).trim();
}

function parseEntryTypeFromCell(raw: string): FinanceEntryType | null {
  const v = raw.trim().toLowerCase();
  if (v === 'income' || v === 'إيراد' || v === 'ايراد' || v === 'إيرادات' || v === 'ايرادات' || v === 'دخل') {
    return 'income';
  }
  if (
    v === 'operating_expense' ||
    v === 'operating' ||
    v === 'مصاريف تشغيلية' ||
    v === 'مصاريف تشغيليه' ||
    v === 'مصروف تشغيلي' ||
    v === 'تشغيلية' ||
    v === 'تشغيليه'
  ) {
    return 'operating_expense';
  }
  if (v === 'withdrawal' || v === 'withdrawals' || v === 'مسحوبات' || v === 'سحب' || v === 'مسحوب') {
    return 'withdrawal';
  }
  if (v === 'expense' || v === 'مصروف' || v === 'مصروفات' || v === 'مصاريف' || v === 'صرف') {
    return 'expense';
  }
  return null;
}

function parseEntryStatusFromCell(raw: string): FinanceEntryStatus {
  const v = raw.trim().toLowerCase();
  if (
    v === 'pending' ||
    v === 'قيد الانتظار' ||
    v === 'قيد الانتظار (لم يُصرف)' ||
    v === 'معلق' ||
    v === 'غير مسدد' ||
    v === 'غير مسددة'
  ) {
    return 'pending';
  }
  if (v === 'overdue' || v === 'متأخر' || v === 'متاخر') return 'overdue';
  if (v === 'cancelled' || v === 'ملغي' || v === 'ملغى') return 'cancelled';
  return 'paid';
}

function normalizeDateFromCell(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return formatLocalDate(raw);
  }
  const str = normalizeCellString(raw);
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return formatLocalDate(parsed);
  }
  return null;
}

export async function parseFinanceExcelImport(params: {
  file: File;
  actor: User | null | undefined;
  companies: Company[];
  clients: Client[];
  projects: Project[];
  defaultCompanyId: string;
}): Promise<ExcelImportParseResult> {
  const { file, actor, companies, clients, projects, defaultCompanyId } = params;

  if (!isSuperAdmin(actor)) {
    throw new Error('صلاحية مرفوضة: استيراد البيانات المالية متاح لمدير المجموعة الأعلى فقط.');
  }

  const excelModule = await import('exceljs');
  const ExcelJS = (excelModule as unknown as { default?: typeof ExcelJSType }).default ?? excelModule;
  const workbook = new ExcelJS.Workbook();
  const buffer = await file.arrayBuffer();
  await workbook.xlsx.load(buffer);

  const subsidiaries = companies.filter(c => c.id !== PARENT_COMPANY_ID && c.type !== 'parent');
  const summarySheetNames = new Set([
    'الملخص',
    'الإيرادات اليومية والشهرية',
    'الرواتب',
    'الفواتير',
  ]);

  const resolveCompanyBySheetName = (sheetName: string): Company | undefined => {
    const clean = sheetName.trim().toLowerCase();
    return subsidiaries.find(sub => {
      const n = sub.name.trim().toLowerCase();
      const an = (sub.arabicName || '').trim().toLowerCase();
      if (clean === n || clean === sub.id.toLowerCase() || (an && clean === an)) return true;
      if (sub.id === DEFAULT_SUBSIDIARY_ID && (clean === 'luméré' || clean === 'lumere')) return true;
      return false;
    });
  };

  const validRows: ImportedFinanceEntryCandidate[] = [];
  const errors: ExcelImportError[] = [];

  workbook.eachSheet(worksheet => {
    const sheetName = worksheet.name.trim();
    if (summarySheetNames.has(sheetName)) return;

    const matchedCompany =
      resolveCompanyBySheetName(sheetName) ||
      subsidiaries.find(c => c.id === defaultCompanyId) ||
      subsidiaries[0];

    if (!matchedCompany) return;

    const headerRow = worksheet.getRow(1);
    const colIndexByField: Record<string, number> = {};

    headerRow.eachCell((cell, colNumber) => {
      const h = normalizeCellString(cell.value).toLowerCase();
      if (h === 'التاريخ' || h === 'date') colIndexByField.date = colNumber;
      else if (h === 'النوع' || h === 'type') colIndexByField.type = colNumber;
      else if (h === 'التصنيف' || h === 'category') colIndexByField.category = colNumber;
      else if (h === 'العنوان' || h === 'title' || h === 'الوصف') colIndexByField.title = colNumber;
      else if (h === 'المبلغ' || h === 'amount') colIndexByField.amount = colNumber;
      else if (h === 'العملة' || h === 'currency') colIndexByField.currency = colNumber;
      else if (h === 'الحالة' || h === 'status') colIndexByField.status = colNumber;
      else if (h === 'السبب' || h === 'reason') colIndexByField.reason = colNumber;
      else if (h === 'المسؤول عنه' || h === 'المسؤول' || h === 'responsibleperson') {
        colIndexByField.responsiblePerson = colNumber;
      } else if (h === 'تاريخ الصرف الفعلي' || h === 'disbursedat') {
        colIndexByField.disbursedAt = colNumber;
      } else if (h === 'العميل' || h === 'client') colIndexByField.client = colNumber;
      else if (h === 'المشروع' || h === 'project') colIndexByField.project = colNumber;
      else if (h === 'طريقة الدفع' || h === 'paymentmethod' || h === 'payment method') {
        colIndexByField.paymentMethod = colNumber;
      } else if (h === 'ملاحظات' || h === 'notes') colIndexByField.notes = colNumber;
    });

    if (!colIndexByField.title || !colIndexByField.amount) {
      errors.push({
        sheetName,
        rowNumber: 1,
        message: 'لم يتم العثور على أعمدة "العنوان" و"المبلغ" المطلوبة في صف العناوين.',
      });
      return;
    }

    worksheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;

      const firstCellVal = normalizeCellString(row.getCell(1).value);
      if (firstCellVal === 'الإجمالي' || firstCellVal.toLowerCase() === 'total') return;

      const title = normalizeCellString(row.getCell(colIndexByField.title).value);
      const rawAmountVal = row.getCell(colIndexByField.amount).value;
      const amountStr = normalizeCellString(rawAmountVal);

      if (!title && !amountStr) return; // empty trailing row

      const numericAmount =
        typeof rawAmountVal === 'number'
          ? rawAmountVal
          : Number.parseFloat(amountStr.replace(/,/g, ''));

      if (!title) {
        errors.push({ sheetName, rowNumber, message: 'العنوان مطلوب.' });
        return;
      }

      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        errors.push({ sheetName, rowNumber, message: 'المبلغ يجب أن يكون رقماً أكبر من صفر.' });
        return;
      }

      const parsedDate = colIndexByField.date
        ? normalizeDateFromCell(row.getCell(colIndexByField.date).value)
        : formatLocalDate(new Date());

      if (!parsedDate) {
        errors.push({ sheetName, rowNumber, message: 'صيغة التاريخ غير صالحة (المطلوب YYYY-MM-DD).' });
        return;
      }

      const rawType = colIndexByField.type
        ? normalizeCellString(row.getCell(colIndexByField.type).value)
        : 'expense';
      const parsedType = parseEntryTypeFromCell(rawType || 'expense');
      if (!parsedType) {
        errors.push({
          sheetName,
          rowNumber,
          message: 'النوع يجب أن يكون "إيرادات" أو "مصروفات" أو "مصاريف تشغيلية" أو "مسحوبات".',
        });
        return;
      }

      const category =
        (colIndexByField.category ? normalizeCellString(row.getCell(colIndexByField.category).value) : '') ||
        'أخرى';
      const currency = FINANCE_PRIMARY_CURRENCY;
      const status = colIndexByField.status
        ? parseEntryStatusFromCell(normalizeCellString(row.getCell(colIndexByField.status).value))
        : 'paid';

      const reason = colIndexByField.reason
        ? normalizeCellString(row.getCell(colIndexByField.reason).value)
        : '';
      const responsiblePerson = colIndexByField.responsiblePerson
        ? normalizeCellString(row.getCell(colIndexByField.responsiblePerson).value)
        : '';
      const rawDisbursed = colIndexByField.disbursedAt
        ? normalizeDateFromCell(row.getCell(colIndexByField.disbursedAt).value)
        : null;

      const rawClientName = colIndexByField.client
        ? normalizeCellString(row.getCell(colIndexByField.client).value)
        : '';
      const matchedClient = rawClientName
        ? clients.find(
            c =>
              c.companyId === matchedCompany.id &&
              c.name.trim().toLowerCase() === rawClientName.toLowerCase()
          )
        : undefined;

      const rawProjectName = colIndexByField.project
        ? normalizeCellString(row.getCell(colIndexByField.project).value)
        : '';
      const matchedProject = rawProjectName
        ? projects.find(
            p =>
              p.companyId === matchedCompany.id &&
              p.name.trim().toLowerCase() === rawProjectName.toLowerCase()
          )
        : undefined;

      const paymentMethod = colIndexByField.paymentMethod
        ? normalizeCellString(row.getCell(colIndexByField.paymentMethod).value)
        : '';
      const notes = colIndexByField.notes
        ? normalizeCellString(row.getCell(colIndexByField.notes).value)
        : '';

      validRows.push({
        rowNumber,
        sheetName,
        companyId: matchedCompany.id,
        companyName: matchedCompany.name,
        type: parsedType,
        category,
        title,
        amount: roundCurrency(numericAmount),
        currency,
        date: parsedDate,
        status,
        reason: reason || undefined,
        responsiblePerson: responsiblePerson || undefined,
        disbursedAt: status === 'paid' && rawDisbursed ? rawDisbursed : undefined,
        clientId: matchedClient?.id,
        clientName: matchedClient?.name,
        projectId: matchedProject?.id,
        projectName: matchedProject?.name,
        paymentMethod: paymentMethod || undefined,
        notes: notes || undefined,
      });
    });
  });

  return { validRows, errors };
}

export async function exportEmployeeFinanceToExcel(params: {
  actor: User | null | undefined;
  employee: User;
  salaryProfile?: import('../types').FinanceSalaryProfile | null;
  salaries: FinanceSalary[];
  entries: FinanceEntry[];
  companyName?: string;
  month?: string;
  year?: string;
}): Promise<string> {
  if (!isSuperAdmin(params.actor)) {
    throw new Error('صلاحية مرفوضة: التصدير المالي للموظفين متاح لمدير المجموعة الأعلى فقط.');
  }

  const ExcelJSModule = await import('exceljs');
  const ExcelJS = (ExcelJSModule.default ?? ExcelJSModule) as typeof import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Luméré ERP';
  workbook.created = new Date();

  const report = computeEmployeeFinanceReport({
    employee: params.employee,
    salaryProfile: params.salaryProfile,
    salaries: params.salaries,
    entries: params.entries,
    month: params.month,
    year: params.year,
  });

  const employeeName = params.employee.displayName || params.employee.fullName || params.employee.email;
  const periodLabel = params.month
    ? `شهر ${params.month}`
    : params.year
      ? `سنة ${params.year}`
      : 'كافة الفترات';

  // Sheet 1: Summary
  const summarySheet = workbook.addWorksheet('الملخص المالي', {
    views: [{ rightToLeft: true }],
  });
  summarySheet.columns = [
    { key: 'metric', width: 34 },
    { key: 'value', width: 24 },
  ];
  const titleRow = summarySheet.addRow([`التقرير المالي للموظف: ${employeeName}`, periodLabel]);
  titleRow.font = { bold: true, size: 13, color: { argb: 'FF065F46' } };
  summarySheet.addRow(['الشركة / القسم', `${params.companyName || params.employee.companyId || ''} • ${params.employee.department || 'عام'}`]);
  summarySheet.addRow([]);
  const sumHdr = summarySheet.addRow(['البند المالي', 'القيمة']);
  styleHeaderRow(sumHdr, 'FF065F46');

  const summaryRows: Array<[string, number | string, boolean]> = [
    ['الراتب الثابت الأساسي المسجل', report.fixedBaseSalary, true],
    ['إجمالي الرواتب الأساسية (للفترة)', report.totalBaseSalaries, true],
    ['إجمالي البونص والمكافآت', report.totalBonuses, true],
    ['إجمالي الخصومات', report.totalDeductions, true],
    ['صافي الرواتب المستحقة (الأساسي + البونص - الخصومات)', report.totalNetSalaries, true],
    ['الرواتب المصروفة فعلياً', report.paidNetSalaries, true],
    ['الرواتب قيد الانتظار', report.pendingNetSalaries, true],
    ['إجمالي السحوبات المنصرفة فعلياً', report.totalPaidWithdrawals, true],
    ['إجمالي السحوبات قيد الانتظار', report.totalPendingWithdrawals, true],
    ['الصافي بعد خصم السحوبات المنصرفة', report.netAfterPaidWithdrawals, true],
    ['إجمالي المنصرف النقدي للموظف (رواتب + سحوبات منصرفة)', report.totalDisbursedToEmployee, true],
  ];
  const sumStart = summarySheet.rowCount + 1;
  for (const [label, val] of summaryRows) {
    summarySheet.addRow([label, val]);
  }
  styleDataRows(summarySheet, sumStart, summarySheet.rowCount, [2]);

  // Sheet 2: Salaries, Bonuses & Deductions
  const salSheet = workbook.addWorksheet('الرواتب والبونص والخصومات', {
    views: [{ rightToLeft: true }],
  });
  salSheet.columns = [
    { key: 'month', width: 14 },
    { key: 'base', width: 16 },
    { key: 'bonus', width: 16 },
    { key: 'deductions', width: 16 },
    { key: 'net', width: 16 },
    { key: 'status', width: 16 },
    { key: 'paidAt', width: 16 },
    { key: 'notes', width: 34 },
  ];
  const salHdr = salSheet.addRow([
    'الشهر',
    'الراتب الأساسي',
    'البونص والمكافآت',
    'الخصومات',
    'صافي الراتب',
    'الحالة',
    'تاريخ الصرف',
    'الملاحظات',
  ]);
  styleHeaderRow(salHdr, 'FF15803D');
  const salStart = salSheet.rowCount + 1;
  for (const s of report.salaryRows) {
    salSheet.addRow([
      s.month,
      s.baseSalary,
      s.bonus,
      s.deductions,
      s.netSalary,
      getSalaryStatusLabel(s.status),
      s.paidAt ? s.paidAt.slice(0, 10) : '',
      s.notes || '',
    ]);
  }
  if (report.salaryRows.length > 0) {
    styleDataRows(salSheet, salStart, salSheet.rowCount, [2, 3, 4, 5]);
    const salTotal = salSheet.addRow([
      'الإجمالي',
      report.totalBaseSalaries,
      report.totalBonuses,
      report.totalDeductions,
      report.totalNetSalaries,
      '',
      '',
      `${report.salariesCount} سجل`,
    ]);
    styleTotalsRow(salTotal, [2, 3, 4, 5]);
  }

  // Sheet 3: Withdrawals
  const wdSheet = workbook.addWorksheet('السحوبات', {
    views: [{ rightToLeft: true }],
  });
  wdSheet.columns = [
    { key: 'date', width: 14 },
    { key: 'title', width: 28 },
    { key: 'reason', width: 24 },
    { key: 'amount', width: 16 },
    { key: 'status', width: 20 },
    { key: 'disbursedAt', width: 16 },
    { key: 'paymentMethod', width: 18 },
    { key: 'notes', width: 32 },
  ];
  const wdHdr = wdSheet.addRow([
    'تاريخ الطلب',
    'البيان',
    'السبب',
    'المبلغ',
    'حالة الصرف',
    'تاريخ الصرف الفعلي',
    'طريقة الدفع',
    'ملاحظات',
  ]);
  styleHeaderRow(wdHdr, 'FF7C3AED');
  const wdStart = wdSheet.rowCount + 1;
  for (const w of report.withdrawalRows) {
    wdSheet.addRow([
      (w.date || '').slice(0, 10),
      w.title,
      w.reason || w.category || '',
      w.amount,
      getEntryStatusLabel(w.status, 'withdrawal'),
      w.disbursedAt ? w.disbursedAt.slice(0, 10) : '',
      w.paymentMethod || '',
      w.notes || '',
    ]);
  }
  if (report.withdrawalRows.length > 0) {
    styleDataRows(wdSheet, wdStart, wdSheet.rowCount, [4]);
    const wdTotal = wdSheet.addRow([
      'الإجمالي',
      `منصرف: ${report.paidWithdrawalsCount} · معلق: ${report.pendingWithdrawalsCount}`,
      '',
      report.totalWithdrawalsRequested,
      '',
      '',
      '',
      '',
    ]);
    styleTotalsRow(wdTotal, [4]);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const slugName = employeeName
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'employee';
  const filename = `Lumere-Employee-Finance-${slugName}-${formatLocalDate(new Date())}.xlsx`;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);

  return filename;
}
