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
  computeEntriesSummary,
  getEntryStatusLabel,
  getEntryTypeLabel,
  getInvoiceStatusLabel,
  getSalaryStatusLabel,
  resolveInvoiceEffectiveStatus,
  roundCurrency,
  sanitizeExcelSheetName,
} from './finance';

const MONEY_NUM_FMT = '#,##0.00';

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

  const usedSheetNames = new Set<string>(['الملخص', 'الرواتب', 'الفواتير']);

  // 1. Sheet: الملخص (Summary)
  const summarySheet = workbook.addWorksheet('الملخص', {
    views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
  });
  summarySheet.columns = [
    { header: 'الشركة', key: 'company', width: 26 },
    { header: 'إجمالي الإيرادات', key: 'income', width: 20 },
    { header: 'المصروفات', key: 'generalExpense', width: 20 },
    { header: 'المصاريف التشغيلية', key: 'operatingExpense', width: 20 },
    { header: 'المسحوبات', key: 'withdrawals', width: 20 },
    { header: 'صافي الرصيد', key: 'net', width: 20 },
    { header: 'إجمالي الرواتب', key: 'salaries', width: 20 },
    { header: 'إجمالي الفواتير', key: 'invoicesTotal', width: 20 },
    { header: 'المحصل من الفواتير', key: 'invoicesPaid', width: 20 },
    { header: 'المتبقي من الفواتير', key: 'invoicesRemaining', width: 20 },
  ];
  styleHeaderRow(summarySheet.getRow(1));

  subsidiaries.forEach(sub => {
    const subEntries = entries.filter(e => e.companyId === sub.id);
    const subSummary = computeEntriesSummary(subEntries);
    const subSalaries = salaries
      .filter(s => s.companyId === sub.id)
      .reduce((acc, s) => acc + (Number(s.netSalary) || 0), 0);
    const subInvoices = invoices.filter(
      inv => inv.companyId === sub.id && resolveInvoiceEffectiveStatus(inv, todayStr) !== 'cancelled'
    );
    const invTotal = subInvoices.reduce((acc, inv) => acc + (Number(inv.total) || 0), 0);
    const invPaid = subInvoices.reduce((acc, inv) => acc + (Number(inv.amountPaid) || 0), 0);
    const invRemaining = Math.max(0, roundCurrency(invTotal - invPaid));

    summarySheet.addRow({
      company: sub.arabicName ? `${sub.name} — ${sub.arabicName}` : sub.name,
      income: subSummary.totalIncome,
      generalExpense: subSummary.totalGeneralExpense,
      operatingExpense: subSummary.totalOperatingExpense,
      withdrawals: subSummary.totalWithdrawals,
      net: subSummary.netBalance,
      salaries: roundCurrency(subSalaries),
      invoicesTotal: roundCurrency(invTotal),
      invoicesPaid: roundCurrency(invPaid),
      invoicesRemaining: invRemaining,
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

  // 2. Sheet: الرواتب (Salaries)
  const salarySheet = workbook.addWorksheet('الرواتب', {
    views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
  });
  salarySheet.columns = [
    { header: 'الشركة', key: 'company', width: 20 },
    { header: 'الشهر', key: 'month', width: 12 },
    { header: 'الموظف', key: 'employeeName', width: 24 },
    { header: 'الراتب الأساسي', key: 'baseSalary', width: 16 },
    { header: 'المكافآت', key: 'bonus', width: 14 },
    { header: 'الخصومات', key: 'deductions', width: 14 },
    { header: 'صافي الراتب', key: 'netSalary', width: 16 },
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
      currency: s.currency || 'EGP',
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

  // 3. Sheet: الفواتير (Invoices)
  const invoiceSheet = workbook.addWorksheet('الفواتير', {
    views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
  });
  invoiceSheet.columns = [
    { header: 'الشركة', key: 'company', width: 18 },
    { header: 'رقم الفاتورة', key: 'invoiceNumber', width: 18 },
    { header: 'العميل', key: 'clientName', width: 24 },
    { header: 'تاريخ الإصدار', key: 'issueDate', width: 14 },
    { header: 'تاريخ الاستحقاق', key: 'dueDate', width: 14 },
    { header: 'المجموع الفرعي', key: 'subtotal', width: 16 },
    { header: 'الضريبة %', key: 'taxPercent', width: 12 },
    { header: 'الإجمالي', key: 'total', width: 16 },
    { header: 'المدفوع', key: 'amountPaid', width: 16 },
    { header: 'المتبقي', key: 'remaining', width: 16 },
    { header: 'العملة', key: 'currency', width: 10 },
    { header: 'الحالة', key: 'status', width: 16 },
  ];
  styleHeaderRow(invoiceSheet.getRow(1));

  const sortedInvoices = [...invoices].sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
  sortedInvoices.forEach(inv => {
    const comp = companyMap[inv.companyId];
    const effectiveStatus = resolveInvoiceEffectiveStatus(inv, todayStr);
    const total = Number(inv.total) || 0;
    const paid = Number(inv.amountPaid) || 0;
    const remaining = Math.max(0, roundCurrency(total - paid));

    invoiceSheet.addRow({
      company: comp ? comp.name : inv.companyId,
      invoiceNumber: inv.invoiceNumber,
      clientName: inv.clientName || clientMap[inv.clientId]?.name || '',
      issueDate: (inv.issueDate || '').slice(0, 10),
      dueDate: (inv.dueDate || '').slice(0, 10),
      subtotal: Number(inv.subtotal) || 0,
      taxPercent: Number(inv.taxPercent) || 0,
      total,
      amountPaid: paid,
      remaining,
      currency: inv.currency || 'EGP',
      status: getInvoiceStatusLabel(effectiveStatus),
    });
  });

  if (sortedInvoices.length > 0) {
    const lastRow = 1 + sortedInvoices.length;
    styleDataRows(invoiceSheet, 2, lastRow, [6, 8, 9, 10]);
    const totalRow = invoiceSheet.getRow(lastRow + 1);
    totalRow.values = [
      'الإجمالي',
      '',
      `${sortedInvoices.length} فاتورة`,
      '',
      '',
      { formula: `SUM(F2:F${lastRow})` },
      '',
      { formula: `SUM(H2:H${lastRow})` },
      { formula: `SUM(I2:I${lastRow})` },
      { formula: `SUM(J2:J${lastRow})` },
      '',
      '',
    ];
    styleTotalsRow(totalRow, [6, 8, 9, 10]);
  }

  // 4. Per-company transaction sheets (LUMÉRÉ, NEX AURA, ORDARK, + any extra subsidiaries)
  subsidiaries.forEach(sub => {
    const sheetName = getCompanySheetName(sub, usedSheetNames);
    const sheet = workbook.addWorksheet(sheetName, {
      views: [{ state: 'frozen', ySplit: 1, rightToLeft: true }],
    });

    sheet.columns = [
      { header: 'التاريخ', key: 'date', width: 14 },
      { header: 'النوع', key: 'type', width: 12 },
      { header: 'التصنيف', key: 'category', width: 16 },
      { header: 'العنوان', key: 'title', width: 28 },
      { header: 'المبلغ', key: 'amount', width: 16 },
      { header: 'العملة', key: 'currency', width: 10 },
      { header: 'الحالة', key: 'status', width: 14 },
      { header: 'العميل', key: 'client', width: 22 },
      { header: 'المشروع', key: 'project', width: 22 },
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
        currency: entry.currency || 'EGP',
        status: getEntryStatusLabel(entry.status),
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
  if (v === 'pending' || v === 'قيد الانتظار' || v === 'معلق') return 'pending';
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
  const summarySheetNames = new Set(['الملخص', 'الرواتب', 'الفواتير']);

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
      else if (h === 'العميل' || h === 'client') colIndexByField.client = colNumber;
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
      const currency =
        (colIndexByField.currency ? normalizeCellString(row.getCell(colIndexByField.currency).value) : '') ||
        'EGP';
      const status = colIndexByField.status
        ? parseEntryStatusFromCell(normalizeCellString(row.getCell(colIndexByField.status).value))
        : 'paid';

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
