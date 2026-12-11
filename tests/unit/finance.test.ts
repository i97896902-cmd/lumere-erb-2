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
  monthKeyOf,
  dayKeyOf,
  computeFinanceSummary,
  computeUnifiedFinanceSummary,
  computeFinanceReportByDay,
  computeFinanceReportByMonth,
  computeFinanceReportByCompany,
  invoiceDeadline,
} from '../../src/utils/finance';
import type {
  FinanceEntry,
  FinanceInvoice,
  FinanceSalary,
  DailyRevenue,
  OperatingExpense,
  FinanceExpense,
  InvoiceRecord,
} from '../../src/types';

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
  assert.equal(summary.totalGeneralExpense, 0);
  assert.equal(summary.pendingGeneralExpense, 5000);
  assert.equal(summary.totalOperatingExpense, 2500);
  assert.equal(summary.totalExpense, 2500);
  assert.equal(summary.totalWithdrawals, 3000);
  assert.equal(summary.operatingNet, 17500);
  assert.equal(summary.netBalance, 14500);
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
  assert.equal(overview.totalIncome, 24000);
  assert.equal(overview.totalGeneralExpense, 9000);
  assert.equal(overview.totalOperatingExpense, 2500);
  assert.equal(overview.totalWithdrawals, 3000);
  assert.equal(overview.netBalance, 9500);
  assert.equal(overview.totalPayroll, 9000);
  assert.equal(overview.paidPayroll, 9000);
  assert.equal(overview.unpaidInvoicesAmount, 8000);
  assert.equal(overview.overdueInvoicesCount, 1);
});

test('daily revenues sum automatically into monthly revenue and link monthly salaries without double counting', async () => {
  const { computeDailyFinanceSeries, computeMonthlyFinanceReport } = await import('../../src/utils/finance');
  const entries: FinanceEntry[] = [
    {
      id: 'inc-1',
      companyId: 'lumere',
      type: 'income',
      category: 'عملاء',
      title: 'إيراد يوم 5',
      amount: 10000,
      currency: 'EGP',
      date: '2026-04-05',
      status: 'paid',
      createdBy: 'sa',
      createdAt: '2026-04-05T00:00:00Z',
      updatedAt: '2026-04-05T00:00:00Z',
    },
    {
      id: 'inc-2',
      companyId: 'lumere',
      type: 'income',
      category: 'مشاريع',
      title: 'إيراد يوم 12',
      amount: 15000,
      currency: 'EGP',
      date: '2026-04-12',
      status: 'paid',
      createdBy: 'sa',
      createdAt: '2026-04-12T00:00:00Z',
      updatedAt: '2026-04-12T00:00:00Z',
    },
    {
      id: 'op-1',
      companyId: 'lumere',
      type: 'operating_expense',
      category: 'تشغيل ومرافق',
      title: 'كهرباء',
      amount: 2000,
      currency: 'EGP',
      date: '2026-04-12',
      status: 'paid',
      createdBy: 'sa',
      createdAt: '2026-04-12T00:00:00Z',
      updatedAt: '2026-04-12T00:00:00Z',
    },
    {
      id: 'sal-entry-1',
      companyId: 'lumere',
      type: 'expense',
      category: 'رواتب',
      title: 'راتب موظف 1',
      amount: 5000,
      currency: 'EGP',
      date: '2026-04-28',
      status: 'paid',
      sourceType: 'salary',
      sourceId: 'sal-1',
      createdBy: 'sa',
      createdAt: '2026-04-28T00:00:00Z',
      updatedAt: '2026-04-28T00:00:00Z',
    },
  ];

  const salaries: FinanceSalary[] = [
    {
      id: 'sal-1',
      companyId: 'lumere',
      employeeId: 'u1',
      employeeName: 'موظف 1',
      month: '2026-04',
      baseSalary: 5000,
      bonus: 0,
      deductions: 0,
      netSalary: 5000,
      currency: 'EGP',
      status: 'paid',
      paidAt: '2026-04-28',
      createdBy: 'sa',
      createdAt: '2026-04-01T00:00:00Z',
      updatedAt: '2026-04-28T00:00:00Z',
    },
    {
      id: 'sal-2',
      companyId: 'lumere',
      employeeId: 'u2',
      employeeName: 'موظف 2',
      month: '2026-04',
      baseSalary: 4000,
      bonus: 0,
      deductions: 0,
      netSalary: 4000,
      currency: 'EGP',
      status: 'pending',
      createdBy: 'sa',
      createdAt: '2026-04-01T00:00:00Z',
      updatedAt: '2026-04-01T00:00:00Z',
    },
  ];

  const daily = computeDailyFinanceSeries({
    entries,
    salaries,
    invoices: [],
    month: '2026-04',
    companyId: 'lumere',
  });
  const monthly = computeMonthlyFinanceReport({
    entries,
    salaries,
    invoices: [],
    month: '2026-04',
    companyId: 'lumere',
  });

  const sumDailyIncome = daily.reduce((sum, r) => sum + r.income, 0);
  assert.equal(sumDailyIncome, 25000);
  assert.equal(monthly.monthlyIncome, sumDailyIncome);
  assert.equal(monthly.monthlyOperatingExpense, 2000);
  assert.equal(monthly.monthlySalariesPaid, 5000); // sal-1 not double-counted
  assert.equal(monthly.monthlySalariesPending, 4000);
  assert.equal(monthly.monthlySalariesTotal, 9000);
  assert.equal(monthly.monthlyActualNetBalance, 18000);
  assert.equal(monthly.monthlyNetAfterPendingSalaries, 14000);
});

test('withdrawals affect netBalance ONLY on actual disbursement (status paid)', () => {
  const baseIncome: FinanceEntry = {
    id: 'w-inc',
    companyId: 'lumere',
    type: 'income',
    category: 'عملاء',
    title: 'إيراد',
    amount: 10000,
    currency: 'EGP',
    date: '2026-05-01',
    status: 'paid',
    createdBy: 'sa',
    createdAt: '2026-05-01T00:00:00Z',
    updatedAt: '2026-05-01T00:00:00Z',
  };
  const pendingWithdrawal: FinanceEntry = {
    id: 'w-1',
    companyId: 'lumere',
    type: 'withdrawal',
    category: 'مسحوبات شخصية',
    title: 'سحب معلق',
    reason: 'سلفة إدارة',
    responsiblePerson: 'أحمد',
    amount: 3500,
    currency: 'EGP',
    date: '2026-05-02',
    status: 'pending',
    createdBy: 'sa',
    createdAt: '2026-05-02T00:00:00Z',
    updatedAt: '2026-05-02T00:00:00Z',
  };

  const beforePay = computeEntriesSummary([baseIncome, pendingWithdrawal]);
  assert.equal(beforePay.totalWithdrawals, 0);
  assert.equal(beforePay.pendingWithdrawals, 3500);
  assert.equal(beforePay.netBalance, 10000);

  const afterPay = computeEntriesSummary([
    baseIncome,
    { ...pendingWithdrawal, status: 'paid', disbursedAt: '2026-05-03' },
  ]);
  assert.equal(afterPay.totalWithdrawals, 3500);
  assert.equal(afterPay.pendingWithdrawals, 0);
  assert.equal(afterPay.netBalance, 6500);
});

test('outgoing and incoming invoices track paid vs unpaid independently and update operating expenses', async () => {
  const { getInvoicePaymentStateLabel, isInvoiceSettled } = await import('../../src/utils/finance');
  const invoices: FinanceInvoice[] = [
    {
      id: 'out-1',
      companyId: 'lumere',
      direction: 'outgoing',
      invoiceNumber: 'INV-2026-001',
      clientId: 'c1',
      clientName: 'عميل 1',
      description: 'تصميم هوية',
      issueDate: '2026-05-01',
      dueDate: '2026-05-15',
      items: [{ description: 'تصميم هوية', quantity: 1, unitPrice: 10000 }],
      subtotal: 10000,
      taxPercent: 0,
      total: 10000,
      amountPaid: 10000,
      paidAt: '2026-05-02',
      currency: 'EGP',
      status: 'paid',
      createdBy: 'sa',
      createdAt: '2026-05-01T00:00:00Z',
      updatedAt: '2026-05-02T00:00:00Z',
    },
    {
      id: 'in-1',
      companyId: 'lumere',
      direction: 'incoming',
      invoiceNumber: 'BILL-2026-001',
      clientName: 'مورد سحابي',
      description: 'فاتورة خوادم',
      issueDate: '2026-05-02',
      dueDate: '2026-05-20',
      items: [{ description: 'خوادم', quantity: 1, unitPrice: 3000 }],
      subtotal: 3000,
      taxPercent: 0,
      total: 3000,
      amountPaid: 3000,
      paidAt: '2026-05-03',
      currency: 'EGP',
      status: 'paid',
      createdBy: 'sa',
      createdAt: '2026-05-02T00:00:00Z',
      updatedAt: '2026-05-03T00:00:00Z',
    },
    {
      id: 'in-2',
      companyId: 'lumere',
      direction: 'incoming',
      invoiceNumber: 'BILL-2026-002',
      clientName: 'شركة طباعة',
      description: 'مطبوعات',
      issueDate: '2026-05-05',
      dueDate: '2026-05-25',
      items: [{ description: 'مطبوعات', quantity: 1, unitPrice: 2000 }],
      subtotal: 2000,
      taxPercent: 0,
      total: 2000,
      amountPaid: 0,
      currency: 'EGP',
      status: 'sent',
      createdBy: 'sa',
      createdAt: '2026-05-05T00:00:00Z',
      updatedAt: '2026-05-05T00:00:00Z',
    },
  ];

  assert.equal(suggestNextInvoiceNumber(invoices, 'lumere', 2026, 'incoming'), 'BILL-2026-003');
  assert.equal(isInvoiceSettled(invoices[0], '2026-05-10'), true);
  assert.equal(getInvoicePaymentStateLabel(invoices[0], '2026-05-10'), 'مسددة');
  assert.equal(getInvoicePaymentStateLabel(invoices[2], '2026-05-10'), 'غير مسددة');

  const overview = computeFinanceOverview({
    entries: [],
    salaries: [],
    invoices,
    todayStr: '2026-05-10',
  });
  assert.equal(overview.totalIncome, 10000);
  assert.equal(overview.totalOperatingExpense, 3000);
  assert.equal(overview.netBalance, 7000);
  assert.equal(overview.outgoingCollectedAmount, 10000);
  assert.equal(overview.incomingPaidAmount, 3000);
  assert.equal(overview.incomingUnpaidAmount, 2000);
});

test('sanitizeExcelSheetName strips invalid Excel characters and caps at 31 chars', () => {
  const sanitized = sanitizeExcelSheetName('LUMERE: [Group] / Very Long Subsidiary Name Here');
  assert.ok(sanitized.length <= 31);
  assert.equal(/[\\/*?:[\]]/.test(sanitized), false);
});

test('new finance summary accumulates Cairo days and deducts monthly streams without clamping net', () => {
  const revenues: DailyRevenue[] = [
    { id: 'r1', companyId: 'lumere', date: '2026-03-31', amount: 25000, currency: 'EGP', createdBy: 'sa', createdAt: '2026-04-01T00:00:00Z', updatedAt: '2026-04-01T00:00:00Z' },
    { id: 'r2', companyId: 'lumere', date: '2026-03-30', amount: 10000, currency: 'EGP', createdBy: 'sa', createdAt: '2026-03-30T00:00:00Z', updatedAt: '2026-03-30T00:00:00Z' },
  ];
  const operating: OperatingExpense[] = [
    { id: 'o1', companyId: 'lumere', label: 'إيجار', amount: 8000, cadence: 'monthly', activeFrom: '2026-01', activeTo: '2026-12', createdBy: 'sa', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
    { id: 'o2', companyId: 'lumere', label: 'غير نشط', amount: 5000, cadence: 'monthly', activeFrom: '2026-04', createdBy: 'sa', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
  ];
  const expenses: FinanceExpense[] = [
    { id: 'e1', companyId: 'lumere', category: 'صيانة', amount: 3000, date: '2026-03-31T20:00:00Z', createdBy: 'sa', createdAt: '2026-03-31T20:00:00Z', updatedAt: '2026-03-31T20:00:00Z' },
  ];
  const summary = computeFinanceSummary({
    revenues,
    salaries: [{ month: '2026-03', netSalary: 96000 }],
    operating,
    expenses,
    month: '2026-03',
  });
  assert.equal(summary.revenue, 35000);
  assert.equal(summary.operating, 8000);
  assert.equal(summary.expenses, 3000);
  assert.equal(summary.deductions, 107000);
  assert.equal(summary.net, -72000);
});

test('Cairo date keys preserve 23:30 on 31 March', () => {
  const cairo = new Date('2026-03-31T20:30:00Z');
  assert.equal(monthKeyOf(cairo), '2026-03');
  assert.equal(dayKeyOf(cairo), '2026-03-31');
});

test('invoiceDeadline calculates paid and unpaid Cairo deadlines', () => {
  const base: InvoiceRecord = {
    id: 'i1', companyId: 'lumere', direction: 'issued', number: 'S-1',
    partyId: 'c1', partyName: 'عميل', issueDate: '2026-03-01',
    dueDate: '2026-03-20', amount: 1000, currency: 'EGP', state: 'unpaid',
    createdBy: 'sa', createdAt: '2026-03-01T00:00:00Z', updatedAt: '2026-03-01T00:00:00Z',
  };
  const today = new Date('2026-03-16T12:00:00Z');
  assert.equal(invoiceDeadline({ ...base, dueDate: '2026-03-12' }, today).days, -4);
  assert.equal(invoiceDeadline({ ...base, dueDate: '2026-03-19' }, today).days, 3);
  assert.equal(invoiceDeadline({ ...base, dueDate: '2026-03-16' }, today).label, 'آخر يوم');
  assert.equal(invoiceDeadline({ ...base, dueDate: '2026-03-22' }, today).label, 'متبقي 6 أيام');
  assert.equal(invoiceDeadline({ ...base, dueDate: '2026-04-15' }, today).label, 'متبقي 30 يومًا');
  assert.equal(invoiceDeadline({ ...base, state: 'paid' }, today).tone, 'paid');
});

test('computeUnifiedFinanceSummary separates realized vs due amounts, deducts withdrawals only when paid, and prevents double counting', () => {
  const revenues: DailyRevenue[] = [
    { id: 'r1', companyId: 'lumere', date: '2026-03-10', amount: 30000, currency: 'EGP', createdBy: 'sa', createdAt: '2026-03-10T09:00:00Z', updatedAt: '2026-03-10T09:00:00Z' },
    { id: 'r2', companyId: 'lumere', date: '2026-03-15', amount: 20000, currency: 'EGP', createdBy: 'sa', createdAt: '2026-03-15T09:00:00Z', updatedAt: '2026-03-15T09:00:00Z' },
  ];
  const operatingExpenses: OperatingExpense[] = [
    { id: 'op1', companyId: 'lumere', label: 'إيجار', amount: 10000, cadence: 'monthly', activeFrom: '2026-01', createdBy: 'sa', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
  ];
  const expenses: FinanceExpense[] = [
    { id: 'ex1', companyId: 'lumere', category: 'صيانة', amount: 2000, date: '2026-03-12T10:00:00Z', createdBy: 'sa', createdAt: '2026-03-12T10:00:00Z', updatedAt: '2026-03-12T10:00:00Z' },
  ];
  const salaries: FinanceSalary[] = [
    { id: 's1', companyId: 'lumere', employeeId: 'u1', employeeName: 'موظف 1', month: '2026-03', baseSalary: 8000, bonus: 0, deductions: 0, netSalary: 8000, currency: 'EGP', status: 'paid', createdBy: 'sa', createdAt: '2026-03-01T00:00:00Z', updatedAt: '2026-03-01T00:00:00Z' },
    { id: 's2', companyId: 'lumere', employeeId: 'u2', employeeName: 'موظف 2', month: '2026-03', baseSalary: 5000, bonus: 0, deductions: 0, netSalary: 5000, currency: 'EGP', status: 'pending', createdBy: 'sa', createdAt: '2026-03-01T00:00:00Z', updatedAt: '2026-03-01T00:00:00Z' },
  ];
  const entries: FinanceEntry[] = [
    // Linked salary entry must NOT be double-counted
    { id: 'e-sal', companyId: 'lumere', type: 'expense', category: 'رواتب', title: 'راتب موظف 1', amount: 8000, currency: 'EGP', date: '2026-03-01', status: 'paid', sourceType: 'salary', sourceId: 's1', createdBy: 'sa', createdAt: '2026-03-01T00:00:00Z', updatedAt: '2026-03-01T00:00:00Z' },
    // Paid withdrawal -> deducted from realized balance
    { id: 'w-paid', companyId: 'lumere', type: 'withdrawal', category: 'أحمد', title: 'مسحوب شخصي', amount: 4000, currency: 'EGP', date: '2026-03-14', status: 'paid', createdBy: 'sa', createdAt: '2026-03-14T00:00:00Z', updatedAt: '2026-03-14T00:00:00Z' },
    // Pending withdrawal -> NOT deducted from realized balance
    { id: 'w-pend', companyId: 'lumere', type: 'withdrawal', category: 'سارة', title: 'طلب سحب معلق', amount: 3000, currency: 'EGP', date: '2026-03-15', status: 'pending', createdBy: 'sa', createdAt: '2026-03-15T00:00:00Z', updatedAt: '2026-03-15T00:00:00Z' },
  ];
  const invoices: FinanceInvoice[] = [
    { id: 'inv-out-unpaid', companyId: 'lumere', direction: 'issued', invoiceNumber: 'INV-1', clientId: 'c1', clientName: 'عميل أ', issueDate: '2026-03-05', dueDate: '2026-03-20', items: [{ description: 'خدمة', quantity: 1, unitPrice: 15000 }], subtotal: 15000, taxPercent: 0, total: 15000, amountPaid: 0, currency: 'EGP', status: 'sent', createdBy: 'sa', createdAt: '2026-03-05T00:00:00Z', updatedAt: '2026-03-05T00:00:00Z' },
    { id: 'inv-in-unpaid', companyId: 'lumere', direction: 'received', invoiceNumber: 'SUP-1', clientId: '', clientName: 'مورد أ', issueDate: '2026-03-06', dueDate: '2026-03-25', items: [{ description: 'توريد', quantity: 1, unitPrice: 6000 }], subtotal: 6000, taxPercent: 0, total: 6000, amountPaid: 0, currency: 'EGP', status: 'sent', createdBy: 'sa', createdAt: '2026-03-06T00:00:00Z', updatedAt: '2026-03-06T00:00:00Z' },
  ];

  const summary = computeUnifiedFinanceSummary({
    revenues,
    operatingExpenses,
    expenses,
    entries,
    salaries,
    invoices,
    month: '2026-03',
    todayKey: '2026-03-15',
  });

  assert.equal(summary.dailyRevenueToday, 20000);
  assert.equal(summary.monthlyRevenue, 50000);
  assert.equal(summary.paidSalaries, 8000);
  assert.equal(summary.pendingSalaries, 5000);
  assert.equal(summary.totalOperatingExpenses, 12000); // 10000 + 2000 (linked salary skipped)
  assert.equal(summary.paidWithdrawals, 4000);
  assert.equal(summary.pendingWithdrawals, 3000);
  assert.equal(summary.totalDeductions, 24000); // 8000 + 12000 + 4000
  assert.equal(summary.realizedNetBalance, 26000); // 50000 - 24000
  assert.equal(summary.issuedUnpaid, 15000);
  assert.equal(summary.receivedUnpaid, 6000);
  assert.equal(summary.totalPendingObligations, 14000); // 5000 + 3000 + 6000
  assert.equal(summary.projectedNetBalance, 27000); // 26000 - 14000 + 15000

  const byDay = computeFinanceReportByDay({ revenues, expenses, entries, month: '2026-03' });
  assert.equal(byDay[0].date, '2026-03-15');
  assert.equal(byDay[0].revenue, 20000);

  const byMonth = computeFinanceReportByMonth({ revenues, operatingExpenses, expenses, entries, salaries, invoices });
  assert.equal(byMonth.length, 1);
  assert.equal(byMonth[0].net, 26000);

  const byCompany = computeFinanceReportByCompany({ companyIds: ['lumere'], revenues, operatingExpenses, expenses, entries, salaries, invoices, month: '2026-03' });
  assert.equal(byCompany[0].companyId, 'lumere');
  assert.equal(byCompany[0].net, 26000);
});
