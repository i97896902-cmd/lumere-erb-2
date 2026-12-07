import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEntriesSummary,
  computeFinanceOverview,
  computeInvoiceTotals,
  computeSalaryNet,
  filterFinanceEntries,
  getEntryTypeLabel,
  resolveInvoiceEffectiveStatus,
  sanitizeExcelSheetName,
  suggestNextInvoiceNumber,
} from '../../src/utils/finance';
import type { FinanceEntry, FinanceInvoice, FinanceSalary } from '../../src/types';

test('computeSalaryNet computes base + bonus - deductions and clamps at zero', () => {
  assert.equal(computeSalaryNet(10000, 1500, 500), 11000);
  assert.equal(computeSalaryNet(5000, 0, 7000), 0);
  assert.equal(computeSalaryNet(8500.55, 250.25, 100.1), 8650.7);
});

test('computeInvoiceTotals computes subtotal, taxAmount, and total accurately', () => {
  const result = computeInvoiceTotals(
    [
      { description: 'تصميم موقع', quantity: 2, unitPrice: 5000 },
      { description: 'استضافة سنوية', quantity: 1, unitPrice: 1500 },
    ],
    14
  );
  assert.equal(result.subtotal, 11500);
  assert.equal(result.taxAmount, 1610);
  assert.equal(result.total, 13110);
});

test('suggestNextInvoiceNumber increments per-company sequence cleanly', () => {
  const invoices: Pick<FinanceInvoice, 'companyId' | 'invoiceNumber'>[] = [
    { companyId: 'lumere', invoiceNumber: 'INV-2026-001' },
    { companyId: 'lumere', invoiceNumber: 'INV-2026-004' },
    { companyId: 'nex-aura', invoiceNumber: 'INV-2026-012' },
  ];
  assert.equal(suggestNextInvoiceNumber(invoices, 'lumere', 2026), 'INV-2026-005');
  assert.equal(suggestNextInvoiceNumber(invoices, 'nex-aura', 2026), 'INV-2026-013');
  assert.equal(suggestNextInvoiceNumber(invoices, 'ordark', 2026), 'INV-2026-001');
});

test('resolveInvoiceEffectiveStatus detects overdue sent/partial invoices without touching paid or cancelled', () => {
  assert.equal(
    resolveInvoiceEffectiveStatus(
      { status: 'sent', dueDate: '2026-01-10', amountPaid: 0, total: 1000 },
      '2026-02-01'
    ),
    'overdue'
  );
  assert.equal(
    resolveInvoiceEffectiveStatus(
      { status: 'partial', dueDate: '2026-01-10', amountPaid: 500, total: 1000 },
      '2026-02-01'
    ),
    'overdue'
  );
  assert.equal(
    resolveInvoiceEffectiveStatus(
      { status: 'paid', dueDate: '2026-01-10', amountPaid: 1000, total: 1000 },
      '2026-02-01'
    ),
    'paid'
  );
  assert.equal(
    resolveInvoiceEffectiveStatus(
      { status: 'cancelled', dueDate: '2026-01-10', amountPaid: 0, total: 1000 },
      '2026-02-01'
    ),
    'cancelled'
  );
});

test('computeEntriesSummary and filterFinanceEntries calculate income, general/operating expenses, and withdrawals accurately', () => {
  const entries: FinanceEntry[] = [
    {
      id: 'e1',
      companyId: 'lumere',
      type: 'income',
      category: 'عملاء',
      title: 'دفعة حملة إعلانية',
      amount: 20000,
      currency: 'EGP',
      date: '2026-03-05',
      status: 'paid',
      createdBy: 'sa',
      createdAt: '2026-03-05T00:00:00Z',
      updatedAt: '2026-03-05T00:00:00Z',
    },
    {
      id: 'e2',
      companyId: 'lumere',
      type: 'expense',
      category: 'إيجار',
      title: 'إيجار المكتب',
      amount: 5000,
      currency: 'EGP',
      date: '2026-03-10',
      status: 'pending',
      createdBy: 'sa',
      createdAt: '2026-03-10T00:00:00Z',
      updatedAt: '2026-03-10T00:00:00Z',
    },
    {
      id: 'e2b',
      companyId: 'lumere',
      type: 'operating_expense',
      category: 'تشغيل ومرافق',
      title: 'فواتير كهرباء وإنترنت',
      amount: 2500,
      currency: 'EGP',
      date: '2026-03-12',
      status: 'paid',
      createdBy: 'sa',
      createdAt: '2026-03-12T00:00:00Z',
      updatedAt: '2026-03-12T00:00:00Z',
    },
    {
      id: 'e2c',
      companyId: 'lumere',
      type: 'withdrawal',
      category: 'مسحوبات شخصية',
      title: 'مسحوبات الشركاء',
      amount: 3000,
      currency: 'EGP',
      date: '2026-03-15',
      status: 'paid',
      createdBy: 'sa',
      createdAt: '2026-03-15T00:00:00Z',
      updatedAt: '2026-03-15T00:00:00Z',
    },
    {
      id: 'e3',
      companyId: 'nex-aura',
      type: 'expense',
      category: 'معدات',
      title: 'حركة ملغاة',
      amount: 99999,
      currency: 'EGP',
      date: '2026-03-11',
      status: 'cancelled',
      createdBy: 'sa',
      createdAt: '2026-03-11T00:00:00Z',
      updatedAt: '2026-03-11T00:00:00Z',
    },
  ];

  const summary = computeEntriesSummary(entries);
  assert.equal(summary.totalIncome, 20000);
  assert.equal(summary.totalGeneralExpense, 5000);
  assert.equal(summary.totalOperatingExpense, 2500);
  assert.equal(summary.totalExpense, 7500);
  assert.equal(summary.totalWithdrawals, 3000);
  assert.equal(summary.operatingNet, 12500);
  assert.equal(summary.netBalance, 9500);
  assert.equal(summary.pendingAmount, 5000);

  const lumereMarch = filterFinanceEntries(entries, {
    companyId: 'lumere',
    month: '2026-03',
    search: 'حملة',
  });
  assert.deepEqual(
    lumereMarch.map(e => e.id),
    ['e1']
  );

  assert.deepEqual(
    filterFinanceEntries(entries, { type: 'operating_expense' }).map(e => e.id),
    ['e2b']
  );
  assert.deepEqual(
    filterFinanceEntries(entries, { type: 'withdrawal' }).map(e => e.id),
    ['e2c']
  );

  assert.equal(getEntryTypeLabel('income'), 'إيرادات');
  assert.equal(getEntryTypeLabel('expense'), 'مصروفات');
  assert.equal(getEntryTypeLabel('operating_expense'), 'مصاريف تشغيلية');
  assert.equal(getEntryTypeLabel('withdrawal'), 'مسحوبات');

  const salaries: FinanceSalary[] = [
    {
      id: 's1',
      companyId: 'lumere',
      employeeId: 'u1',
      employeeName: 'أحمد',
      month: '2026-03',
      baseSalary: 8000,
      bonus: 1000,
      deductions: 0,
      netSalary: 9000,
      currency: 'EGP',
      status: 'paid',
      createdBy: 'sa',
      createdAt: '2026-03-01T00:00:00Z',
      updatedAt: '2026-03-01T00:00:00Z',
    },
  ];

  const invoices: FinanceInvoice[] = [
    {
      id: 'i1',
      companyId: 'lumere',
      invoiceNumber: 'INV-2026-001',
      clientId: 'c1',
      clientName: 'شركة أ',
      issueDate: '2026-02-01',
      dueDate: '2026-02-15',
      items: [{ description: 'تصميم', quantity: 1, unitPrice: 12000 }],
      subtotal: 12000,
      taxPercent: 0,
      total: 12000,
      amountPaid: 4000,
      currency: 'EGP',
      status: 'partial',
      createdBy: 'sa',
      createdAt: '2026-02-01T00:00:00Z',
      updatedAt: '2026-02-01T00:00:00Z',
    },
  ];

  const overview = computeFinanceOverview({
    entries,
    salaries,
    invoices,
    todayStr: '2026-03-20',
  });
  assert.equal(overview.totalGeneralExpense, 5000);
  assert.equal(overview.totalOperatingExpense, 2500);
  assert.equal(overview.totalWithdrawals, 3000);
  assert.equal(overview.netBalance, 9500);
  assert.equal(overview.totalPayroll, 9000);
  assert.equal(overview.paidPayroll, 9000);
  assert.equal(overview.unpaidInvoicesAmount, 8000);
  assert.equal(overview.overdueInvoicesCount, 1);
});

test('sanitizeExcelSheetName strips invalid Excel characters and caps at 31 chars', () => {
  const sanitized = sanitizeExcelSheetName('LUMERE: [Group] / Very Long Subsidiary Name Here');
  assert.ok(sanitized.length <= 31);
  assert.equal(/[\\/*?:[\]]/.test(sanitized), false);
});
