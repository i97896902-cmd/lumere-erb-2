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
} from '../../src/utils/finance';
import type {
  FinanceEntry,
  FinanceInvoice,
  FinanceSalary,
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

test('Cairo date keys preserve 23:30 on 31 March', () => {
  const cairo = new Date('2026-03-31T20:30:00Z');
  assert.equal(monthKeyOf(cairo), '2026-03');
  assert.equal(dayKeyOf(cairo), '2026-03-31');
});

test('matchesEmployeeWithdrawal and computeEmployeeFinanceReport aggregate salary, bonus, deductions, and withdrawals accurately', async () => {
  const { computeEmployeeFinanceReport, matchesEmployeeWithdrawal } = await import('../../src/utils/finance');
  const employee = {
    id: 'emp-1',
    uid: 'uid-emp-1',
    companyId: 'lumere',
    email: 'sara@lumere.com',
    displayName: 'سارة علي',
    fullName: 'سارة علي حسن',
    role: 'EMPLOYEE' as const,
    department: 'التصميم',
    position: 'مصممة أولى',
    status: 'active' as const,
    joinedDate: '2026-01-01',
  };

  const salaries: FinanceSalary[] = [
    {
      id: 'sal-feb',
      companyId: 'lumere',
      employeeId: 'emp-1',
      employeeName: 'سارة علي',
      month: '2026-02',
      baseSalary: 9000,
      bonus: 1500,
      deductions: 300,
      netSalary: 10200,
      currency: 'EGP',
      status: 'paid',
      paidAt: '2026-02-28',
      notes: 'بونص حملة فبراير',
      createdBy: 'sa',
      createdAt: '2026-02-01T00:00:00Z',
      updatedAt: '2026-02-28T00:00:00Z',
    },
    {
      id: 'sal-mar',
      companyId: 'lumere',
      employeeId: 'emp-1',
      employeeName: 'سارة علي',
      month: '2026-03',
      baseSalary: 10000,
      bonus: 500,
      deductions: 0,
      netSalary: 10500,
      currency: 'EGP',
      status: 'pending',
      createdBy: 'sa',
      createdAt: '2026-03-01T00:00:00Z',
      updatedAt: '2026-03-01T00:00:00Z',
    },
    {
      id: 'sal-other-emp',
      companyId: 'lumere',
      employeeId: 'emp-2',
      employeeName: 'موظف آخر',
      month: '2026-03',
      baseSalary: 7000,
      bonus: 0,
      deductions: 0,
      netSalary: 7000,
      currency: 'EGP',
      status: 'paid',
      createdBy: 'sa',
      createdAt: '2026-03-01T00:00:00Z',
      updatedAt: '2026-03-01T00:00:00Z',
    },
  ];

  const entries: FinanceEntry[] = [
    {
      id: 'wd-id-paid',
      companyId: 'lumere',
      type: 'withdrawal',
      category: 'سلفة موظف',
      title: 'سلفة منتصف الشهر',
      reason: 'سلفة راتب',
      employeeId: 'emp-1',
      responsiblePerson: 'سارة علي',
      amount: 2000,
      currency: 'EGP',
      date: '2026-02-15',
      status: 'paid',
      disbursedAt: '2026-02-15',
      createdBy: 'sa',
      createdAt: '2026-02-15T00:00:00Z',
      updatedAt: '2026-02-15T00:00:00Z',
    },
    {
      id: 'wd-legacy-pending',
      companyId: 'lumere',
      type: 'withdrawal',
      category: 'سلفة موظف',
      title: 'طلب سلفة مارس',
      reason: 'طارئ',
      responsiblePerson: 'سارة علي',
      amount: 1000,
      currency: 'EGP',
      date: '2026-03-10',
      status: 'pending',
      createdBy: 'sa',
      createdAt: '2026-03-10T00:00:00Z',
      updatedAt: '2026-03-10T00:00:00Z',
    },
    {
      id: 'wd-cancelled',
      companyId: 'lumere',
      type: 'withdrawal',
      category: 'سلفة موظف',
      title: 'سلفة ملغاة',
      employeeId: 'emp-1',
      amount: 5000,
      currency: 'EGP',
      date: '2026-03-11',
      status: 'cancelled',
      createdBy: 'sa',
      createdAt: '2026-03-11T00:00:00Z',
      updatedAt: '2026-03-11T00:00:00Z',
    },
    {
      id: 'wd-other-company',
      companyId: 'ordark',
      type: 'withdrawal',
      category: 'سلفة موظف',
      title: 'سحب شركة أخرى بنفس الاسم',
      responsiblePerson: 'سارة علي',
      amount: 3000,
      currency: 'EGP',
      date: '2026-02-20',
      status: 'paid',
      createdBy: 'sa',
      createdAt: '2026-02-20T00:00:00Z',
      updatedAt: '2026-02-20T00:00:00Z',
    },
    {
      id: 'exp-salary-sync',
      companyId: 'lumere',
      type: 'expense',
      category: 'رواتب',
      title: 'صرف راتب سارة',
      amount: 10200,
      currency: 'EGP',
      date: '2026-02-28',
      status: 'paid',
      sourceType: 'salary',
      sourceId: 'sal-feb',
      createdBy: 'sa',
      createdAt: '2026-02-28T00:00:00Z',
      updatedAt: '2026-02-28T00:00:00Z',
    },
  ];

  assert.equal(matchesEmployeeWithdrawal(entries[0], employee), true);
  assert.equal(matchesEmployeeWithdrawal(entries[1], employee), true);
  assert.equal(matchesEmployeeWithdrawal(entries[2], employee), false);
  assert.equal(matchesEmployeeWithdrawal(entries[3], employee), false);
  assert.equal(matchesEmployeeWithdrawal(entries[4], employee), false);

  const report = computeEmployeeFinanceReport({
    employee,
    salaryProfile: {
      id: 'prof-1',
      companyId: 'lumere',
      employeeId: 'emp-1',
      employeeName: 'سارة علي',
      baseSalary: 10000,
      currency: 'EGP',
      createdBy: 'sa',
      createdAt: '2026-03-01T00:00:00Z',
      updatedAt: '2026-03-01T00:00:00Z',
    },
    salaries,
    entries,
  });

  assert.equal(report.fixedBaseSalary, 10000);
  assert.equal(report.salariesCount, 2);
  assert.equal(report.totalBaseSalaries, 19000);
  assert.equal(report.totalBonuses, 2000);
  assert.equal(report.totalDeductions, 300);
  assert.equal(report.totalNetSalaries, 20700);
  assert.equal(report.paidNetSalaries, 10200);
  assert.equal(report.pendingNetSalaries, 10500);
  assert.equal(report.totalPaidWithdrawals, 2000);
  assert.equal(report.totalPendingWithdrawals, 1000);
  assert.equal(report.netAfterPaidWithdrawals, 18700);
  assert.equal(report.timeline.length, 4);

  const febOnly = computeEmployeeFinanceReport({
    employee,
    salaryProfile: null,
    salaries,
    entries,
    month: '2026-02',
  });
  assert.equal(febOnly.hasFixedProfile, false);
  assert.equal(febOnly.fixedBaseSalary, 0);
  assert.equal(febOnly.totalBaseSalaries, 9000);
  assert.equal(febOnly.salariesCount, 1);
  assert.equal(febOnly.totalBonuses, 1500);
  assert.equal(febOnly.totalDeductions, 300);
  assert.equal(febOnly.totalPaidWithdrawals, 2000);
  assert.equal(febOnly.netAfterPaidWithdrawals, 8200);
});

test('fixed recurring expenses helpers clamp monthly due days, compute monthly commitment totals, and prevent duplicates', async () => {
  const {
    buildFixedExpenseDueDate,
    computeFixedExpensesSummary,
    findExistingGeneratedFixedExpenseEntry,
  } = await import('../../src/utils/finance');

  assert.equal(buildFixedExpenseDueDate('2026-02', 31), '2026-02-28');
  assert.equal(buildFixedExpenseDueDate('2024-02', 31), '2024-02-29');
  assert.equal(buildFixedExpenseDueDate('2026-04', 0), '2026-04-01');
  assert.equal(buildFixedExpenseDueDate('2026-06', 15), '2026-06-15');

  const summary = computeFixedExpensesSummary([
    {
      id: 'fx-rent',
      companyId: 'lumere',
      title: 'إيجار المقر',
      category: 'إيجار',
      entryType: 'operating_expense',
      amount: 15000,
      currency: 'EGP',
      dueDay: 1,
      isActive: true,
      createdBy: 'sa',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'fx-net',
      companyId: 'lumere',
      title: 'إنترنت واتصالات',
      category: 'إنترنت واتصالات',
      entryType: 'expense',
      amount: 1200,
      currency: 'EGP',
      dueDay: 10,
      isActive: true,
      createdBy: 'sa',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'fx-paused',
      companyId: 'lumere',
      title: 'اشتراك موقوف',
      category: 'اشتراكات وبرامج',
      entryType: 'operating_expense',
      amount: 5000,
      currency: 'EGP',
      dueDay: 5,
      isActive: false,
      createdBy: 'sa',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ]);

  assert.equal(summary.totalCount, 3);
  assert.equal(summary.activeCount, 2);
  assert.equal(summary.pausedCount, 1);
  assert.equal(summary.activeOperatingMonthly, 15000);
  assert.equal(summary.activeGeneralMonthly, 1200);
  assert.equal(summary.monthlyCommittedTotal, 16200);

  const generatedEntries: FinanceEntry[] = [
    {
      id: 'ent-cancelled',
      companyId: 'lumere',
      type: 'operating_expense',
      category: 'إيجار',
      title: 'إيجار المقر — 2026-06',
      amount: 15000,
      currency: 'EGP',
      date: '2026-06-01',
      status: 'cancelled',
      sourceType: 'fixed_expense',
      sourceId: 'fx-rent',
      createdBy: 'sa',
      createdAt: '2026-06-01T00:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    },
    {
      id: 'ent-active',
      companyId: 'lumere',
      type: 'operating_expense',
      category: 'إيجار',
      title: 'إيجار المقر — 2026-05',
      amount: 15000,
      currency: 'EGP',
      date: '2026-05-01',
      status: 'pending',
      sourceType: 'fixed_expense',
      sourceId: 'fx-rent',
      createdBy: 'sa',
      createdAt: '2026-05-01T00:00:00Z',
      updatedAt: '2026-05-01T00:00:00Z',
    },
  ];

  assert.equal(findExistingGeneratedFixedExpenseEntry(generatedEntries, 'fx-rent', '2026-05')?.id, 'ent-active');
  assert.equal(findExistingGeneratedFixedExpenseEntry(generatedEntries, 'fx-rent', '2026-06'), undefined);
});

