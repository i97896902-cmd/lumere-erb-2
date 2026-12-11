import React, { useMemo, useState } from 'react';
import {
  Wallet,
  TrendingUp,
  TrendingDown,
  FileSpreadsheet,
  Upload,
  Plus,
  Search,
  Edit2,
  Trash2,
  CheckCircle2,
  FileText,
  Printer,
  CreditCard,
  Users,
  Lock,
  Sparkles,
  AlertCircle,
  RotateCcw,
  Eye,
  ShieldCheck,
  BarChart3,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
  Repeat,
  PauseCircle,
  PlayCircle,
} from 'lucide-react';
import {
  ActivityLog,
  Client,
  FinanceEntry,
  FinanceEntryStatus,
  FinanceEntryType,
  FinanceFixedExpense,
  FinanceFixedExpenseEntryType,
  FinanceInvoice,
  FinanceInvoiceDirection,
  FinanceInvoiceItem,
  FinanceInvoiceStatus,
  FinanceSalary,
  FinanceSalaryProfile,
  FinanceSalaryStatus,
  Project,
  User,
} from '../../types';
import { PARENT_COMPANY_ID } from '../../config/companies';
import { useAuth } from '../../context/AuthContext';
import { useCompany } from '../../context/CompanyContext';
import { useToast } from '../../context/ToastContext';
import { DataService } from '../../services/data/dataService';
import { canManageFinance, canViewFinance, isActiveStatus } from '../../utils/rbac';
import { formatLocalDate } from '../../utils/sanitize';
import {
  FINANCE_CATEGORIES,
  FINANCE_FIXED_EXPENSE_CATEGORIES,
  FINANCE_OPERATING_CATEGORIES,
  FINANCE_PAYMENT_METHODS,
  FINANCE_PRIMARY_CURRENCY,
  FINANCE_WITHDRAWAL_REASONS,
  computeDailyFinanceSeries,
  computeEntriesSummary,
  computeFinanceOverview,
  computeFixedExpensesSummary,
  computeInvoiceTotals,
  computeMonthlyFinanceReport,
  computeSalaryNet,
  filterFinanceEntries,
  findExistingGeneratedFixedExpenseEntry,
  formatFinanceAmount,
  getCurrentMonthYM,
  getEntryStatusLabel,
  getEntryTypeLabel,
  getInvoiceDirection,
  getInvoiceDirectionLabel,
  getInvoicePaymentStateLabel,
  getInvoiceStatusLabel,
  getSalaryStatusLabel,
  isInvoiceSettled,
  resolveInvoiceEffectiveStatus,
  roundCurrency,
  suggestNextInvoiceNumber,
} from '../../utils/finance';
import { exportFinanceToExcel } from '../../utils/financeExport';
import { Card, EmptyState } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { Input, Select, Textarea } from '../../components/ui/Input';
import { FinancePrintInvoiceModal } from './FinancePrintInvoiceModal';
import { FinanceExcelImportModal } from './FinanceExcelImportModal';
import { FinanceEntryReviewModal } from './FinanceEntryReviewModal';
import { FinanceReportsTab } from './FinanceReportsTab';

interface FinanceViewProps {
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  salaryProfiles: FinanceSalaryProfile[];
  invoices: FinanceInvoice[];
  fixedExpenses?: FinanceFixedExpense[];
  employees: User[];
  clients: Client[];
  projects: Project[];
  activityLogs?: ActivityLog[];
  onOpenEmployeeFinance?: (employeeId: string) => void;
  onRefresh: () => void;
}

type FinanceInnerTab =
  | 'overview'
  | 'revenues'
  | 'operating_expenses'
  | 'withdrawals'
  | 'salaries'
  | 'invoices'
  | 'reports';

type DeleteConfirmTarget =
  | { kind: 'entry'; item: FinanceEntry }
  | { kind: 'salary'; item: FinanceSalary }
  | { kind: 'invoice'; item: FinanceInvoice }
  | { kind: 'fixed_expense'; item: FinanceFixedExpense }
  | null;

function getDefaultCategoryForType(type: FinanceEntryType): string {
  switch (type) {
    case 'income':
      return 'عملاء';
    case 'operating_expense':
      return 'تشغيل ومرافق';
    case 'withdrawal':
      return 'مسحوبات شخصية';
    case 'expense':
    default:
      return 'إيجار';
  }
}

function getEntryTypeBadgeClass(type: FinanceEntryType): string {
  switch (type) {
    case 'income':
      return 'bg-emerald-50 text-emerald-700';
    case 'operating_expense':
      return 'bg-orange-50 text-orange-700';
    case 'withdrawal':
      return 'bg-purple-50 text-purple-700';
    case 'expense':
    default:
      return 'bg-rose-50 text-rose-700';
  }
}

function getEntryAmountTextClass(type: FinanceEntryType): string {
  switch (type) {
    case 'income':
      return 'text-emerald-700';
    case 'operating_expense':
      return 'text-orange-700';
    case 'withdrawal':
      return 'text-purple-700';
    case 'expense':
    default:
      return 'text-rose-700';
  }
}

export function FinanceView({
  entries,
  salaries,
  salaryProfiles,
  invoices,
  fixedExpenses = [],
  employees,
  clients,
  projects,
  activityLogs = [],
  onOpenEmployeeFinance,
  onRefresh,
}: FinanceViewProps) {
  const { currentUser, isSuperAdmin } = useAuth();
  const {
    companies,
    subsidiaries,
    activeCompany,
    activeCompanyId,
    defaultWriteCompanyId,
    isGroupView,
  } = useCompany();
  const { showToast } = useToast();

  // Internal tabs
  const [activeTab, setActiveTab] = useState<FinanceInnerTab>('overview');
  const [isExporting, setIsExporting] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Lookup maps
  const companyMap = useMemo(() => Object.fromEntries(companies.map(c => [c.id, c])), [companies]);
  const clientMap = useMemo(() => Object.fromEntries(clients.map(c => [c.id, c])), [clients]);
  const projectMap = useMemo(() => Object.fromEntries(projects.map(p => [p.id, p])), [projects]);
  const salaryProfileByEmployeeId = useMemo(
    () => Object.fromEntries(salaryProfiles.map(p => [p.employeeId, p])),
    [salaryProfiles]
  );

  // Company-scoped baseline data
  const scopedEntries = useMemo(
    () => (isGroupView ? entries : entries.filter(e => e.companyId === activeCompanyId)),
    [entries, isGroupView, activeCompanyId]
  );
  const scopedSalaries = useMemo(
    () => (isGroupView ? salaries : salaries.filter(s => s.companyId === activeCompanyId)),
    [salaries, isGroupView, activeCompanyId]
  );
  const scopedInvoices = useMemo(
    () => (isGroupView ? invoices : invoices.filter(inv => inv.companyId === activeCompanyId)),
    [invoices, isGroupView, activeCompanyId]
  );
  const scopedFixedExpenses = useMemo(
    () => (isGroupView ? fixedExpenses : fixedExpenses.filter(f => f.companyId === activeCompanyId)),
    [fixedExpenses, isGroupView, activeCompanyId]
  );

  const todayStr = formatLocalDate(new Date());
  const overview = useMemo(
    () =>
      computeFinanceOverview({
        entries: scopedEntries,
        salaries: scopedSalaries,
        invoices: scopedInvoices,
        todayStr,
      }),
    [scopedEntries, scopedSalaries, scopedInvoices, todayStr]
  );

  // ==========================================
  // TAB 1 STATE: OVERVIEW / LEDGER
  // ==========================================
  const [entrySearch, setEntrySearch] = useState('');
  const [entryCompanyFilter, setEntryCompanyFilter] = useState<string>('all');
  const [entryDayFilter, setEntryDayFilter] = useState<string>('');
  const [entryMonthFilter, setEntryMonthFilter] = useState<string>('');
  const [entryStartDate, setEntryStartDate] = useState<string>('');
  const [entryEndDate, setEntryEndDate] = useState<string>('');
  const [entryTypeFilter, setEntryTypeFilter] = useState<'all' | FinanceEntryType>('all');
  const [entryStatusFilter, setEntryStatusFilter] = useState<'all' | FinanceEntryStatus>('all');

  // Shared Entry Modal (Add/Edit Income, Expense, Operating Expense, or Withdrawal)
  const [isEntryModalOpen, setIsEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FinanceEntry | null>(null);
  const [entryCompanyId, setEntryCompanyId] = useState(defaultWriteCompanyId);
  const [entryType, setEntryType] = useState<FinanceEntryType>('income');
  const [entryCategory, setEntryCategory] = useState<string>('عملاء');
  const [entryTitle, setEntryTitle] = useState('');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryDate, setEntryDate] = useState(() => formatLocalDate(new Date()));
  const [entryStatus, setEntryStatus] = useState<FinanceEntryStatus>('paid');
  const [entryReason, setEntryReason] = useState('');
  const [entryEmployeeId, setEntryEmployeeId] = useState('');
  const [entryResponsiblePerson, setEntryResponsiblePerson] = useState('');
  const [entryDisbursedAt, setEntryDisbursedAt] = useState(() => formatLocalDate(new Date()));
  const [entryClientId, setEntryClientId] = useState('');
  const [entryProjectId, setEntryProjectId] = useState('');
  const [entryPaymentMethod, setEntryPaymentMethod] = useState('تحويل بنكي');
  const [entryNotes, setEntryNotes] = useState('');
  const [isSavingEntry, setIsSavingEntry] = useState(false);

  // Review / Audit Detail Modal
  const [reviewingEntry, setReviewingEntry] = useState<FinanceEntry | null>(null);
  const [isMarkingReviewed, setIsMarkingReviewed] = useState(false);

  // ==========================================
  // TAB 2 STATE: REVENUES (DAILY -> MONTHLY)
  // ==========================================
  const [revenueMonth, setRevenueMonth] = useState<string>(() => getCurrentMonthYM());
  const [revenueCompanyFilter, setRevenueCompanyFilter] = useState<string>('all');
  const [revenueSelectedDay, setRevenueSelectedDay] = useState<string>('');

  // ==========================================
  // TAB 3 STATE: OPERATING & FIXED EXPENSES
  // ==========================================
  const [opExSearch, setOpExSearch] = useState('');
  const [opExCompanyFilter, setOpExCompanyFilter] = useState<string>('all');
  const [opExCategoryFilter, setOpExCategoryFilter] = useState<string>('all');
  const [opExMonthFilter, setOpExMonthFilter] = useState<string>('');
  const [opExStatusFilter, setOpExStatusFilter] = useState<'all' | FinanceEntryStatus>('all');
  const [fixedGenMonth, setFixedGenMonth] = useState<string>(() => getCurrentMonthYM());
  const [isGeneratingFixed, setIsGeneratingFixed] = useState(false);
  const [togglingFixedId, setTogglingFixedId] = useState<string | null>(null);
  const [payingEntryId, setPayingEntryId] = useState<string | null>(null);

  // Add / Edit Fixed Recurring Expense Modal
  const [isFixedModalOpen, setIsFixedModalOpen] = useState(false);
  const [editingFixedExpense, setEditingFixedExpense] = useState<FinanceFixedExpense | null>(null);
  const [fixedCompanyId, setFixedCompanyId] = useState(defaultWriteCompanyId);
  const [fixedTitle, setFixedTitle] = useState('');
  const [fixedCategory, setFixedCategory] = useState<string>('إيجار');
  const [fixedEntryType, setFixedEntryType] =
    useState<FinanceFixedExpenseEntryType>('operating_expense');
  const [fixedAmount, setFixedAmount] = useState('');
  const [fixedDueDay, setFixedDueDay] = useState('1');
  const [fixedPaymentMethod, setFixedPaymentMethod] = useState('تحويل بنكي');
  const [fixedIsActive, setFixedIsActive] = useState(true);
  const [fixedNotes, setFixedNotes] = useState('');
  const [isSavingFixed, setIsSavingFixed] = useState(false);

  // ==========================================
  // TAB 4 STATE: WITHDRAWALS
  // ==========================================
  const [wdSearch, setWdSearch] = useState('');
  const [wdCompanyFilter, setWdCompanyFilter] = useState<string>('all');
  const [wdStatusFilter, setWdStatusFilter] = useState<'all' | FinanceEntryStatus>('all');
  const [wdMonthFilter, setWdMonthFilter] = useState<string>('');
  const [disbursingWithdrawalId, setDisbursingWithdrawalId] = useState<string | null>(null);

  // ==========================================
  // TAB 5 STATE: SALARIES
  // ==========================================
  const [salaryMonthFilter, setSalaryMonthFilter] = useState<string>(() => getCurrentMonthYM());
  const [salaryShowAllMonths, setSalaryShowAllMonths] = useState(false);
  const [salaryCompanyFilter, setSalaryCompanyFilter] = useState<string>('all');
  const [salarySearch, setSalarySearch] = useState('');
  const [isGeneratingSalaries, setIsGeneratingSalaries] = useState(false);

  const [isSalaryModalOpen, setIsSalaryModalOpen] = useState(false);
  const [editingSalary, setEditingSalary] = useState<FinanceSalary | null>(null);
  const [salaryCompanyId, setSalaryCompanyId] = useState(defaultWriteCompanyId);
  const [salaryEmployeeId, setSalaryEmployeeId] = useState('');
  const [salaryMonth, setSalaryMonth] = useState(() => getCurrentMonthYM());
  const [salaryBase, setSalaryBase] = useState('0');
  const [salaryBonus, setSalaryBonus] = useState('0');
  const [salaryDeductions, setSalaryDeductions] = useState('0');
  const [salaryStatus, setSalaryStatus] = useState<FinanceSalaryStatus>('pending');
  const [salaryPaidAt, setSalaryPaidAt] = useState(() => formatLocalDate(new Date()));
  const [salaryNotes, setSalaryNotes] = useState('');
  const [salarySyncEntry, setSalarySyncEntry] = useState(true);
  const [salarySaveAsFixed, setSalarySaveAsFixed] = useState(true);
  const [isSavingSalary, setIsSavingSalary] = useState(false);

  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [profileCompanyId, setProfileCompanyId] = useState(defaultWriteCompanyId);
  const [profileEmployeeId, setProfileEmployeeId] = useState('');
  const [profileBaseSalary, setProfileBaseSalary] = useState('0');
  const [profileNotes, setProfileNotes] = useState('');
  const [profileSyncPending, setProfileSyncPending] = useState(true);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [payingSalary, setPayingSalary] = useState<FinanceSalary | null>(null);
  const [paySalarySyncEntry, setPaySalarySyncEntry] = useState(true);
  const [paySalaryDate, setPaySalaryDate] = useState(() => formatLocalDate(new Date()));
  const [isMarkingSalaryPaid, setIsMarkingSalaryPaid] = useState(false);

  // ==========================================
  // TAB 6 STATE: INVOICES (OUTGOING + INCOMING)
  // ==========================================
  const [invoiceDirectionFilter, setInvoiceDirectionFilter] = useState<
    'all' | FinanceInvoiceDirection
  >('all');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceCompanyFilter, setInvoiceCompanyFilter] = useState<string>('all');
  const [invoicePaymentFilter, setInvoicePaymentFilter] = useState<'all' | 'settled' | 'unsettled'>(
    'all'
  );
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<'all' | FinanceInvoiceStatus>('all');

  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<FinanceInvoice | null>(null);
  const [invDirection, setInvDirection] = useState<FinanceInvoiceDirection>('outgoing');
  const [invCompanyId, setInvCompanyId] = useState(defaultWriteCompanyId);
  const [invNumber, setInvNumber] = useState('');
  const [invClientId, setInvClientId] = useState('');
  const [invVendorName, setInvVendorName] = useState('');
  const [invDescription, setInvDescription] = useState('');
  const [invProjectId, setInvProjectId] = useState('');
  const [invIssueDate, setInvIssueDate] = useState(() => formatLocalDate(new Date()));
  const [invDueDate, setInvDueDate] = useState(() => formatLocalDate(new Date()));
  const [invPaidAt, setInvPaidAt] = useState(() => formatLocalDate(new Date()));
  const [invItems, setInvItems] = useState<FinanceInvoiceItem[]>([
    { description: '', quantity: 1, unitPrice: 0 },
  ]);
  const [invTaxPercent, setInvTaxPercent] = useState('0');
  const [invAmountPaid, setInvAmountPaid] = useState('0');
  const [invStatus, setInvStatus] = useState<FinanceInvoiceStatus>('sent');
  const [invNotes, setInvNotes] = useState('');
  const [invSyncEntry, setInvSyncEntry] = useState(true);
  const [isSavingInvoice, setIsSavingInvoice] = useState(false);

  const [paymentModalInvoice, setPaymentModalInvoice] = useState<FinanceInvoice | null>(null);
  const [paymentAddAmount, setPaymentAddAmount] = useState('');
  const [paymentSyncEntry, setPaymentSyncEntry] = useState(true);
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);
  const [settlingInvoiceId, setSettlingInvoiceId] = useState<string | null>(null);

  const [printInvoice, setPrintInvoice] = useState<FinanceInvoice | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteConfirmTarget>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // ==========================================
  // COMPUTED DATA PER TAB
  // ==========================================
  const filteredEntries = useMemo(
    () =>
      filterFinanceEntries(scopedEntries, {
        companyId: isGroupView ? entryCompanyFilter : activeCompanyId,
        day: entryDayFilter,
        month: entryMonthFilter,
        startDate: entryStartDate,
        endDate: entryEndDate,
        type: entryTypeFilter,
        status: entryStatusFilter,
        search: entrySearch,
        clientsMap: clientMap,
        projectsMap: projectMap,
      }),
    [
      scopedEntries,
      isGroupView,
      entryCompanyFilter,
      activeCompanyId,
      entryDayFilter,
      entryMonthFilter,
      entryStartDate,
      entryEndDate,
      entryTypeFilter,
      entryStatusFilter,
      entrySearch,
      clientMap,
      projectMap,
    ]
  );

  const filteredEntriesSummary = useMemo(
    () => computeEntriesSummary(filteredEntries),
    [filteredEntries]
  );

  // Tab 2: Daily -> Monthly Revenue & Linked Monthly Salaries
  const revenueCompanyScope = isGroupView ? revenueCompanyFilter : activeCompanyId;
  const monthlyRevenueReport = useMemo(
    () =>
      computeMonthlyFinanceReport({
        entries: scopedEntries,
        salaries: scopedSalaries,
        invoices: scopedInvoices,
        month: revenueMonth || getCurrentMonthYM(),
        companyId: revenueCompanyScope,
      }),
    [scopedEntries, scopedSalaries, scopedInvoices, revenueMonth, revenueCompanyScope]
  );

  const revenueDailyRows = useMemo(
    () =>
      computeDailyFinanceSeries({
        entries: scopedEntries,
        salaries: scopedSalaries,
        invoices: scopedInvoices,
        month: revenueMonth,
        companyId: revenueCompanyScope,
      }),
    [scopedEntries, scopedSalaries, scopedInvoices, revenueMonth, revenueCompanyScope]
  );

  const revenueEntriesList = useMemo(
    () =>
      filterFinanceEntries(scopedEntries, {
        companyId: revenueCompanyScope,
        type: 'income',
        month: revenueMonth,
        day: revenueSelectedDay,
        clientsMap: clientMap,
        projectsMap: projectMap,
      }),
    [scopedEntries, revenueCompanyScope, revenueMonth, revenueSelectedDay, clientMap, projectMap]
  );

  const selectedDayIncome = useMemo(() => {
    const targetDay = revenueSelectedDay || todayStr;
    const match = revenueDailyRows.find(r => r.date === targetDay);
    if (match) return match.income;
    const allDays = computeDailyFinanceSeries({
      entries: scopedEntries,
      salaries: scopedSalaries,
      invoices: scopedInvoices,
      companyId: revenueCompanyScope,
    });
    return allDays.find(r => r.date === targetDay)?.income ?? 0;
  }, [
    revenueSelectedDay,
    todayStr,
    revenueDailyRows,
    scopedEntries,
    scopedSalaries,
    scopedInvoices,
    revenueCompanyScope,
  ]);

  // Tab 3: Operating Expenses
  const filteredOpEx = useMemo(() => {
    const list = filterFinanceEntries(scopedEntries, {
      companyId: isGroupView ? opExCompanyFilter : activeCompanyId,
      type: 'operating_expense',
      month: opExMonthFilter,
      status: opExStatusFilter,
      search: opExSearch,
      clientsMap: clientMap,
      projectsMap: projectMap,
    });
    if (opExCategoryFilter !== 'all') {
      return list.filter(e => e.category === opExCategoryFilter);
    }
    return list;
  }, [
    scopedEntries,
    isGroupView,
    opExCompanyFilter,
    activeCompanyId,
    opExMonthFilter,
    opExStatusFilter,
    opExSearch,
    opExCategoryFilter,
    clientMap,
    projectMap,
  ]);

  const opExSummary = useMemo(() => computeEntriesSummary(filteredOpEx), [filteredOpEx]);

  const opExCategoryTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of filteredOpEx) {
      if (e.status !== 'paid') continue;
      map.set(e.category, roundCurrency((map.get(e.category) || 0) + (Number(e.amount) || 0)));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [filteredOpEx]);

  const filteredFixedExpenses = useMemo(() => {
    const q = opExSearch.trim().toLowerCase();
    return scopedFixedExpenses.filter(item => {
      if (isGroupView && opExCompanyFilter !== 'all' && item.companyId !== opExCompanyFilter) {
        return false;
      }
      if (opExCategoryFilter !== 'all' && item.category !== opExCategoryFilter) {
        return false;
      }
      if (q) {
        const hay = `${item.title} ${item.category} ${item.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedFixedExpenses, isGroupView, opExCompanyFilter, opExCategoryFilter, opExSearch]);

  const fixedExpensesSummary = useMemo(
    () => computeFixedExpensesSummary(filteredFixedExpenses),
    [filteredFixedExpenses]
  );

  const overviewFixedSummary = useMemo(
    () => computeFixedExpensesSummary(scopedFixedExpenses),
    [scopedFixedExpenses]
  );

  // Tab 4: Withdrawals
  const filteredWithdrawals = useMemo(
    () =>
      filterFinanceEntries(scopedEntries, {
        companyId: isGroupView ? wdCompanyFilter : activeCompanyId,
        type: 'withdrawal',
        month: wdMonthFilter,
        status: wdStatusFilter,
        search: wdSearch,
        clientsMap: clientMap,
        projectsMap: projectMap,
      }),
    [
      scopedEntries,
      isGroupView,
      wdCompanyFilter,
      activeCompanyId,
      wdMonthFilter,
      wdStatusFilter,
      wdSearch,
      clientMap,
      projectMap,
    ]
  );

  const withdrawalsSummary = useMemo(
    () => computeEntriesSummary(filteredWithdrawals),
    [filteredWithdrawals]
  );

  // Tab 5: Salaries + Month Revenue Link
  const filteredSalaries = useMemo(() => {
    const q = salarySearch.trim().toLowerCase();
    return scopedSalaries.filter(sal => {
      if (isGroupView && salaryCompanyFilter !== 'all' && sal.companyId !== salaryCompanyFilter) {
        return false;
      }
      if (!salaryShowAllMonths && salaryMonthFilter && sal.month !== salaryMonthFilter) {
        return false;
      }
      if (q && !sal.employeeName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [
    scopedSalaries,
    isGroupView,
    salaryCompanyFilter,
    salaryShowAllMonths,
    salaryMonthFilter,
    salarySearch,
  ]);

  const salaryMonthReportLink = useMemo(
    () =>
      computeMonthlyFinanceReport({
        entries: scopedEntries,
        salaries: scopedSalaries,
        invoices: scopedInvoices,
        month: salaryMonthFilter || getCurrentMonthYM(),
        companyId: isGroupView ? salaryCompanyFilter : activeCompanyId,
      }),
    [
      scopedEntries,
      scopedSalaries,
      scopedInvoices,
      salaryMonthFilter,
      isGroupView,
      salaryCompanyFilter,
      activeCompanyId,
    ]
  );

  const fixedSalaryEmployees = useMemo(() => {
    const q = salarySearch.trim().toLowerCase();
    return employees.filter(emp => {
      if (!isActiveStatus(emp.status)) return false;
      if (!emp.companyId || emp.companyId === PARENT_COMPANY_ID) return false;
      if (!isGroupView && emp.companyId !== activeCompanyId) return false;
      if (isGroupView && salaryCompanyFilter !== 'all' && emp.companyId !== salaryCompanyFilter) {
        return false;
      }
      if (q) {
        const hay = `${emp.displayName} ${emp.email} ${emp.department || ''} ${emp.position || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [employees, isGroupView, activeCompanyId, salaryCompanyFilter, salarySearch]);

  // Tab 6: Invoices
  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    return scopedInvoices.filter(inv => {
      if (isGroupView && invoiceCompanyFilter !== 'all' && inv.companyId !== invoiceCompanyFilter) {
        return false;
      }
      if (invoiceDirectionFilter !== 'all' && getInvoiceDirection(inv) !== invoiceDirectionFilter) {
        return false;
      }
      const effectiveStatus = resolveInvoiceEffectiveStatus(inv, todayStr);
      if (invoicePaymentFilter === 'settled' && effectiveStatus !== 'paid') {
        return false;
      }
      if (
        invoicePaymentFilter === 'unsettled' &&
        (effectiveStatus === 'paid' || effectiveStatus === 'cancelled')
      ) {
        return false;
      }
      if (invoiceStatusFilter !== 'all' && effectiveStatus !== invoiceStatusFilter) {
        return false;
      }
      if (q) {
        const hay = `${inv.invoiceNumber} ${inv.clientName} ${inv.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    scopedInvoices,
    isGroupView,
    invoiceCompanyFilter,
    invoiceDirectionFilter,
    invoicePaymentFilter,
    invoiceStatusFilter,
    invoiceSearch,
    todayStr,
  ]);

  // Early hard guard (SUPER_ADMIN only)
  if (!isSuperAdmin || !canViewFinance(currentUser) || !canManageFinance(currentUser)) {
    return (
      <EmptyState
        icon={<Lock className="w-7 h-7" />}
        title="صلاحية مرفوضة"
        description="قسم الأموال والحسابات والرواتب والفواتير سري ومتاح لمدير المجموعة الأعلى فقط."
      />
    );
  }

  const subsidiaryOptions = subsidiaries.map(s => ({
    label: s.arabicName ? `${s.name} — ${s.arabicName}` : s.name,
    value: s.id,
  }));

  // ==========================================
  // HANDLERS: EXPORT
  // ==========================================
  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const filename = await exportFinanceToExcel({
        actor: currentUser,
        entries,
        salaries,
        invoices,
        companies,
        clients,
        projects,
      });
      showToast(`تم تصدير ملف التقرير المالي (${filename}) بنجاح`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تصدير ملف Excel', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  // ==========================================
  // HANDLERS: ENTRIES CRUD + REVIEW + DISBURSE
  // ==========================================
  const openCreateEntryModal = (
    presetType: FinanceEntryType = 'income',
    presetCompany?: string,
    presetDate?: string
  ) => {
    const defaultCid =
      presetCompany && presetCompany !== 'all'
        ? presetCompany
        : isGroupView
        ? entryCompanyFilter !== 'all'
          ? entryCompanyFilter
          : defaultWriteCompanyId
        : defaultWriteCompanyId;

    setEditingEntry(null);
    setEntryCompanyId(defaultCid);
    setEntryType(presetType);
    setEntryCategory(getDefaultCategoryForType(presetType));
    setEntryTitle('');
    setEntryAmount('');
    setEntryDate(presetDate || formatLocalDate(new Date()));
    setEntryStatus(presetType === 'withdrawal' ? 'pending' : 'paid');
    setEntryReason(presetType === 'withdrawal' ? FINANCE_WITHDRAWAL_REASONS[0] : '');
    setEntryEmployeeId('');
    setEntryResponsiblePerson(
      presetType === 'withdrawal' ? currentUser?.displayName || '' : ''
    );
    setEntryDisbursedAt(formatLocalDate(new Date()));
    setEntryClientId('');
    setEntryProjectId('');
    setEntryPaymentMethod('تحويل بنكي');
    setEntryNotes('');
    setIsEntryModalOpen(true);
  };

  const openEditEntryModal = (entry: FinanceEntry) => {
    setEditingEntry(entry);
    setEntryCompanyId(entry.companyId);
    setEntryType(entry.type);
    setEntryCategory(entry.category);
    setEntryTitle(entry.title);
    setEntryAmount(String(entry.amount));
    setEntryDate((entry.date || formatLocalDate(new Date())).slice(0, 10));
    setEntryStatus(entry.status);
    setEntryReason(entry.reason || '');
    setEntryEmployeeId(entry.employeeId || '');
    setEntryResponsiblePerson(entry.responsiblePerson || '');
    setEntryDisbursedAt((entry.disbursedAt || entry.date || formatLocalDate(new Date())).slice(0, 10));
    setEntryClientId(entry.clientId || '');
    setEntryProjectId(entry.projectId || '');
    setEntryPaymentMethod(entry.paymentMethod || 'تحويل بنكي');
    setEntryNotes(entry.notes || '');
    setIsEntryModalOpen(true);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const numericAmount = Number(entryAmount);
    if (!entryTitle.trim()) {
      showToast('يرجى إدخال عنوان أو بيان الحركة المالية', 'error');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      showToast('يرجى إدخال مبلغ صحيح أكبر من صفر', 'error');
      return;
    }
    if (entryType === 'withdrawal') {
      if (!entryReason.trim()) {
        showToast('يرجى إدخال سبب المسحوب', 'error');
        return;
      }
      if (!entryResponsiblePerson.trim()) {
        showToast('يرجى تحديد الشخص المسؤول عن المسحوب', 'error');
        return;
      }
    }

    setIsSavingEntry(true);
    try {
      const payloadCommon = {
        type: entryType,
        category: entryCategory.trim() || getDefaultCategoryForType(entryType),
        title: entryTitle.trim(),
        amount: numericAmount,
        currency: FINANCE_PRIMARY_CURRENCY,
        date: entryDate,
        status: entryStatus,
        reason: entryType === 'withdrawal' || entryReason.trim() ? entryReason.trim() || undefined : undefined,
        employeeId: entryType === 'withdrawal' ? entryEmployeeId || undefined : undefined,
        responsiblePerson:
          entryType === 'withdrawal' || entryResponsiblePerson.trim()
            ? entryResponsiblePerson.trim() || undefined
            : undefined,
        disbursedAt:
          entryType === 'withdrawal' && entryStatus === 'paid'
            ? entryDisbursedAt || entryDate
            : undefined,
        clientId: entryClientId || undefined,
        projectId: entryProjectId || undefined,
        paymentMethod: entryPaymentMethod.trim() || undefined,
        notes: entryNotes.trim() || undefined,
      };

      if (editingEntry) {
        await DataService.updateFinanceEntry(
          editingEntry.id,
          { companyId: editingEntry.companyId, ...payloadCommon },
          currentUser
        );
        showToast('تم تحديث الحركة المالية بنجاح', 'success');
      } else {
        await DataService.createFinanceEntry(
          { companyId: entryCompanyId, ...payloadCommon },
          currentUser
        );
        showToast(
          entryType === 'withdrawal' && entryStatus !== 'paid'
            ? 'تم تسجيل المسحوب (قيد الانتظار — لن يُخصم من الرصيد إلا عند الصرف الفعلي)'
            : 'تم تسجيل الحركة المالية بنجاح',
          'success'
        );
      }
      setIsEntryModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الحركة المالية', 'error');
    } finally {
      setIsSavingEntry(false);
    }
  };

  const handleExecuteWithdrawal = async (entry: FinanceEntry) => {
    if (!currentUser) return;
    setDisbursingWithdrawalId(entry.id);
    try {
      const today = formatLocalDate(new Date());
      await DataService.updateFinanceEntry(
        entry.id,
        {
          status: 'paid',
          disbursedAt: today,
        },
        currentUser
      );
      showToast(
        `تم تنفيذ الصرف الفعلي للمسحوب (${formatFinanceAmount(entry.amount)}) وخصمه من الرصيد المتاح`,
        'success'
      );
      setReviewingEntry(null);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تنفيذ صرف المسحوب', 'error');
    } finally {
      setDisbursingWithdrawalId(null);
    }
  };

  const handleApproveEntryReview = async (entry: FinanceEntry) => {
    if (!currentUser) return;
    setIsMarkingReviewed(true);
    try {
      await DataService.reviewFinanceEntry(entry.id, currentUser, entry.companyId);
      showToast('تم اعتماد مراجعة وتدقيق الحركة المالية بنجاح', 'success');
      setReviewingEntry(prev =>
        prev && prev.id === entry.id
          ? {
              ...prev,
              reviewedBy: currentUser.id,
              reviewedByName: currentUser.displayName || currentUser.email,
              reviewedAt: new Date().toISOString(),
            }
          : prev
      );
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر اعتماد المراجعة', 'error');
    } finally {
      setIsMarkingReviewed(false);
    }
  };

  // ==========================================
  // HANDLERS: FIXED RECURRING EXPENSES
  // ==========================================
  const openCreateFixedExpenseModal = (preset?: { title: string; category: string }) => {
    const defaultCid = isGroupView
      ? opExCompanyFilter !== 'all'
        ? opExCompanyFilter
        : defaultWriteCompanyId
      : defaultWriteCompanyId;

    setEditingFixedExpense(null);
    setFixedCompanyId(defaultCid);
    setFixedTitle(preset?.title || '');
    setFixedCategory(preset?.category || 'إيجار');
    setFixedEntryType('operating_expense');
    setFixedAmount('');
    setFixedDueDay('1');
    setFixedPaymentMethod('تحويل بنكي');
    setFixedIsActive(true);
    setFixedNotes('');
    setIsFixedModalOpen(true);
  };

  const openEditFixedExpenseModal = (item: FinanceFixedExpense) => {
    setEditingFixedExpense(item);
    setFixedCompanyId(item.companyId);
    setFixedTitle(item.title);
    setFixedCategory(item.category);
    setFixedEntryType(item.entryType === 'expense' ? 'expense' : 'operating_expense');
    setFixedAmount(String(item.amount));
    setFixedDueDay(String(item.dueDay || 1));
    setFixedPaymentMethod(item.paymentMethod || 'تحويل بنكي');
    setFixedIsActive(item.isActive !== false);
    setFixedNotes(item.notes || '');
    setIsFixedModalOpen(true);
  };

  const handleSaveFixedExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const numericAmount = Number(fixedAmount);
    if (!fixedTitle.trim()) {
      showToast('يرجى إدخال اسم المصروف الثابت (مثل إيجار المقر)', 'error');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      showToast('يرجى إدخال مبلغ شهري ثابت أكبر من صفر', 'error');
      return;
    }

    const parsedDue = Math.min(31, Math.max(1, Math.trunc(Number(fixedDueDay) || 1)));
    setIsSavingFixed(true);
    try {
      if (editingFixedExpense) {
        await DataService.updateFinanceFixedExpense(
          editingFixedExpense.id,
          {
            title: fixedTitle.trim(),
            category: fixedCategory.trim() || 'إيجار',
            entryType: fixedEntryType,
            amount: numericAmount,
            currency: FINANCE_PRIMARY_CURRENCY,
            dueDay: parsedDue,
            paymentMethod: fixedPaymentMethod.trim() || undefined,
            isActive: fixedIsActive,
            notes: fixedNotes.trim() || undefined,
          },
          currentUser
        );
        showToast('تم تحديث المصروف الثابت بنجاح', 'success');
      } else {
        await DataService.createFinanceFixedExpense(
          {
            companyId: fixedCompanyId,
            title: fixedTitle.trim(),
            category: fixedCategory.trim() || 'إيجار',
            entryType: fixedEntryType,
            amount: numericAmount,
            currency: FINANCE_PRIMARY_CURRENCY,
            dueDay: parsedDue,
            paymentMethod: fixedPaymentMethod.trim() || undefined,
            isActive: fixedIsActive,
            notes: fixedNotes.trim() || undefined,
          },
          currentUser
        );
        showToast('تم حفظ المصروف الثابت الشهري بنجاح', 'success');
      }
      setIsFixedModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ المصروف الثابت', 'error');
    } finally {
      setIsSavingFixed(false);
    }
  };

  const handleToggleFixedExpenseActive = async (item: FinanceFixedExpense) => {
    if (!currentUser) return;
    setTogglingFixedId(item.id);
    try {
      await DataService.updateFinanceFixedExpense(
        item.id,
        { isActive: !item.isActive },
        currentUser
      );
      showToast(
        item.isActive
          ? `تم إيقاف المصروف الثابت "${item.title}" مؤقتاً`
          : `تم تفعيل المصروف الثابت "${item.title}"`,
        'success'
      );
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث حالة المصروف الثابت', 'error');
    } finally {
      setTogglingFixedId(null);
    }
  };

  const handleGenerateMonthlyFixedExpenses = async (fixedExpenseIds?: string[]) => {
    if (!currentUser) return;
    const targetMonth = fixedGenMonth || getCurrentMonthYM();
    const targetCid = isGroupView
      ? opExCompanyFilter !== 'all'
        ? opExCompanyFilter
        : null
      : activeCompanyId;

    setIsGeneratingFixed(true);
    try {
      const result = await DataService.generateMonthlyFixedExpenses(
        targetMonth,
        targetCid,
        currentUser,
        { fixedExpenseIds, defaultStatus: 'pending' }
      );
      if (result.createdCount === 0) {
        showToast(
          `جميع المصاريف الثابتة النشطة لشهر ${targetMonth} مُولّدة بالفعل`,
          'info'
        );
      } else {
        showToast(
          `تم توليد ${result.createdCount} مصروف ثابت لشهر ${targetMonth} (بانتظار الدفع لتُخصم من الرصيد عند السداد)`,
          'success'
        );
        onRefresh();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر توليد المصاريف الثابتة', 'error');
    } finally {
      setIsGeneratingFixed(false);
    }
  };

  const handleMarkPendingEntryPaid = async (entry: FinanceEntry) => {
    if (!currentUser) return;
    setPayingEntryId(entry.id);
    try {
      await DataService.updateFinanceEntry(
        entry.id,
        {
          status: 'paid',
          disbursedAt: formatLocalDate(new Date()),
        },
        currentUser
      );
      showToast(
        `تم سداد "${entry.title}" (${formatFinanceAmount(entry.amount, entry.currency)}) وخصمه من الرصيد المتاح`,
        'success'
      );
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تنفيذ سداد المصروف', 'error');
    } finally {
      setPayingEntryId(null);
    }
  };

  // ==========================================
  // HANDLERS: SALARIES CRUD + BULK GENERATE
  // ==========================================
  const resolveEmployeeDefaultBaseSalary = (empId: string): { baseSalary: number; currency: string } => {
    const profile = salaryProfileByEmployeeId[empId];
    if (profile) {
      return { baseSalary: profile.baseSalary, currency: FINANCE_PRIMARY_CURRENCY };
    }
    const prev = salaries
      .filter(s => s.employeeId === empId)
      .sort((a, b) => b.month.localeCompare(a.month))[0];
    return { baseSalary: prev?.baseSalary ?? 0, currency: FINANCE_PRIMARY_CURRENCY };
  };

  const handleGenerateMonthlySalaries = async () => {
    if (!currentUser) return;
    const targetMonth = salaryMonthFilter || getCurrentMonthYM();
    const targetCompanyIds = isGroupView
      ? salaryCompanyFilter !== 'all'
        ? [salaryCompanyFilter]
        : subsidiaries.map(s => s.id)
      : [defaultWriteCompanyId];

    const eligibleEmployees = employees.filter(
      emp =>
        isActiveStatus(emp.status) &&
        emp.companyId &&
        emp.companyId !== PARENT_COMPANY_ID &&
        targetCompanyIds.includes(emp.companyId)
    );

    if (eligibleEmployees.length === 0) {
      showToast('لا يوجد موظفون نشطون في النطاق المحدد لتوليد الرواتب', 'info');
      return;
    }

    setIsGeneratingSalaries(true);
    let createdCount = 0;

    try {
      for (const emp of eligibleEmployees) {
        const alreadyExists = salaries.some(
          s => s.employeeId === emp.id && s.month === targetMonth
        );
        if (alreadyExists) continue;

        const profile = salaryProfileByEmployeeId[emp.id];
        const prevSalaries = salaries
          .filter(s => s.employeeId === emp.id && s.month < targetMonth)
          .sort((a, b) => b.month.localeCompare(a.month));
        const resolvedBase = profile ? profile.baseSalary : (prevSalaries[0]?.baseSalary ?? 0);

        await DataService.createFinanceSalary(
          {
            companyId: emp.companyId || defaultWriteCompanyId,
            employeeId: emp.id,
            employeeName: emp.displayName || emp.fullName || emp.email,
            month: targetMonth,
            baseSalary: resolvedBase,
            bonus: 0,
            deductions: 0,
            currency: FINANCE_PRIMARY_CURRENCY,
            status: 'pending',
          },
          currentUser
        );
        createdCount += 1;
      }

      if (createdCount === 0) {
        showToast(`جميع الموظفين النشطين لديهم سجل راتب لشهر ${targetMonth} بالفعل`, 'info');
      } else {
        showToast(`تم توليد ${createdCount} سجل راتب لشهر ${targetMonth} بنجاح`, 'success');
        onRefresh();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر توليد رواتب الشهر', 'error');
    } finally {
      setIsGeneratingSalaries(false);
    }
  };

  const openProfileModalForEmployee = (emp?: User) => {
    const cid = emp?.companyId
      ? emp.companyId
      : isGroupView
      ? salaryCompanyFilter !== 'all'
        ? salaryCompanyFilter
        : defaultWriteCompanyId
      : defaultWriteCompanyId;
    const cidEmployees = employees.filter(u => isActiveStatus(u.status) && u.companyId === cid);
    const chosenEmp = emp || cidEmployees[0];
    const defaults = chosenEmp
      ? resolveEmployeeDefaultBaseSalary(chosenEmp.id)
      : { baseSalary: 0, currency: FINANCE_PRIMARY_CURRENCY };
    const existingProfile = chosenEmp ? salaryProfileByEmployeeId[chosenEmp.id] : undefined;

    setProfileCompanyId(cid);
    setProfileEmployeeId(chosenEmp?.id || '');
    setProfileBaseSalary(String(defaults.baseSalary));
    setProfileNotes(existingProfile?.notes || '');
    setProfileSyncPending(true);
    setIsProfileModalOpen(true);
  };

  const handleSaveSalaryProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const emp = employees.find(u => u.id === profileEmployeeId && u.companyId === profileCompanyId);
    if (!emp) {
      showToast('يرجى اختيار موظف ينتمي إلى نفس الشركة', 'error');
      return;
    }
    const baseNum = Number(profileBaseSalary);
    if (!Number.isFinite(baseNum) || baseNum < 0) {
      showToast('يرجى إدخال قيمة راتب ثابت صحيحة', 'error');
      return;
    }

    setIsSavingProfile(true);
    try {
      await DataService.upsertFinanceSalaryProfile(
        {
          companyId: profileCompanyId,
          employeeId: emp.id,
          employeeName: emp.displayName || emp.fullName || emp.email,
          baseSalary: baseNum,
          currency: FINANCE_PRIMARY_CURRENCY,
          notes: profileNotes.trim() || undefined,
        },
        currentUser,
        { syncPendingSalaries: profileSyncPending }
      );
      showToast(`تم حفظ الراتب الثابت للموظف "${emp.displayName}" بنجاح`, 'success');
      setIsProfileModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الراتب الثابت', 'error');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const openCreateSalaryModal = () => {
    const cid = isGroupView
      ? salaryCompanyFilter !== 'all'
        ? salaryCompanyFilter
        : defaultWriteCompanyId
      : defaultWriteCompanyId;
    const cidEmployees = employees.filter(
      emp => isActiveStatus(emp.status) && emp.companyId === cid
    );
    const firstEmp = cidEmployees[0];
    const defaults = firstEmp
      ? resolveEmployeeDefaultBaseSalary(firstEmp.id)
      : { baseSalary: 0, currency: FINANCE_PRIMARY_CURRENCY };

    setEditingSalary(null);
    setSalaryCompanyId(cid);
    setSalaryEmployeeId(firstEmp?.id || '');
    setSalaryMonth(salaryMonthFilter || getCurrentMonthYM());
    setSalaryBase(String(defaults.baseSalary));
    setSalaryBonus('0');
    setSalaryDeductions('0');
    setSalaryStatus('pending');
    setSalaryPaidAt(formatLocalDate(new Date()));
    setSalaryNotes('');
    setSalarySyncEntry(true);
    setSalarySaveAsFixed(true);
    setIsSalaryModalOpen(true);
  };

  const openEditSalaryModal = (sal: FinanceSalary) => {
    setEditingSalary(sal);
    setSalaryCompanyId(sal.companyId);
    setSalaryEmployeeId(sal.employeeId);
    setSalaryMonth(sal.month);
    setSalaryBase(String(sal.baseSalary));
    setSalaryBonus(String(sal.bonus));
    setSalaryDeductions(String(sal.deductions));
    setSalaryStatus(sal.status);
    setSalaryPaidAt((sal.paidAt || formatLocalDate(new Date())).slice(0, 10));
    setSalaryNotes(sal.notes || '');
    setSalarySyncEntry(true);
    setSalarySaveAsFixed(false);
    setIsSalaryModalOpen(true);
  };

  const handleSaveSalary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const emp = employees.find(u => u.id === salaryEmployeeId && u.companyId === salaryCompanyId);
    if (!emp) {
      showToast('يرجى اختيار موظف ينتمي إلى نفس الشركة', 'error');
      return;
    }

    const baseVal = Number(salaryBase) || 0;
    setIsSavingSalary(true);
    try {
      if (editingSalary) {
        await DataService.updateFinanceSalary(
          editingSalary.id,
          {
            companyId: editingSalary.companyId,
            employeeId: emp.id,
            employeeName: emp.displayName || emp.fullName || emp.email,
            month: salaryMonth,
            baseSalary: baseVal,
            bonus: Number(salaryBonus) || 0,
            deductions: Number(salaryDeductions) || 0,
            currency: FINANCE_PRIMARY_CURRENCY,
            status: salaryStatus,
            paidAt: salaryStatus === 'paid' ? salaryPaidAt : undefined,
            notes: salaryNotes.trim() || undefined,
          },
          currentUser,
          { syncFinanceEntry: salarySyncEntry }
        );
        if (salarySaveAsFixed) {
          await DataService.upsertFinanceSalaryProfile(
            {
              companyId: editingSalary.companyId,
              employeeId: emp.id,
              employeeName: emp.displayName || emp.fullName || emp.email,
              baseSalary: baseVal,
              currency: FINANCE_PRIMARY_CURRENCY,
            },
            currentUser
          );
        }
        showToast('تم تحديث سجل الراتب بنجاح', 'success');
      } else {
        await DataService.createFinanceSalary(
          {
            companyId: salaryCompanyId,
            employeeId: emp.id,
            employeeName: emp.displayName || emp.fullName || emp.email,
            month: salaryMonth,
            baseSalary: baseVal,
            bonus: Number(salaryBonus) || 0,
            deductions: Number(salaryDeductions) || 0,
            currency: FINANCE_PRIMARY_CURRENCY,
            status: salaryStatus,
            paidAt: salaryStatus === 'paid' ? salaryPaidAt : undefined,
            notes: salaryNotes.trim() || undefined,
          },
          currentUser,
          { syncFinanceEntry: salarySyncEntry }
        );
        if (salarySaveAsFixed) {
          await DataService.upsertFinanceSalaryProfile(
            {
              companyId: salaryCompanyId,
              employeeId: emp.id,
              employeeName: emp.displayName || emp.fullName || emp.email,
              baseSalary: baseVal,
              currency: FINANCE_PRIMARY_CURRENCY,
            },
            currentUser
          );
        }
        showToast('تم إضافة سجل الراتب بنجاح', 'success');
      }
      setIsSalaryModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ سجل الراتب', 'error');
    } finally {
      setIsSavingSalary(false);
    }
  };

  const handleConfirmPaySalary = async () => {
    if (!currentUser || !payingSalary) return;
    setIsMarkingSalaryPaid(true);
    try {
      await DataService.updateFinanceSalary(
        payingSalary.id,
        {
          status: 'paid',
          paidAt: paySalaryDate || formatLocalDate(new Date()),
        },
        currentUser,
        { syncFinanceEntry: paySalarySyncEntry }
      );
      showToast(`تم تسجيل صرف راتب "${payingSalary.employeeName}" بنجاح`, 'success');
      setPayingSalary(null);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل صرف الراتب', 'error');
    } finally {
      setIsMarkingSalaryPaid(false);
    }
  };

  // ==========================================
  // HANDLERS: INVOICES CRUD + PAYMENT / SETTLE
  // ==========================================
  const openCreateInvoiceModal = (presetDirection: FinanceInvoiceDirection = 'outgoing') => {
    const cid = isGroupView
      ? invoiceCompanyFilter !== 'all'
        ? invoiceCompanyFilter
        : defaultWriteCompanyId
      : defaultWriteCompanyId;
    const cidClients = clients.filter(c => c.companyId === cid);
    const today = formatLocalDate(new Date());
    const due = new Date();
    due.setDate(due.getDate() + 14);

    setEditingInvoice(null);
    setInvDirection(presetDirection);
    setInvCompanyId(cid);
    setInvNumber(suggestNextInvoiceNumber(invoices, cid, new Date().getFullYear(), presetDirection));
    setInvClientId(presetDirection === 'outgoing' ? cidClients[0]?.id || '' : '');
    setInvVendorName('');
    setInvDescription('');
    setInvProjectId('');
    setInvIssueDate(today);
    setInvDueDate(formatLocalDate(due));
    setInvPaidAt(today);
    setInvItems([{ description: '', quantity: 1, unitPrice: 0 }]);
    setInvTaxPercent('0');
    setInvAmountPaid('0');
    setInvStatus('sent');
    setInvNotes('');
    setInvSyncEntry(true);
    setIsInvoiceModalOpen(true);
  };

  const openEditInvoiceModal = (inv: FinanceInvoice) => {
    const dir = getInvoiceDirection(inv);
    setEditingInvoice(inv);
    setInvDirection(dir);
    setInvCompanyId(inv.companyId);
    setInvNumber(inv.invoiceNumber);
    setInvClientId(inv.clientId || '');
    setInvVendorName(dir === 'incoming' ? inv.clientName : '');
    setInvDescription(inv.description || '');
    setInvProjectId(inv.projectId || '');
    setInvIssueDate((inv.issueDate || formatLocalDate(new Date())).slice(0, 10));
    setInvDueDate((inv.dueDate || formatLocalDate(new Date())).slice(0, 10));
    setInvPaidAt((inv.paidAt || formatLocalDate(new Date())).slice(0, 10));
    setInvItems(
      inv.items.length > 0
        ? inv.items.map(i => ({ ...i }))
        : [{ description: '', quantity: 1, unitPrice: 0 }]
    );
    setInvTaxPercent(String(inv.taxPercent ?? 0));
    setInvAmountPaid(String(inv.amountPaid ?? 0));
    setInvStatus(inv.status);
    setInvNotes(inv.notes || '');
    setInvSyncEntry(true);
    setIsInvoiceModalOpen(true);
  };

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;

    let resolvedClientId: string | undefined;
    let resolvedPartyName = '';

    if (invDirection === 'outgoing') {
      const client = clients.find(c => c.id === invClientId && c.companyId === invCompanyId);
      if (!client) {
        showToast('يرجى اختيار عميل صالح ينتمي إلى نفس الشركة للفاتورة الصادرة', 'error');
        return;
      }
      resolvedClientId = client.id;
      resolvedPartyName = client.name;
    } else {
      const matchedClient = invClientId
        ? clients.find(c => c.id === invClientId && c.companyId === invCompanyId)
        : undefined;
      resolvedClientId = matchedClient?.id;
      resolvedPartyName = (invVendorName || matchedClient?.name || '').trim();
      if (!resolvedPartyName) {
        showToast('يرجى إدخال اسم المورد أو الجهة للفاتورة الواردة', 'error');
        return;
      }
    }

    const cleanItems = invItems
      .map(i => ({
        description: i.description.trim(),
        quantity: Number(i.quantity) || 0,
        unitPrice: Number(i.unitPrice) || 0,
      }))
      .filter(i => i.description.length > 0 && i.quantity > 0);

    if (cleanItems.length === 0) {
      showToast('يرجى إضافة بند واحد صالح على الأقل مع الكمية والوصف', 'error');
      return;
    }

    const { total: computedTotal } = computeInvoiceTotals(cleanItems, Number(invTaxPercent) || 0);
    const effectivePaidAmount =
      invStatus === 'paid' && (Number(invAmountPaid) || 0) <= 0
        ? computedTotal
        : Number(invAmountPaid) || 0;

    setIsSavingInvoice(true);
    try {
      const payloadCommon = {
        direction: invDirection,
        invoiceNumber: invNumber.trim(),
        clientId: resolvedClientId,
        clientName: resolvedPartyName,
        description: invDescription.trim() || cleanItems.map(i => i.description).join('، '),
        projectId: invProjectId || undefined,
        issueDate: invIssueDate,
        dueDate: invDueDate,
        paidAt: effectivePaidAmount > 0 ? invPaidAt || formatLocalDate(new Date()) : undefined,
        items: cleanItems,
        taxPercent: Number(invTaxPercent) || 0,
        amountPaid: effectivePaidAmount,
        currency: FINANCE_PRIMARY_CURRENCY,
        status: invStatus,
        notes: invNotes.trim() || undefined,
      };

      if (editingInvoice) {
        await DataService.updateFinanceInvoice(
          editingInvoice.id,
          { companyId: editingInvoice.companyId, ...payloadCommon },
          currentUser,
          { syncFinanceEntry: invSyncEntry }
        );
        showToast('تم تحديث الفاتورة بنجاح', 'success');
      } else {
        await DataService.createFinanceInvoice(
          { companyId: invCompanyId, ...payloadCommon },
          currentUser,
          { syncFinanceEntry: invSyncEntry }
        );
        showToast('تم إنشاء الفاتورة بنجاح', 'success');
      }
      setIsInvoiceModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الفاتورة', 'error');
    } finally {
      setIsSavingInvoice(false);
    }
  };

  const openRecordPaymentModal = (inv: FinanceInvoice) => {
    const remaining = Math.max(0, roundCurrency((Number(inv.total) || 0) - (Number(inv.amountPaid) || 0)));
    setPaymentModalInvoice(inv);
    setPaymentAddAmount(String(remaining > 0 ? remaining : 0));
    setPaymentSyncEntry(true);
  };

  const handleConfirmRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !paymentModalInvoice) return;
    const added = roundCurrency(Number(paymentAddAmount));
    if (!Number.isFinite(added) || added <= 0) {
      showToast('يرجى إدخال مبلغ دفعة صحيح أكبر من صفر', 'error');
      return;
    }

    const total = Number(paymentModalInvoice.total) || 0;
    const nextPaid = roundCurrency(Math.min(total, (Number(paymentModalInvoice.amountPaid) || 0) + added));
    setIsRecordingPayment(true);
    try {
      await DataService.updateFinanceInvoice(
        paymentModalInvoice.id,
        {
          amountPaid: nextPaid,
          status: nextPaid >= total ? 'paid' : 'partial',
          paidAt: formatLocalDate(new Date()),
        },
        currentUser,
        { syncFinanceEntry: paymentSyncEntry }
      );
      showToast(`تم تسجيل الدفعة للفاتورة ${paymentModalInvoice.invoiceNumber} بنجاح`, 'success');
      setPaymentModalInvoice(null);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل الدفعة', 'error');
    } finally {
      setIsRecordingPayment(false);
    }
  };

  const handleQuickMarkInvoicePaid = async (inv: FinanceInvoice) => {
    if (!currentUser) return;
    setSettlingInvoiceId(inv.id);
    try {
      await DataService.updateFinanceInvoice(
        inv.id,
        {
          amountPaid: Number(inv.total) || 0,
          status: 'paid',
          paidAt: formatLocalDate(new Date()),
        },
        currentUser,
        { syncFinanceEntry: true }
      );
      showToast(`تم تحديد الفاتورة ${inv.invoiceNumber} كمسددة بالكامل`, 'success');
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تحديث حالة الفاتورة', 'error');
    } finally {
      setSettlingInvoiceId(null);
    }
  };

  // ==========================================
  // HANDLERS: DELETE CONFIRMATION
  // ==========================================
  const handleConfirmDelete = async () => {
    if (!currentUser || !deleteTarget) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.kind === 'entry') {
        await DataService.deleteFinanceEntry(
          deleteTarget.item.id,
          currentUser,
          deleteTarget.item.companyId
        );
        showToast('تم حذف الحركة المالية بنجاح', 'success');
      } else if (deleteTarget.kind === 'salary') {
        await DataService.deleteFinanceSalary(
          deleteTarget.item.id,
          currentUser,
          deleteTarget.item.companyId
        );
        showToast('تم حذف سجل الراتب بنجاح', 'success');
      } else if (deleteTarget.kind === 'fixed_expense') {
        await DataService.deleteFinanceFixedExpense(
          deleteTarget.item.id,
          currentUser,
          deleteTarget.item.companyId
        );
        showToast('تم حذف المصروف الثابت الشهري بنجاح', 'success');
      } else {
        await DataService.deleteFinanceInvoice(
          deleteTarget.item.id,
          currentUser,
          deleteTarget.item.companyId
        );
        showToast('تم حذف الفاتورة بنجاح', 'success');
      }
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر الحذف', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  // Scoped modal option lists
  const entryModalClients = clients.filter(c => c.companyId === entryCompanyId);
  const entryModalProjects = projects.filter(
    p => p.companyId === entryCompanyId && (!entryClientId || p.clientId === entryClientId)
  );
  const entryModalEmployees = employees.filter(
    emp => isActiveStatus(emp.status) && emp.companyId === entryCompanyId
  );
  const salaryModalEmployees = employees.filter(
    emp => isActiveStatus(emp.status) && emp.companyId === salaryCompanyId
  );
  const salaryPreviewNet = computeSalaryNet(
    Number(salaryBase) || 0,
    Number(salaryBonus) || 0,
    Number(salaryDeductions) || 0
  );
  const invoiceModalClients = clients.filter(c => c.companyId === invCompanyId);
  const invoiceModalProjects = projects.filter(
    p => p.companyId === invCompanyId && (!invClientId || p.clientId === invClientId)
  );
  const invoicePreviewTotals = computeInvoiceTotals(invItems, Number(invTaxPercent) || 0);

  return (
    <div id="finance-view" className="space-y-6" dir="rtl">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            الأموال والحسابات — {activeCompany.name}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            النظام المالي الموحد (جنيه مصري): الإيرادات اليومية والشهرية، المصاريف التشغيلية، المسحوبات الفعلية، الرواتب، والفواتير الصادرة والواردة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            id="btn-finance-export-excel"
            size="sm"
            variant="outline"
            isLoading={isExporting}
            leftIcon={<FileSpreadsheet className="w-4 h-4 text-emerald-600" />}
            onClick={handleExportExcel}
          >
            تصدير إلى Excel
          </Button>
          <Button
            id="btn-finance-import-excel"
            size="sm"
            variant="outline"
            leftIcon={<Upload className="w-4 h-4 text-slate-600" />}
            onClick={() => setIsImportModalOpen(true)}
          >
            استيراد من Excel
          </Button>
          {activeTab === 'overview' && (
            <Button
              id="btn-finance-add-entry"
              size="sm"
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => openCreateEntryModal('income')}
            >
              إضافة حركة مالية
            </Button>
          )}
          {activeTab === 'revenues' && (
            <Button
              id="btn-finance-add-revenue"
              size="sm"
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => openCreateEntryModal('income', revenueCompanyScope, revenueSelectedDay || undefined)}
            >
              تسجيل إيراد يومي
            </Button>
          )}
          {activeTab === 'operating_expenses' && (
            <>
              <Button
                id="btn-finance-add-fixed-expense"
                size="sm"
                variant="outline"
                leftIcon={<Repeat className="w-4 h-4 text-emerald-700" />}
                onClick={() => openCreateFixedExpenseModal()}
              >
                إضافة مصروف ثابت (إيجار...)
              </Button>
              <Button
                id="btn-finance-add-opex"
                size="sm"
                variant="primary"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={() => openCreateEntryModal('operating_expense', opExCompanyFilter)}
              >
                إضافة مصروف تشغيلي
              </Button>
            </>
          )}
          {activeTab === 'withdrawals' && (
            <Button
              id="btn-finance-add-withdrawal"
              size="sm"
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => openCreateEntryModal('withdrawal', wdCompanyFilter)}
            >
              تسجيل مسحوب جديد
            </Button>
          )}
          {activeTab === 'salaries' && (
            <>
              <Button
                id="btn-finance-set-fixed-salary"
                size="sm"
                variant="outline"
                leftIcon={<Edit2 className="w-4 h-4 text-emerald-700" />}
                onClick={() => openProfileModalForEmployee()}
              >
                تعيين / تعديل راتب ثابت
              </Button>
              <Button
                id="btn-finance-add-salary"
                size="sm"
                variant="primary"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={openCreateSalaryModal}
              >
                إضافة راتب شهري
              </Button>
            </>
          )}
          {activeTab === 'invoices' && (
            <>
              <Button
                id="btn-finance-add-incoming-invoice"
                size="sm"
                variant="outline"
                leftIcon={<ArrowDownLeft className="w-4 h-4 text-orange-600" />}
                onClick={() => openCreateInvoiceModal('incoming')}
              >
                فاتورة واردة
              </Button>
              <Button
                id="btn-finance-add-invoice"
                size="sm"
                variant="primary"
                leftIcon={<ArrowUpRight className="w-4 h-4" />}
                onClick={() => openCreateInvoiceModal('outgoing')}
              >
                فاتورة صادرة
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Overview KPI Cards (Exact 6-card Grid) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Card
          className="p-5 flex items-start justify-between gap-3 cursor-pointer hover:border-emerald-200 transition-colors"
          onClick={() => setActiveTab('revenues')}
        >
          <div>
            <p className="text-xs font-semibold text-slate-500">الإيرادات المحصلة</p>
            <p className="text-lg font-extrabold text-emerald-700 mt-1.5 tabular-nums">
              {formatFinanceAmount(overview.totalIncome)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              اليوم: {formatFinanceAmount(overview.todayIncome)} • الشهر:{' '}
              {formatFinanceAmount(overview.currentMonthIncome)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
        </Card>

        <Card
          className="p-5 flex items-start justify-between gap-3 cursor-pointer hover:border-slate-300 transition-colors"
          onClick={() => setActiveTab('overview')}
        >
          <div>
            <p className="text-xs font-semibold text-slate-500">صافي الرصيد الفعلي المتاح</p>
            <p
              className={`text-lg font-extrabold mt-1.5 tabular-nums ${
                overview.netBalance >= 0 ? 'text-slate-900' : 'text-rose-700'
              }`}
            >
              {formatFinanceAmount(overview.netBalance)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              بعد المنصرف فعلياً فقط • معلق (غير مخصوم): {formatFinanceAmount(overview.pendingAmount)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
        </Card>

        <Card
          className="p-5 flex items-start justify-between gap-3 cursor-pointer hover:border-orange-200 transition-colors"
          onClick={() => setActiveTab('operating_expenses')}
        >
          <div>
            <p className="text-xs font-semibold text-slate-500">المصاريف التشغيلية والثابتة</p>
            <p className="text-lg font-extrabold text-orange-700 mt-1.5 tabular-nums">
              {formatFinanceAmount(overview.totalOperatingExpense)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              معلق: {formatFinanceAmount(overview.pendingOperatingExpense)} • ثابت شهري:{' '}
              {formatFinanceAmount(overviewFixedSummary.monthlyCommittedTotal)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
            <TrendingDown className="w-5 h-5" />
          </div>
        </Card>

        <Card
          className="p-5 flex items-start justify-between gap-3 cursor-pointer hover:border-purple-200 transition-colors"
          onClick={() => setActiveTab('withdrawals')}
        >
          <div>
            <p className="text-xs font-semibold text-slate-500">المسحوبات</p>
            <p className="text-lg font-extrabold text-purple-700 mt-1.5 tabular-nums">
              {formatFinanceAmount(overview.totalWithdrawals)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              منصرفة فعلياً • قيد الانتظار (لا تُخصم):{' '}
              {formatFinanceAmount(overview.pendingWithdrawals)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5" />
          </div>
        </Card>

        <Card
          className="p-5 flex items-start justify-between gap-3 cursor-pointer hover:border-blue-200 transition-colors"
          onClick={() => setActiveTab('salaries')}
        >
          <div>
            <p className="text-xs font-semibold text-slate-500">الرواتب الشهرية</p>
            <p className="text-lg font-extrabold text-slate-900 mt-1.5 tabular-nums">
              {formatFinanceAmount(overview.currentMonthPayrollTotal)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              مصروف: {formatFinanceAmount(overview.currentMonthPayrollPaid)} • متبقي:{' '}
              {formatFinanceAmount(overview.currentMonthPayrollPending)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
        </Card>

        <Card
          className="p-5 flex items-start justify-between gap-3 cursor-pointer hover:border-amber-200 transition-colors"
          onClick={() => setActiveTab('invoices')}
        >
          <div>
            <p className="text-xs font-semibold text-slate-500">الفواتير (الصادرة والواردة)</p>
            <p className="text-lg font-extrabold text-amber-700 mt-1.5 tabular-nums">
              {formatFinanceAmount(overview.unpaidInvoicesAmount)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              صادرة غير مسددة: {formatFinanceAmount(overview.outgoingUnpaidAmount)} • واردة غير مسددة:{' '}
              {formatFinanceAmount(overview.incomingUnpaidAmount)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
        </Card>
      </div>

      {/* Internal Section Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200/80 w-full xl:w-fit">
        <button
          id="tab-finance-overview"
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'overview'
              ? 'bg-[#18181B] text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Wallet className="w-3.5 h-3.5" />
          <span>السجل الشامل ({scopedEntries.length})</span>
        </button>

        <button
          id="tab-finance-revenues"
          type="button"
          onClick={() => setActiveTab('revenues')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'revenues'
              ? 'bg-[#18181B] text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <TrendingUp className="w-3.5 h-3.5" />
          <span>الإيرادات</span>
        </button>

        <button
          id="tab-finance-opex"
          type="button"
          onClick={() => setActiveTab('operating_expenses')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'operating_expenses'
              ? 'bg-[#18181B] text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <TrendingDown className="w-3.5 h-3.5" />
          <span>التشغيلية والثابتة ({scopedFixedExpenses.length})</span>
        </button>

        <button
          id="tab-finance-withdrawals"
          type="button"
          onClick={() => setActiveTab('withdrawals')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'withdrawals'
              ? 'bg-[#18181B] text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <CreditCard className="w-3.5 h-3.5" />
          <span>المسحوبات</span>
        </button>

        <button
          id="tab-finance-salaries"
          type="button"
          onClick={() => setActiveTab('salaries')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'salaries'
              ? 'bg-[#18181B] text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>الرواتب ({scopedSalaries.length})</span>
        </button>

        <button
          id="tab-finance-invoices"
          type="button"
          onClick={() => setActiveTab('invoices')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'invoices'
              ? 'bg-[#18181B] text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>الفواتير ({scopedInvoices.length})</span>
        </button>

        <button
          id="tab-finance-reports"
          type="button"
          onClick={() => setActiveTab('reports')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'reports'
              ? 'bg-[#18181B] text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>التقارير وسجل العمليات</span>
        </button>
      </div>

      {/* ================================================================== */}
      {/* TAB 1: OVERVIEW / FULL LEDGER (السجل الشامل)                        */}
      {/* ================================================================== */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          <Card className="p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="relative">
                <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={entrySearch}
                  onChange={e => setEntrySearch(e.target.value)}
                  placeholder="بحث بالعنوان، السبب، المسؤول، التصنيف..."
                  className="w-full pr-10 pl-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-[#22C55E] focus:outline-none focus:ring-2 focus:ring-[#22C55E]/20 transition-all"
                />
              </div>

              {isGroupView && (
                <select
                  value={entryCompanyFilter}
                  onChange={e => setEntryCompanyFilter(e.target.value)}
                  className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
                >
                  <option value="all">جميع الشركات التابعة</option>
                  {subsidiaryOptions.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={entryTypeFilter}
                onChange={e => setEntryTypeFilter(e.target.value as 'all' | FinanceEntryType)}
                className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
              >
                <option value="all">جميع الأنواع</option>
                <option value="income">إيرادات</option>
                <option value="expense">مصروفات</option>
                <option value="operating_expense">مصاريف تشغيلية</option>
                <option value="withdrawal">مسحوبات</option>
              </select>

              <select
                value={entryStatusFilter}
                onChange={e => setEntryStatusFilter(e.target.value as 'all' | FinanceEntryStatus)}
                className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
              >
                <option value="all">جميع الحالات</option>
                <option value="paid">مدفوع / منصرف فعلياً</option>
                <option value="pending">قيد الانتظار (غير مخصوم)</option>
                <option value="overdue">متأخر</option>
                <option value="cancelled">ملغي</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-semibold text-slate-500">اليوم:</label>
                <input
                  type="date"
                  value={entryDayFilter}
                  onChange={e => setEntryDayFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 focus:bg-white focus:border-[#22C55E] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-semibold text-slate-500">الشهر:</label>
                <input
                  type="month"
                  value={entryMonthFilter}
                  onChange={e => setEntryMonthFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 focus:bg-white focus:border-[#22C55E] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-semibold text-slate-500">من:</label>
                <input
                  type="date"
                  value={entryStartDate}
                  onChange={e => setEntryStartDate(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 focus:bg-white focus:border-[#22C55E] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-semibold text-slate-500">إلى:</label>
                <input
                  type="date"
                  value={entryEndDate}
                  onChange={e => setEntryEndDate(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 focus:bg-white focus:border-[#22C55E] focus:outline-none"
                />
              </div>
              {(entrySearch ||
                entryCompanyFilter !== 'all' ||
                entryDayFilter ||
                entryMonthFilter ||
                entryStartDate ||
                entryEndDate ||
                entryTypeFilter !== 'all' ||
                entryStatusFilter !== 'all') && (
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={() => {
                    setEntrySearch('');
                    setEntryCompanyFilter('all');
                    setEntryDayFilter('');
                    setEntryMonthFilter('');
                    setEntryStartDate('');
                    setEntryEndDate('');
                    setEntryTypeFilter('all');
                    setEntryStatusFilter('all');
                  }}
                >
                  إعادة ضبط الفلاتر
                </Button>
              )}
            </div>
          </Card>

          {/* Filtered Summary Strip */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            <Card className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">الإيرادات المحصلة</p>
              <p className="text-sm font-extrabold text-emerald-700 mt-1 tabular-nums">
                {formatFinanceAmount(filteredEntriesSummary.totalIncome)}
              </p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">المصروفات المنفذة</p>
              <p className="text-sm font-extrabold text-rose-700 mt-1 tabular-nums">
                {formatFinanceAmount(filteredEntriesSummary.totalGeneralExpense)}
              </p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">المصاريف التشغيلية</p>
              <p className="text-sm font-extrabold text-orange-700 mt-1 tabular-nums">
                {formatFinanceAmount(filteredEntriesSummary.totalOperatingExpense)}
              </p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">المسحوبات المنصرفة</p>
              <p className="text-sm font-extrabold text-purple-700 mt-1 tabular-nums">
                {formatFinanceAmount(filteredEntriesSummary.totalWithdrawals)}
              </p>
            </Card>
            <Card className="p-3.5 col-span-2 md:col-span-1">
              <p className="text-[11px] font-semibold text-slate-500">الصافي الفعلي للفترة</p>
              <p
                className={`text-sm font-extrabold mt-1 tabular-nums ${
                  filteredEntriesSummary.netBalance >= 0 ? 'text-slate-900' : 'text-rose-700'
                }`}
              >
                {formatFinanceAmount(filteredEntriesSummary.netBalance)}
              </p>
              {filteredEntriesSummary.pendingAmount > 0 && (
                <p className="text-[10px] text-amber-700 mt-0.5 tabular-nums">
                  معلق غير مخصوم: {formatFinanceAmount(filteredEntriesSummary.pendingAmount)}
                </p>
              )}
            </Card>
          </div>

          {filteredEntries.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-6 h-6" />}
              title="لا توجد حركات مالية مطابقة"
              description="سجل الإيرادات والمصروفات أو عدّل الفلاتر لعرض الحركات المسجلة."
              action={
                <Button
                  size="sm"
                  variant="primary"
                  leftIcon={<Plus className="w-4 h-4" />}
                  onClick={() => openCreateEntryModal('income')}
                >
                  إضافة حركة مالية
                </Button>
              }
            />
          ) : (
            <>
              <Card className="hidden md:block overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4 font-bold">التاريخ</th>
                        <th className="py-3 px-4 font-bold">الشركة</th>
                        <th className="py-3 px-4 font-bold">النوع</th>
                        <th className="py-3 px-4 font-bold">العنوان / التفاصيل</th>
                        <th className="py-3 px-4 font-bold">المبلغ</th>
                        <th className="py-3 px-4 font-bold">الحالة</th>
                        <th className="py-3 px-4 font-bold">المراجعة</th>
                        <th className="py-3 px-4 font-bold text-center">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredEntries.map(entry => {
                        const comp = companyMap[entry.companyId];
                        const client = entry.clientId ? clientMap[entry.clientId] : undefined;
                        const project = entry.projectId ? projectMap[entry.projectId] : undefined;
                        return (
                          <tr key={entry.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-4 tabular-nums text-slate-600 whitespace-nowrap">
                              {(entry.date || '').slice(0, 10)}
                              {entry.type === 'withdrawal' && entry.disbursedAt && (
                                <div className="text-[10px] text-emerald-700">
                                  صُرف: {entry.disbursedAt.slice(0, 10)}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 font-semibold text-slate-800">
                              {comp?.name || entry.companyId}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${getEntryTypeBadgeClass(
                                  entry.type
                                )}`}
                              >
                                {getEntryTypeLabel(entry.type)}
                              </span>
                              <div className="text-[10px] text-slate-400 mt-0.5">{entry.category}</div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-bold text-slate-900">{entry.title}</div>
                              {entry.type === 'withdrawal' &&
                                (entry.reason || entry.responsiblePerson) && (
                                  <div className="text-[11px] text-purple-700">
                                    {entry.reason ? `السبب: ${entry.reason}` : ''}{' '}
                                    {entry.responsiblePerson
                                      ? `• المسؤول: ${entry.responsiblePerson}`
                                      : ''}
                                  </div>
                                )}
                              {(client || project) && (
                                <div className="text-[11px] text-slate-400">
                                  {client?.name}
                                  {client && project ? ' • ' : ''}
                                  {project?.name}
                                </div>
                              )}
                              {entry.sourceType && (
                                <span className="text-[10px] text-slate-400">
                                  {entry.sourceType === 'salary'
                                    ? 'مربوط بسجل رواتب'
                                    : entry.sourceType === 'fixed_expense'
                                    ? 'مصروف ثابت شهري'
                                    : 'مربوط بفاتورة'}
                                </span>
                              )}
                            </td>
                            <td
                              className={`py-3 px-4 font-extrabold tabular-nums whitespace-nowrap ${getEntryAmountTextClass(
                                entry.type
                              )}`}
                            >
                              {formatFinanceAmount(entry.amount, entry.currency)}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                  entry.status === 'paid'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : entry.status === 'overdue'
                                    ? 'bg-rose-50 text-rose-700'
                                    : entry.status === 'cancelled'
                                    ? 'bg-slate-100 text-slate-500'
                                    : 'bg-amber-50 text-amber-700'
                                }`}
                              >
                                {getEntryStatusLabel(entry.status, entry.type)}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              {entry.reviewedAt ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                                  <ShieldCheck className="w-3 h-3" />
                                  تمت المراجعة
                                </span>
                              ) : (
                                <span className="inline-flex px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-semibold">
                                  بانتظار التدقيق
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center justify-center gap-1">
                                {entry.type === 'withdrawal' && entry.status === 'pending' && (
                                  <button
                                    type="button"
                                    disabled={disbursingWithdrawalId === entry.id}
                                    onClick={() => handleExecuteWithdrawal(entry)}
                                    className="px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>صرف فعلي</span>
                                  </button>
                                )}
                                {entry.type !== 'withdrawal' &&
                                  entry.type !== 'income' &&
                                  entry.status === 'pending' && (
                                    <button
                                      type="button"
                                      disabled={payingEntryId === entry.id}
                                      onClick={() => handleMarkPendingEntryPaid(entry)}
                                      className="px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-3 h-3" />
                                      <span>دفع</span>
                                    </button>
                                  )}
                                <button
                                  type="button"
                                  title="مراجعة التفاصيل"
                                  onClick={() => setReviewingEntry(entry)}
                                  className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="تعديل"
                                  onClick={() => openEditEntryModal(entry)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="حذف"
                                  onClick={() => setDeleteTarget({ kind: 'entry', item: entry })}
                                  className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>

              <div className="grid grid-cols-1 gap-3 md:hidden">
                {filteredEntries.map(entry => (
                  <Card key={entry.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{entry.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {companyMap[entry.companyId]?.name || entry.companyId} • {entry.category} •{' '}
                          {(entry.date || '').slice(0, 10)}
                        </p>
                        {entry.type === 'withdrawal' && entry.responsiblePerson && (
                          <p className="text-[11px] text-purple-700 mt-0.5">
                            المسؤول: {entry.responsiblePerson}
                            {entry.reason ? ` (${entry.reason})` : ''}
                          </p>
                        )}
                      </div>
                      <span
                        className={`text-xs font-extrabold tabular-nums ${getEntryAmountTextClass(
                          entry.type
                        )}`}
                      >
                        {formatFinanceAmount(entry.amount, entry.currency)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                      <span className="text-[11px] font-semibold text-slate-600">
                        {getEntryTypeLabel(entry.type)} — {getEntryStatusLabel(entry.status, entry.type)}
                      </span>
                      <div className="flex items-center gap-1">
                        {entry.type === 'withdrawal' && entry.status === 'pending' && (
                          <Button
                            size="sm"
                            variant="primary"
                            isLoading={disbursingWithdrawalId === entry.id}
                            onClick={() => handleExecuteWithdrawal(entry)}
                          >
                            صرف فعلي
                          </Button>
                        )}
                        <Button size="sm" variant="outline" onClick={() => setReviewingEntry(entry)}>
                          مراجعة
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => openEditEntryModal(entry)}>
                          تعديل
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteTarget({ kind: 'entry', item: entry })}
                        >
                          حذف
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 2: REVENUES (DAILY -> MONTHLY ROLLUP + SALARY LINKAGE)         */}
      {/* ================================================================== */}
      {activeTab === 'revenues' && (
        <div className="space-y-4">
          <Card className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-600">الشهر:</label>
                <input
                  type="month"
                  value={revenueMonth}
                  onChange={e => {
                    setRevenueMonth(e.target.value);
                    setRevenueSelectedDay('');
                  }}
                  className="px-3.5 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 focus:bg-white focus:border-[#22C55E] focus:outline-none"
                />
              </div>

              {isGroupView && (
                <select
                  value={revenueCompanyFilter}
                  onChange={e => setRevenueCompanyFilter(e.target.value)}
                  className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
                >
                  <option value="all">جميع الشركات التابعة</option>
                  {subsidiaryOptions.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}

              {revenueSelectedDay && (
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  onClick={() => setRevenueSelectedDay('')}
                >
                  عرض الشهر بالكامل ({revenueSelectedDay})
                </Button>
              )}
            </div>

            <span className="text-[11px] text-slate-500 font-semibold">
              الإيراد الشهري يُحسب تلقائياً من مجموع الإيرادات اليومية ويرتبط مباشرة برواتب الشهر
            </span>
          </Card>

          {/* Daily -> Monthly -> Payroll Interconnected Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="p-4">
              <p className="text-[11px] font-semibold text-slate-500">
                الإيراد اليومي ({revenueSelectedDay || todayStr})
              </p>
              <p className="text-lg font-extrabold text-emerald-700 mt-1 tabular-nums">
                {formatFinanceAmount(selectedDayIncome)}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">يُضاف تلقائياً لإجمالي الشهر</p>
            </Card>

            <Card className="p-4">
              <p className="text-[11px] font-semibold text-slate-500">
                الإيراد الشهري التلقائي ({revenueMonth})
              </p>
              <p className="text-lg font-extrabold text-emerald-700 mt-1 tabular-nums">
                {formatFinanceAmount(monthlyRevenueReport.monthlyIncome)}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                مجموع {monthlyRevenueReport.daysWithActivity} يوم نشاط
              </p>
            </Card>

            <Card className="p-4">
              <p className="text-[11px] font-semibold text-slate-500">
                الرواتب الشهرية المرتبطة ({revenueMonth})
              </p>
              <p className="text-lg font-extrabold text-slate-900 mt-1 tabular-nums">
                {formatFinanceAmount(monthlyRevenueReport.monthlySalariesTotal)}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                مصروف: {formatFinanceAmount(monthlyRevenueReport.monthlySalariesPaid)} • متبقي:{' '}
                {formatFinanceAmount(monthlyRevenueReport.monthlySalariesPending)}
              </p>
            </Card>

            <Card className="p-4">
              <p className="text-[11px] font-semibold text-slate-500">
                صافي الشهر الفعلي (بعد الرواتب والتشغيل)
              </p>
              <p
                className={`text-lg font-extrabold mt-1 tabular-nums ${
                  monthlyRevenueReport.monthlyActualNetBalance >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {formatFinanceAmount(monthlyRevenueReport.monthlyActualNetBalance)}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                بعد المسحوبات المنصرفة ({formatFinanceAmount(monthlyRevenueReport.monthlyWithdrawalsPaid)})
              </p>
            </Card>
          </div>

          {/* Daily Rollup Table */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  التجميع اليومي لإيرادات شهر {revenueMonth}
                </h3>
              </div>
              <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                مجموع الشهر: {formatFinanceAmount(monthlyRevenueReport.monthlyIncome)}
              </span>
            </div>

            {revenueDailyRows.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">لا توجد تدفقات يومية مسجلة في هذا الشهر.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-bold">اليوم</th>
                      <th className="py-2.5 px-3 font-bold">الإيراد اليومي</th>
                      <th className="py-2.5 px-3 font-bold">التشغيل والمصروفات</th>
                      <th className="py-2.5 px-3 font-bold">الرواتب المصروفة</th>
                      <th className="py-2.5 px-3 font-bold">مسحوبات منصرفة</th>
                      <th className="py-2.5 px-3 font-bold">صافي اليوم</th>
                      <th className="py-2.5 px-3 font-bold text-center">تصفية</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {revenueDailyRows.map(day => (
                      <tr
                        key={day.date}
                        className={`transition-colors ${
                          revenueSelectedDay === day.date ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-bold tabular-nums text-slate-800">{day.date}</td>
                        <td className="py-2.5 px-3 font-extrabold tabular-nums text-emerald-700">
                          {formatFinanceAmount(day.income)}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-orange-700">
                          {formatFinanceAmount(day.operatingExpense + day.generalExpense)}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-slate-700">
                          {formatFinanceAmount(day.salariesPaid)}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-purple-700">
                          {formatFinanceAmount(day.withdrawalsPaid)}
                        </td>
                        <td
                          className={`py-2.5 px-3 font-extrabold tabular-nums ${
                            day.net >= 0 ? 'text-slate-900' : 'text-rose-700'
                          }`}
                        >
                          {formatFinanceAmount(day.net)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <button
                            type="button"
                            onClick={() =>
                              setRevenueSelectedDay(prev => (prev === day.date ? '' : day.date))
                            }
                            className="px-2.5 py-1 rounded-full bg-[#E8F8EE] hover:bg-[#DCFCE7] text-[#15803D] text-[10px] font-bold cursor-pointer"
                          >
                            {revenueSelectedDay === day.date ? 'إظهار الكل' : 'عرض اليوم'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Individual Revenue Entries */}
          {revenueEntriesList.length === 0 ? (
            <EmptyState
              icon={<TrendingUp className="w-6 h-6" />}
              title="لا توجد إيرادات مسجلة في هذا النطاق"
              description="سجل الإيراد اليومي ليتم احتسابه تلقائياً في الإيراد الشهري وربطه بميزانية الرواتب."
              action={
                <Button
                  size="sm"
                  variant="primary"
                  leftIcon={<Plus className="w-4 h-4" />}
                  onClick={() => openCreateEntryModal('income', revenueCompanyScope, revenueSelectedDay || undefined)}
                >
                  تسجيل إيراد يومي
                </Button>
              }
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">التاريخ</th>
                      <th className="py-3 px-4 font-bold">الشركة</th>
                      <th className="py-3 px-4 font-bold">التصنيف</th>
                      <th className="py-3 px-4 font-bold">البيان</th>
                      <th className="py-3 px-4 font-bold">المبلغ</th>
                      <th className="py-3 px-4 font-bold">الحالة</th>
                      <th className="py-3 px-4 font-bold text-center">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {revenueEntriesList.map(entry => (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 tabular-nums text-slate-600">
                          {(entry.date || '').slice(0, 10)}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-800">
                          {companyMap[entry.companyId]?.name || entry.companyId}
                        </td>
                        <td className="py-3 px-4 text-slate-600">{entry.category}</td>
                        <td className="py-3 px-4 font-bold text-slate-900">{entry.title}</td>
                        <td className="py-3 px-4 font-extrabold text-emerald-700 tabular-nums">
                          {formatFinanceAmount(entry.amount, entry.currency)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              entry.status === 'paid'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {getEntryStatusLabel(entry.status, entry.type)}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              title="مراجعة التفاصيل"
                              onClick={() => setReviewingEntry(entry)}
                              className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="تعديل"
                              onClick={() => openEditEntryModal(entry)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="حذف"
                              onClick={() => setDeleteTarget({ kind: 'entry', item: entry })}
                              className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 3: OPERATING & FIXED EXPENSES (المصاريف التشغيلية والثابتة)     */}
      {/* ================================================================== */}
      {activeTab === 'operating_expenses' && (
        <div className="space-y-4">
          <Card className="p-4 flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-64">
              <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={opExSearch}
                onChange={e => setOpExSearch(e.target.value)}
                placeholder="بحث في المصاريف التشغيلية والثابتة..."
                className="w-full pr-10 pl-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            {isGroupView && (
              <select
                value={opExCompanyFilter}
                onChange={e => setOpExCompanyFilter(e.target.value)}
                className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
              >
                <option value="all">جميع الشركات التابعة</option>
                {subsidiaryOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}

            <select
              value={opExCategoryFilter}
              onChange={e => setOpExCategoryFilter(e.target.value)}
              className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
            >
              <option value="all">كل التصنيفات التشغيلية</option>
              {FINANCE_OPERATING_CATEGORIES.map(cat => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <input
              type="month"
              value={opExMonthFilter}
              onChange={e => setOpExMonthFilter(e.target.value)}
              className="px-3.5 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 focus:bg-white focus:border-[#22C55E] focus:outline-none"
            />

            <select
              value={opExStatusFilter}
              onChange={e => setOpExStatusFilter(e.target.value as 'all' | FinanceEntryStatus)}
              className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
            >
              <option value="all">كل الحالات</option>
              <option value="paid">مدفوع / مخصوم من الإيراد</option>
              <option value="pending">قيد الانتظار (مستحق)</option>
              <option value="overdue">متأخر</option>
            </select>
          </Card>

          {/* Operating & Fixed Expense Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="p-4">
              <p className="text-[11px] font-semibold text-slate-500">
                المصاريف التشغيلية المنفذة (المخصومة)
              </p>
              <p className="text-base font-extrabold text-orange-700 mt-1 tabular-nums">
                {formatFinanceAmount(opExSummary.totalOperatingExpense)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] font-semibold text-slate-500">مصاريف تشغيلية قيد الانتظار</p>
              <p className="text-base font-extrabold text-amber-700 mt-1 tabular-nums">
                {formatFinanceAmount(opExSummary.pendingOperatingExpense)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] font-semibold text-slate-500">
                التزام المصاريف الثابتة الشهرية ({fixedExpensesSummary.activeCount} نشط)
              </p>
              <p className="text-base font-extrabold text-emerald-700 mt-1 tabular-nums">
                {formatFinanceAmount(fixedExpensesSummary.monthlyCommittedTotal)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] font-semibold text-slate-500">أعلى التصنيفات التشغيلية</p>
              <p className="text-xs font-bold text-slate-800 mt-1.5 truncate">
                {opExCategoryTotals.length > 0
                  ? opExCategoryTotals
                      .slice(0, 2)
                      .map(([cat, amt]) => `${cat}: ${formatFinanceAmount(amt)}`)
                      .join(' • ')
                  : 'لا توجد مصاريف منفذة بعد'}
              </p>
            </Card>
          </div>

          {/* Fixed Monthly Recurring Expenses Directory (الإيجار، المرافق، الاشتراكات...) */}
          <Card className="p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Repeat className="w-4 h-4 text-emerald-600" />
                  <span>
                    المصاريف الثابتة الشهرية — الإيجار والمرافق والاشتراكات ({filteredFixedExpenses.length})
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  سجل البنود الشهرية المتكررة مرة واحدة ثم ولّد مستحقات كل شهر بضغطة زر دون تكرار، وتُخصم من الرصيد عند السداد الفعلي.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="month"
                  aria-label="شهر توليد المصاريف الثابتة"
                  value={fixedGenMonth}
                  onChange={e => setFixedGenMonth(e.target.value)}
                  className="px-3.5 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 focus:bg-white focus:border-[#22C55E] focus:outline-none"
                />
                <Button
                  id="btn-finance-generate-fixed-expenses"
                  size="sm"
                  variant="outline"
                  isLoading={isGeneratingFixed}
                  disabled={fixedExpensesSummary.activeCount === 0}
                  leftIcon={<Sparkles className="w-3.5 h-3.5 text-emerald-600" />}
                  onClick={() => handleGenerateMonthlyFixedExpenses()}
                >
                  توليد مصاريف شهر {fixedGenMonth || getCurrentMonthYM()}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                  onClick={() => openCreateFixedExpenseModal()}
                >
                  إضافة مصروف ثابت
                </Button>
              </div>
            </div>

            {filteredFixedExpenses.length === 0 ? (
              <div className="rounded-2xl bg-slate-50/80 border border-dashed border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  لا توجد مصاريف ثابتة مسجلة بعد (مثل: إيجار المقر، فاتورة الإنترنت، اشتراكات البرامج).
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      openCreateFixedExpenseModal({ title: 'إيجار المقر', category: 'إيجار' })
                    }
                    className="px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-emerald-300 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
                  >
                    + إيجار المقر
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openCreateFixedExpenseModal({
                        title: 'اشتراك الإنترنت والاتصالات',
                        category: 'إنترنت واتصالات',
                      })
                    }
                    className="px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-emerald-300 text-xs font-semibold text-slate-700 cursor-pointer transition-colors"
                  >
                    + إنترنت واتصالات
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200/80">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 font-bold">المصروف الثابت</th>
                        <th className="py-2.5 px-3 font-bold">الشركة</th>
                        <th className="py-2.5 px-3 font-bold">التصنيف والنوع</th>
                        <th className="py-2.5 px-3 font-bold">المبلغ الشهري</th>
                        <th className="py-2.5 px-3 font-bold">الاستحقاق</th>
                        <th className="py-2.5 px-3 font-bold">حالة شهر {fixedGenMonth}</th>
                        <th className="py-2.5 px-3 font-bold">التفعيل</th>
                        <th className="py-2.5 px-3 font-bold text-center">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredFixedExpenses.map(item => {
                        const existingForMonth = findExistingGeneratedFixedExpenseEntry(
                          scopedEntries,
                          item.id,
                          fixedGenMonth || getCurrentMonthYM()
                        );
                        return (
                          <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-slate-900">{item.title}</div>
                              {item.notes && (
                                <div className="text-[11px] text-slate-400 truncate max-w-[220px]">
                                  {item.notes}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 font-semibold">
                              {companyMap[item.companyId]?.name || item.companyId}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="inline-flex px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 text-[11px] font-bold">
                                {item.category}
                              </span>
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {item.entryType === 'expense' ? 'مصروف عام' : 'مصروف تشغيلي'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                              {formatFinanceAmount(item.amount, item.currency)}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                              يوم {item.dueDay} من كل شهر
                            </td>
                            <td className="py-2.5 px-3">
                              {existingForMonth ? (
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                      existingForMonth.status === 'paid'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : 'bg-amber-50 text-amber-700'
                                    }`}
                                  >
                                    {existingForMonth.status === 'paid'
                                      ? 'مُولد ومدفوع'
                                      : 'مُولد (قيد الدفع)'}
                                  </span>
                                  {existingForMonth.status === 'pending' && (
                                    <button
                                      type="button"
                                      disabled={payingEntryId === existingForMonth.id}
                                      onClick={() => handleMarkPendingEntryPaid(existingForMonth)}
                                      className="px-2 py-0.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                                    >
                                      سداد الآن
                                    </button>
                                  )}
                                </div>
                              ) : item.isActive ? (
                                <button
                                  type="button"
                                  disabled={isGeneratingFixed}
                                  onClick={() => handleGenerateMonthlyFixedExpenses([item.id])}
                                  className="px-2.5 py-0.5 rounded-full bg-[#E8F8EE] hover:bg-[#DCFCE7] text-[#15803D] text-[10px] font-bold cursor-pointer"
                                >
                                  توليد للشهر
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-400">متوقف</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <button
                                type="button"
                                disabled={togglingFixedId === item.id}
                                onClick={() => handleToggleFixedExpenseActive(item)}
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                                  item.isActive
                                    ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                    : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                }`}
                              >
                                {item.isActive ? (
                                  <>
                                    <PlayCircle className="w-3 h-3" />
                                    <span>نشط</span>
                                  </>
                                ) : (
                                  <>
                                    <PauseCircle className="w-3 h-3" />
                                    <span>متوقف</span>
                                  </>
                                )}
                              </button>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  title="تعديل المصروف الثابت"
                                  onClick={() => openEditFixedExpenseModal(item)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="حذف المصروف الثابت"
                                  onClick={() =>
                                    setDeleteTarget({ kind: 'fixed_expense', item })
                                  }
                                  className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="grid grid-cols-1 gap-2.5 md:hidden">
                  {filteredFixedExpenses.map(item => {
                    const existingForMonth = findExistingGeneratedFixedExpenseEntry(
                      scopedEntries,
                      item.id,
                      fixedGenMonth || getCurrentMonthYM()
                    );
                    return (
                      <div
                        key={item.id}
                        className="rounded-2xl border border-slate-200/80 p-3.5 bg-slate-50/40 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-slate-900">{item.title}</p>
                            <p className="text-[11px] text-slate-500">
                              {companyMap[item.companyId]?.name || item.companyId} • {item.category}{' '}
                              • يوم {item.dueDay}
                            </p>
                          </div>
                          <span className="text-xs font-extrabold text-slate-900 tabular-nums">
                            {formatFinanceAmount(item.amount, item.currency)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-2 border-t border-slate-200/70">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={togglingFixedId === item.id}
                              onClick={() => handleToggleFixedExpenseActive(item)}
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                                item.isActive
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {item.isActive ? 'نشط' : 'متوقف'}
                            </button>
                            {existingForMonth ? (
                              existingForMonth.status === 'pending' ? (
                                <Button
                                  size="sm"
                                  variant="primary"
                                  isLoading={payingEntryId === existingForMonth.id}
                                  onClick={() => handleMarkPendingEntryPaid(existingForMonth)}
                                >
                                  سداد الآن
                                </Button>
                              ) : (
                                <span className="text-[10px] font-bold text-emerald-700">
                                  مدفوع للشهر
                                </span>
                              )
                            ) : (
                              item.isActive && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={isGeneratingFixed}
                                  onClick={() => handleGenerateMonthlyFixedExpenses([item.id])}
                                >
                                  توليد
                                </Button>
                              )
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditFixedExpenseModal(item)}
                            >
                              تعديل
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDeleteTarget({ kind: 'fixed_expense', item })}
                            >
                              حذف
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </Card>

          {filteredOpEx.length === 0 ? (
            <EmptyState
              icon={<TrendingDown className="w-6 h-6" />}
              title="لا توجد مصاريف تشغيلية مطابقة"
              description="سجل وصنّف المصاريف التشغيلية أو ولّد المصاريف الثابتة الشهرية ليتم خصمها من الإيرادات عند السداد."
              action={
                <Button
                  size="sm"
                  variant="primary"
                  leftIcon={<Plus className="w-4 h-4" />}
                  onClick={() => openCreateEntryModal('operating_expense', opExCompanyFilter)}
                >
                  إضافة مصروف تشغيلي
                </Button>
              }
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">التاريخ</th>
                      <th className="py-3 px-4 font-bold">الشركة</th>
                      <th className="py-3 px-4 font-bold">التصنيف</th>
                      <th className="py-3 px-4 font-bold">البيان</th>
                      <th className="py-3 px-4 font-bold">المبلغ</th>
                      <th className="py-3 px-4 font-bold">الحالة</th>
                      <th className="py-3 px-4 font-bold">التدقيق</th>
                      <th className="py-3 px-4 font-bold text-center">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredOpEx.map(entry => (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 tabular-nums text-slate-600">
                          {(entry.date || '').slice(0, 10)}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-800">
                          {companyMap[entry.companyId]?.name || entry.companyId}
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-flex px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 text-[11px] font-bold">
                            {entry.category}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{entry.title}</div>
                          {entry.sourceType === 'fixed_expense' && (
                            <span className="text-[10px] text-emerald-700 font-semibold">
                              مصروف ثابت شهري
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-extrabold text-orange-700 tabular-nums">
                          {formatFinanceAmount(entry.amount, entry.currency)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              entry.status === 'paid'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {getEntryStatusLabel(entry.status, entry.type)}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {entry.reviewedAt ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                              <ShieldCheck className="w-3 h-3" />
                              تمت المراجعة
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setReviewingEntry(entry)}
                              className="px-2.5 py-0.5 rounded-full bg-[#E8F8EE] hover:bg-[#DCFCE7] text-[#15803D] text-[10px] font-bold cursor-pointer"
                            >
                              مراجعة وتدقيق
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-center gap-1">
                            {entry.status === 'pending' && (
                              <button
                                type="button"
                                disabled={payingEntryId === entry.id}
                                onClick={() => handleMarkPendingEntryPaid(entry)}
                                className="px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>دفع</span>
                              </button>
                            )}
                            <button
                              type="button"
                              title="مراجعة التفاصيل"
                              onClick={() => setReviewingEntry(entry)}
                              className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="تعديل"
                              onClick={() => openEditEntryModal(entry)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="حذف"
                              onClick={() => setDeleteTarget({ kind: 'entry', item: entry })}
                              className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 4: WITHDRAWALS (المسحوبات — تُخصم عند الصرف الفعلي فقط)         */}
      {/* ================================================================== */}
      {activeTab === 'withdrawals' && (
        <div className="space-y-4">
          <Card className="p-4 flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-64">
              <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={wdSearch}
                onChange={e => setWdSearch(e.target.value)}
                placeholder="بحث بالسبب أو المسؤول أو العنوان..."
                className="w-full pr-10 pl-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            {isGroupView && (
              <select
                value={wdCompanyFilter}
                onChange={e => setWdCompanyFilter(e.target.value)}
                className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
              >
                <option value="all">جميع الشركات التابعة</option>
                {subsidiaryOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}

            <input
              type="month"
              value={wdMonthFilter}
              onChange={e => setWdMonthFilter(e.target.value)}
              className="px-3.5 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 focus:bg-white focus:border-[#22C55E] focus:outline-none"
            />

            <select
              value={wdStatusFilter}
              onChange={e => setWdStatusFilter(e.target.value as 'all' | FinanceEntryStatus)}
              className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
            >
              <option value="all">كل الحالات</option>
              <option value="paid">منصرف فعلياً (مخصوم من الرصيد)</option>
              <option value="pending">قيد الانتظار (لم يُصرف بعد)</option>
              <option value="cancelled">ملغي</option>
            </select>
          </Card>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Card className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500">
                  المسحوبات المنصرفة فعلياً (مخصومة من الرصيد)
                </p>
                <p className="text-lg font-extrabold text-purple-700 mt-1 tabular-nums">
                  {formatFinanceAmount(withdrawalsSummary.totalWithdrawals)}
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-purple-50 text-purple-700 text-[11px] font-bold">
                مخصوم فعلياً
              </span>
            </Card>
            <Card className="p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-semibold text-slate-500">
                  مسحوبات قيد الانتظار (لا تُخصم إلا عند الصرف الفعلي)
                </p>
                <p className="text-lg font-extrabold text-amber-700 mt-1 tabular-nums">
                  {formatFinanceAmount(withdrawalsSummary.pendingWithdrawals)}
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-amber-50 text-amber-700 text-[11px] font-bold">
                غير مخصوم بعد
              </span>
            </Card>
          </div>

          {filteredWithdrawals.length === 0 ? (
            <EmptyState
              icon={<CreditCard className="w-6 h-6" />}
              title="لا توجد مسحوبات مسجلة"
              description="سجل المسحوبات مع القيمة والتاريخ والسبب والمسؤول عنه، ولن تُخصم من الرصيد إلا عند الصرف الفعلي."
              action={
                <Button
                  size="sm"
                  variant="primary"
                  leftIcon={<Plus className="w-4 h-4" />}
                  onClick={() => openCreateEntryModal('withdrawal', wdCompanyFilter)}
                >
                  تسجيل مسحوب جديد
                </Button>
              }
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">تاريخ التسجيل</th>
                      <th className="py-3 px-4 font-bold">الشركة</th>
                      <th className="py-3 px-4 font-bold">البيان</th>
                      <th className="py-3 px-4 font-bold">السبب</th>
                      <th className="py-3 px-4 font-bold">المسؤول عنه</th>
                      <th className="py-3 px-4 font-bold">قيمة المسحوب</th>
                      <th className="py-3 px-4 font-bold">حالة الصرف</th>
                      <th className="py-3 px-4 font-bold text-center">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredWithdrawals.map(entry => (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 tabular-nums text-slate-600">
                          <div>{(entry.date || '').slice(0, 10)}</div>
                          {entry.disbursedAt && (
                            <div className="text-[10px] text-emerald-700">
                              صُرف: {entry.disbursedAt.slice(0, 10)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-800">
                          {companyMap[entry.companyId]?.name || entry.companyId}
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900">{entry.title}</td>
                        <td className="py-3 px-4 text-slate-700">{entry.reason || entry.category || '—'}</td>
                        <td className="py-3 px-4 font-semibold text-slate-800">
                          {entry.employeeId && onOpenEmployeeFinance ? (
                            <button
                              type="button"
                              onClick={() => onOpenEmployeeFinance(entry.employeeId!)}
                              className="text-[#15803D] hover:underline font-bold cursor-pointer"
                              title="فتح التقرير المالي للموظف"
                            >
                              {entry.responsiblePerson || 'موظف مرتبط'}
                            </button>
                          ) : (
                            entry.responsiblePerson || '—'
                          )}
                        </td>
                        <td className="py-3 px-4 font-extrabold text-purple-700 tabular-nums">
                          {formatFinanceAmount(entry.amount, entry.currency)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              entry.status === 'paid'
                                ? 'bg-emerald-50 text-emerald-700'
                                : entry.status === 'cancelled'
                                ? 'bg-slate-100 text-slate-500'
                                : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {getEntryStatusLabel(entry.status, 'withdrawal')}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-center gap-1.5">
                            {entry.status === 'pending' && (
                              <button
                                type="button"
                                disabled={disbursingWithdrawalId === entry.id}
                                onClick={() => handleExecuteWithdrawal(entry)}
                                className="px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>تنفيذ الصرف الفعلي</span>
                              </button>
                            )}
                            <button
                              type="button"
                              title="مراجعة التفاصيل"
                              onClick={() => setReviewingEntry(entry)}
                              className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="تعديل"
                              onClick={() => openEditEntryModal(entry)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="حذف"
                              onClick={() => setDeleteTarget({ kind: 'entry', item: entry })}
                              className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 5: EMPLOYEE SALARIES / PAYROLL (الرواتب)                       */}
      {/* ================================================================== */}
      {activeTab === 'salaries' && (
        <div className="space-y-4">
          {/* Monthly Revenue vs Payroll Linkage Card */}
          <Card className="p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 bg-emerald-50/40 border-emerald-200/70">
            <div>
              <p className="text-[11px] font-semibold text-slate-500">
                الإيراد الشهري ({salaryMonthFilter || getCurrentMonthYM()})
              </p>
              <p className="text-sm font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                {formatFinanceAmount(salaryMonthReportLink.monthlyIncome)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-slate-500">إجمالي الرواتب للشهر</p>
              <p className="text-sm font-extrabold text-slate-900 mt-0.5 tabular-nums">
                {formatFinanceAmount(salaryMonthReportLink.monthlySalariesTotal)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-slate-500">رواتب مصروفة / متبقية</p>
              <p className="text-xs font-bold text-slate-700 mt-1 tabular-nums">
                {formatFinanceAmount(salaryMonthReportLink.monthlySalariesPaid)} /{' '}
                {formatFinanceAmount(salaryMonthReportLink.monthlySalariesPending)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-slate-500">الصافي المتاح بعد خصم الرواتب</p>
              <p
                className={`text-sm font-extrabold mt-0.5 tabular-nums ${
                  salaryMonthReportLink.monthlyNetAfterPendingSalaries >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {formatFinanceAmount(salaryMonthReportLink.monthlyNetAfterPendingSalaries)}
              </p>
            </div>
          </Card>

          <Card className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-full sm:w-64">
                <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={salarySearch}
                  onChange={e => setSalarySearch(e.target.value)}
                  placeholder="بحث باسم الموظف..."
                  className="w-full pr-10 pl-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-[#22C55E] focus:outline-none"
                />
              </div>

              {isGroupView && (
                <select
                  value={salaryCompanyFilter}
                  onChange={e => setSalaryCompanyFilter(e.target.value)}
                  className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
                >
                  <option value="all">جميع الشركات التابعة</option>
                  {subsidiaryOptions.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="month"
                  disabled={salaryShowAllMonths}
                  value={salaryMonthFilter}
                  onChange={e => setSalaryMonthFilter(e.target.value)}
                  className="px-3.5 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 focus:bg-white focus:border-[#22C55E] focus:outline-none disabled:opacity-50"
                />
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={salaryShowAllMonths}
                    onChange={e => setSalaryShowAllMonths(e.target.checked)}
                    className="rounded border-slate-300 text-[#22C55E] focus:ring-[#22C55E]"
                  />
                  <span>كل الشهور</span>
                </label>
              </div>
            </div>

            <Button
              id="btn-generate-month-salaries"
              size="sm"
              variant="secondary"
              isLoading={isGeneratingSalaries}
              leftIcon={<Sparkles className="w-4 h-4" />}
              onClick={handleGenerateMonthlySalaries}
            >
              توليد رواتب شهر {salaryMonthFilter || getCurrentMonthYM()} لجميع الموظفين النشطين
            </Button>
          </Card>

          {/* Fixed Base Salaries Directory */}
          <Card className="p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  الرواتب الثابتة للموظفين ({fixedSalaryEmployees.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  يُستخدم الراتب الثابت تلقائياً عند توليد رواتب كل شهر ويمكنك تعديله في أي وقت.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => openProfileModalForEmployee()}
              >
                إضافة / تعديل راتب ثابت
              </Button>
            </div>

            {fixedSalaryEmployees.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">
                لا يوجد موظفون نشطون مطابقون في النطاق المحدد.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 font-bold">الموظف</th>
                      <th className="py-2.5 px-3 font-bold">الشركة</th>
                      <th className="py-2.5 px-3 font-bold">القسم / المسمى</th>
                      <th className="py-2.5 px-3 font-bold">الراتب الثابت</th>
                      <th className="py-2.5 px-3 font-bold">ملاحظات</th>
                      <th className="py-2.5 px-3 font-bold text-center">إدارة الراتب الثابت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {fixedSalaryEmployees.map(emp => {
                      const profile = salaryProfileByEmployeeId[emp.id];
                      return (
                        <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2.5 px-3 font-bold text-slate-900">
                            {emp.displayName || emp.fullName || emp.email}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">
                            {companyMap[emp.companyId || '']?.name || emp.companyId}
                          </td>
                          <td className="py-2.5 px-3 text-slate-500">
                            {emp.department || '—'} {emp.position ? `• ${emp.position}` : ''}
                          </td>
                          <td className="py-2.5 px-3 tabular-nums">
                            {profile ? (
                              <span className="font-extrabold text-emerald-700">
                                {formatFinanceAmount(profile.baseSalary, profile.currency)}
                              </span>
                            ) : (
                              <span className="inline-flex px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[11px] font-semibold">
                                غير محدد بعد
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-slate-500 max-w-[200px] truncate">
                            {profile?.notes || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              {onOpenEmployeeFinance && (
                                <button
                                  type="button"
                                  onClick={() => onOpenEmployeeFinance(emp.id)}
                                  className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                                  title="عرض التقرير المالي المفصل للموظف"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>التقرير</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openProfileModalForEmployee(emp)}
                                className="px-3 py-1 rounded-full bg-[#E8F8EE] hover:bg-[#DCFCE7] text-[#15803D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <Edit2 className="w-3 h-3" />
                                <span>{profile ? 'تغيير الراتب' : 'تعيين راتب'}</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {filteredSalaries.length === 0 ? (
            <EmptyState
              icon={<Users className="w-6 h-6" />}
              title="لا توجد سجلات رواتب مطابقة"
              description="استخدم زر توليد الرواتب الشهرية أو أضف راتباً يدوياً لتبدأ إدارة الرواتب."
            />
          ) : (
            <>
              <Card className="hidden md:block overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4 font-bold">الشهر</th>
                        <th className="py-3 px-4 font-bold">الشركة</th>
                        <th className="py-3 px-4 font-bold">الموظف</th>
                        <th className="py-3 px-4 font-bold">الأساسي</th>
                        <th className="py-3 px-4 font-bold">المكافآت</th>
                        <th className="py-3 px-4 font-bold">الخصومات</th>
                        <th className="py-3 px-4 font-bold">الصافي</th>
                        <th className="py-3 px-4 font-bold">الحالة</th>
                        <th className="py-3 px-4 font-bold">تاريخ الصرف</th>
                        <th className="py-3 px-4 font-bold text-center">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSalaries.map(sal => (
                        <tr key={sal.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-4 tabular-nums font-semibold text-slate-700">
                            {sal.month}
                          </td>
                          <td className="py-3 px-4 text-slate-700">
                            {companyMap[sal.companyId]?.name || sal.companyId}
                          </td>
                          <td className="py-3 px-4 font-bold text-slate-900">{sal.employeeName}</td>
                          <td className="py-3 px-4 tabular-nums">
                            {formatFinanceAmount(sal.baseSalary, sal.currency)}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-emerald-700">
                            +{formatFinanceAmount(sal.bonus, sal.currency)}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-rose-700">
                            -{formatFinanceAmount(sal.deductions, sal.currency)}
                          </td>
                          <td className="py-3 px-4 font-extrabold tabular-nums text-slate-900">
                            {formatFinanceAmount(sal.netSalary, sal.currency)}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                sal.status === 'paid'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-amber-50 text-amber-700'
                              }`}
                            >
                              {getSalaryStatusLabel(sal.status)}
                            </span>
                          </td>
                          <td className="py-3 px-4 tabular-nums text-slate-500">
                            {sal.paidAt ? sal.paidAt.slice(0, 10) : '—'}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-center gap-1.5">
                              {onOpenEmployeeFinance && (
                                <button
                                  type="button"
                                  title="التقرير المالي للموظف"
                                  onClick={() => onOpenEmployeeFinance(sal.employeeId)}
                                  className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>التقرير</span>
                                </button>
                              )}
                              {sal.status === 'pending' && (
                                <button
                                  type="button"
                                  title="تحديد كمصروف"
                                  onClick={() => {
                                    setPayingSalary(sal);
                                    setPaySalarySyncEntry(true);
                                    setPaySalaryDate(formatLocalDate(new Date()));
                                  }}
                                  className="px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>صرف</span>
                                </button>
                              )}
                              <button
                                type="button"
                                title="تعديل"
                                onClick={() => openEditSalaryModal(sal)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title="حذف"
                                onClick={() => setDeleteTarget({ kind: 'salary', item: sal })}
                                className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <div className="grid grid-cols-1 gap-3 md:hidden">
                {filteredSalaries.map(sal => (
                  <Card key={sal.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{sal.employeeName}</p>
                        <p className="text-[11px] text-slate-500">
                          {companyMap[sal.companyId]?.name || sal.companyId} • {sal.month}
                        </p>
                      </div>
                      <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                        {formatFinanceAmount(sal.netSalary, sal.currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                      <span
                        className={
                          sal.status === 'paid' ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'
                        }
                      >
                        {getSalaryStatusLabel(sal.status)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {onOpenEmployeeFinance && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onOpenEmployeeFinance(sal.employeeId)}
                          >
                            التقرير
                          </Button>
                        )}
                        {sal.status === 'pending' && (
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              setPayingSalary(sal);
                              setPaySalarySyncEntry(true);
                              setPaySalaryDate(formatLocalDate(new Date()));
                            }}
                          >
                            صرف
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => openEditSalaryModal(sal)}>
                          تعديل
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteTarget({ kind: 'salary', item: sal })}
                        >
                          حذف
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 6: INVOICES (OUTGOING CLIENT + INCOMING VENDOR)                */}
      {/* ================================================================== */}
      {activeTab === 'invoices' && (
        <div className="space-y-4">
          {/* Separated Collected/Paid vs Due Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">فواتير صادرة — محصّل</p>
              <p className="text-sm font-extrabold text-emerald-700 mt-1 tabular-nums">
                {formatFinanceAmount(overview.outgoingCollectedAmount)}
              </p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">فواتير صادرة — غير مسددة (مستحقة لنا)</p>
              <p className="text-sm font-extrabold text-amber-700 mt-1 tabular-nums">
                {formatFinanceAmount(overview.outgoingUnpaidAmount)}
              </p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">فواتير واردة — مسددة</p>
              <p className="text-sm font-extrabold text-slate-900 mt-1 tabular-nums">
                {formatFinanceAmount(overview.incomingPaidAmount)}
              </p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">فواتير واردة — غير مسددة (علينا)</p>
              <p className="text-sm font-extrabold text-rose-700 mt-1 tabular-nums">
                {formatFinanceAmount(overview.incomingUnpaidAmount)}
              </p>
            </Card>
          </div>

          <Card className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 w-full">
              <div className="flex items-center gap-1 bg-[#F1F3F5] p-1 rounded-full">
                <button
                  type="button"
                  onClick={() => setInvoiceDirectionFilter('all')}
                  className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer ${
                    invoiceDirectionFilter === 'all'
                      ? 'bg-[#18181B] text-white'
                      : 'text-slate-600'
                  }`}
                >
                  الكل
                </button>
                <button
                  type="button"
                  onClick={() => setInvoiceDirectionFilter('outgoing')}
                  className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer ${
                    invoiceDirectionFilter === 'outgoing'
                      ? 'bg-[#18181B] text-white'
                      : 'text-slate-600'
                  }`}
                >
                  فواتير صادرة ({overview.outgoingInvoicesCount})
                </button>
                <button
                  type="button"
                  onClick={() => setInvoiceDirectionFilter('incoming')}
                  className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer ${
                    invoiceDirectionFilter === 'incoming'
                      ? 'bg-[#18181B] text-white'
                      : 'text-slate-600'
                  }`}
                >
                  فواتير واردة ({overview.incomingInvoicesCount})
                </button>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={invoiceSearch}
                  onChange={e => setInvoiceSearch(e.target.value)}
                  placeholder="بحث برقم الفاتورة، العميل/المورد، الوصف..."
                  className="w-full pr-10 pl-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-800 placeholder:text-slate-400 focus:bg-white focus:border-[#22C55E] focus:outline-none"
                />
              </div>

              {isGroupView && (
                <select
                  value={invoiceCompanyFilter}
                  onChange={e => setInvoiceCompanyFilter(e.target.value)}
                  className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
                >
                  <option value="all">جميع الشركات التابعة</option>
                  {subsidiaryOptions.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={invoicePaymentFilter}
                onChange={e =>
                  setInvoicePaymentFilter(e.target.value as 'all' | 'settled' | 'unsettled')
                }
                className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
              >
                <option value="all">السداد: الكل</option>
                <option value="settled">مسددة بالكامل</option>
                <option value="unsettled">غير مسددة</option>
              </select>

              <select
                value={invoiceStatusFilter}
                onChange={e =>
                  setInvoiceStatusFilter(e.target.value as 'all' | FinanceInvoiceStatus)
                }
                className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
              >
                <option value="all">جميع الحالات</option>
                <option value="draft">مسودة</option>
                <option value="sent">غير مسددة</option>
                <option value="partial">مسددة جزئياً</option>
                <option value="paid">مسددة</option>
                <option value="overdue">متأخرة</option>
                <option value="cancelled">ملغاة</option>
              </select>
            </div>
          </Card>

          {filteredInvoices.length === 0 ? (
            <EmptyState
              icon={<FileText className="w-6 h-6" />}
              title="لا توجد فواتير مطابقة"
              description="أصدر فواتير العملاء (صادرة) أو سجّل فواتير الموردين (واردة) مع تتبع حالة السداد."
              action={
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    leftIcon={<ArrowDownLeft className="w-4 h-4 text-orange-600" />}
                    onClick={() => openCreateInvoiceModal('incoming')}
                  >
                    فاتورة واردة
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    leftIcon={<ArrowUpRight className="w-4 h-4" />}
                    onClick={() => openCreateInvoiceModal('outgoing')}
                  >
                    فاتورة صادرة
                  </Button>
                </div>
              }
            />
          ) : (
            <>
              <Card className="hidden md:block overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4 font-bold">النوع والرقم</th>
                        <th className="py-3 px-4 font-bold">الشركة</th>
                        <th className="py-3 px-4 font-bold">العميل / الجهة والوصف</th>
                        <th className="py-3 px-4 font-bold">التاريخ / الاستحقاق</th>
                        <th className="py-3 px-4 font-bold">القيمة</th>
                        <th className="py-3 px-4 font-bold">المدفوع / المتبقي</th>
                        <th className="py-3 px-4 font-bold">حالة السداد</th>
                        <th className="py-3 px-4 font-bold text-center">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredInvoices.map(inv => {
                        const dir = getInvoiceDirection(inv);
                        const isIncoming = dir === 'incoming';
                        const effectiveStatus = resolveInvoiceEffectiveStatus(inv, todayStr);
                        const isOverdue = effectiveStatus === 'overdue';
                        const settled = isInvoiceSettled(inv, todayStr);
                        const remaining = Math.max(
                          0,
                          roundCurrency((Number(inv.total) || 0) - (Number(inv.amountPaid) || 0))
                        );
                        return (
                          <tr
                            key={inv.id}
                            className={`transition-colors ${
                              isOverdue ? 'bg-rose-50/60 hover:bg-rose-50' : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <td className="py-3 px-4">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold mb-1 ${
                                  isIncoming
                                    ? 'bg-orange-50 text-orange-700'
                                    : 'bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {isIncoming ? (
                                  <ArrowDownLeft className="w-3 h-3" />
                                ) : (
                                  <ArrowUpRight className="w-3 h-3" />
                                )}
                                {getInvoiceDirectionLabel(dir)}
                              </span>
                              <div className="font-mono font-bold text-slate-900">
                                {inv.invoiceNumber}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-slate-700">
                              {companyMap[inv.companyId]?.name || inv.companyId}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900">
                                {inv.clientName || (inv.clientId ? clientMap[inv.clientId]?.name : '—')}
                              </div>
                              {inv.description && (
                                <div className="text-[11px] text-slate-500 max-w-[220px] truncate">
                                  {inv.description}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 tabular-nums text-slate-600">
                              <div>{(inv.issueDate || '').slice(0, 10)}</div>
                              <div
                                className={`text-[11px] ${
                                  isOverdue ? 'text-rose-700 font-bold' : 'text-slate-400'
                                }`}
                              >
                                استحقاق: {(inv.dueDate || '').slice(0, 10)}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-extrabold tabular-nums text-slate-900">
                              {formatFinanceAmount(inv.total, inv.currency)}
                            </td>
                            <td className="py-3 px-4 tabular-nums">
                              <div className="text-emerald-700 font-semibold">
                                مدفوع: {formatFinanceAmount(inv.amountPaid, inv.currency)}
                              </div>
                              <div className="text-amber-700 font-bold text-[11px]">
                                متبقي: {formatFinanceAmount(remaining, inv.currency)}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                  effectiveStatus === 'paid'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : effectiveStatus === 'overdue'
                                    ? 'bg-rose-100 text-rose-800'
                                    : effectiveStatus === 'partial'
                                    ? 'bg-amber-50 text-amber-700'
                                    : effectiveStatus === 'cancelled'
                                    ? 'bg-slate-100 text-slate-500'
                                    : 'bg-blue-50 text-blue-700'
                                }`}
                              >
                                {getInvoicePaymentStateLabel(inv, todayStr)}
                              </span>
                              {effectiveStatus !== 'paid' && effectiveStatus !== 'cancelled' && (
                                <div className="text-[10px] text-slate-400 mt-0.5">
                                  {getInvoiceStatusLabel(effectiveStatus)}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center justify-center gap-1">
                                {!settled && effectiveStatus !== 'cancelled' && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={settlingInvoiceId === inv.id}
                                      title="تحديد كمسددة بالكامل"
                                      onClick={() => handleQuickMarkInvoicePaid(inv)}
                                      className="px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-3 h-3" />
                                      <span>سداد</span>
                                    </button>
                                    <button
                                      type="button"
                                      title="تسجيل دفعة جزئية"
                                      onClick={() => openRecordPaymentModal(inv)}
                                      className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                                    >
                                      <CreditCard className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  title="معاينة وطباعة"
                                  onClick={() => setPrintInvoice(inv)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="تعديل"
                                  onClick={() => openEditInvoiceModal(inv)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="حذف"
                                  onClick={() => setDeleteTarget({ kind: 'invoice', item: inv })}
                                  className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>

              <div className="grid grid-cols-1 gap-3 md:hidden">
                {filteredInvoices.map(inv => {
                  const dir = getInvoiceDirection(inv);
                  const effectiveStatus = resolveInvoiceEffectiveStatus(inv, todayStr);
                  const remaining = Math.max(
                    0,
                    roundCurrency((Number(inv.total) || 0) - (Number(inv.amountPaid) || 0))
                  );
                  return (
                    <Card
                      key={inv.id}
                      className={`p-4 space-y-2.5 ${
                        effectiveStatus === 'overdue' ? 'border-rose-300 bg-rose-50/40' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="text-[10px] font-bold text-slate-500">
                            {getInvoiceDirectionLabel(dir)}
                          </span>
                          <p className="text-sm font-bold text-slate-900 font-mono">
                            {inv.invoiceNumber}
                          </p>
                          <p className="text-xs text-slate-600">{inv.clientName}</p>
                        </div>
                        <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                          {formatFinanceAmount(inv.total, inv.currency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>المتبقي: {formatFinanceAmount(remaining, inv.currency)}</span>
                        <span>{getInvoicePaymentStateLabel(inv, todayStr)}</span>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-slate-100">
                        {effectiveStatus !== 'paid' && effectiveStatus !== 'cancelled' && (
                          <Button
                            size="sm"
                            variant="primary"
                            isLoading={settlingInvoiceId === inv.id}
                            onClick={() => handleQuickMarkInvoicePaid(inv)}
                          >
                            تحديد كمسددة
                          </Button>
                        )}
                        <Button size="sm" variant="outline" onClick={() => setPrintInvoice(inv)}>
                          طباعة
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => openEditInvoiceModal(inv)}>
                          تعديل
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 7: REPORTS & AUDIT HISTORY LOG                                 */}
      {/* ================================================================== */}
      {activeTab === 'reports' && (
        <FinanceReportsTab
          entries={scopedEntries}
          salaries={scopedSalaries}
          invoices={scopedInvoices}
          companies={companies}
          activityLogs={activityLogs}
          isExporting={isExporting}
          onExportExcel={handleExportExcel}
          onInspectEntry={entry => setReviewingEntry(entry)}
        />
      )}

      {/* ================================================================== */}
      {/* MODAL: ADD / EDIT FINANCE ENTRY (INCOME, OPEX, WITHDRAWAL, EXP)    */}
      {/* ================================================================== */}
      <Modal
        isOpen={isEntryModalOpen}
        onClose={() => setIsEntryModalOpen(false)}
        title={
          editingEntry
            ? 'تعديل حركة مالية'
            : entryType === 'withdrawal'
            ? 'تسجيل مسحوب جديد'
            : entryType === 'operating_expense'
            ? 'إضافة مصروف تشغيلي'
            : 'إضافة حركة مالية جديدة'
        }
        subtitle="العملة الموحدة: الجنيه المصري (ج.م)"
        maxWidth="lg"
      >
        <form onSubmit={handleSaveEntry} className="space-y-4" dir="rtl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="الشركة التابعة *"
              disabled={Boolean(editingEntry)}
              value={entryCompanyId}
              onChange={e => {
                setEntryCompanyId(e.target.value);
                setEntryClientId('');
                setEntryProjectId('');
                setEntryEmployeeId('');
              }}
              options={subsidiaryOptions}
            />

            <Select
              label="نوع الحركة *"
              value={entryType}
              onChange={e => {
                const nextType = e.target.value as FinanceEntryType;
                setEntryType(nextType);
                if (!editingEntry) {
                  setEntryCategory(getDefaultCategoryForType(nextType));
                  if (nextType === 'withdrawal') {
                    setEntryStatus('pending');
                    if (!entryReason) setEntryReason(FINANCE_WITHDRAWAL_REASONS[0]);
                    if (!entryResponsiblePerson) {
                      setEntryResponsiblePerson(currentUser?.displayName || '');
                    }
                  } else {
                    setEntryStatus('paid');
                  }
                }
              }}
              options={[
                { label: 'إيرادات (يومي / مشروع / تحصيل)', value: 'income' },
                { label: 'مصاريف تشغيلية', value: 'operating_expense' },
                { label: 'مسحوبات', value: 'withdrawal' },
                { label: 'مصروفات عامة', value: 'expense' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="العنوان / البيان *"
              required
              value={entryTitle}
              onChange={e => setEntryTitle(e.target.value)}
              placeholder={
                entryType === 'withdrawal'
                  ? 'مثال: سحب دفعة توزيع أرباح'
                  : 'مثال: إيراد حملة تسويقية / فاتورة كهرباء'
              }
            />

            <div>
              <Input
                label="التصنيف *"
                required
                list="finance-category-suggestions"
                value={entryCategory}
                onChange={e => setEntryCategory(e.target.value)}
                placeholder="رواتب، إيجار، تشغيل..."
              />
              <datalist id="finance-category-suggestions">
                {(entryType === 'operating_expense'
                  ? FINANCE_OPERATING_CATEGORIES
                  : FINANCE_CATEGORIES
                ).map(cat => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>
          </div>

          {entryType === 'withdrawal' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl bg-purple-50/70 border border-purple-200/80 p-3.5">
              <div className="sm:col-span-2">
                <Select
                  label="ربط بموظف (للتقرير المالي — اختياري)"
                  value={entryEmployeeId}
                  onChange={e => {
                    const nextEmpId = e.target.value;
                    setEntryEmployeeId(nextEmpId);
                    if (nextEmpId) {
                      const matched = employees.find(u => u.id === nextEmpId);
                      if (matched) {
                        setEntryResponsiblePerson(
                          matched.displayName || matched.fullName || matched.email
                        );
                      }
                    }
                  }}
                  options={[
                    { label: '— غير مرتبط بموظف محدد —', value: '' },
                    ...entryModalEmployees.map(emp => ({
                      label: `${emp.displayName || emp.fullName || emp.email}${emp.department ? ` (${emp.department})` : ''}`,
                      value: emp.id,
                    })),
                  ]}
                />
              </div>
              <div>
                <Input
                  label="سبب المسحوب *"
                  required
                  list="finance-withdrawal-reasons"
                  value={entryReason}
                  onChange={e => setEntryReason(e.target.value)}
                  placeholder="مسحوبات شخصية، سلفة إدارة..."
                />
                <datalist id="finance-withdrawal-reasons">
                  {FINANCE_WITHDRAWAL_REASONS.map(r => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>
              <Input
                label="الشخص المسؤول عنه *"
                required
                value={entryResponsiblePerson}
                onChange={e => setEntryResponsiblePerson(e.target.value)}
                placeholder="اسم المسؤول عن المسحوب"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="المبلغ (ج.م) *"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={entryAmount}
              onChange={e => setEntryAmount(e.target.value)}
              placeholder="0.00"
            />
            <Input
              label="التاريخ *"
              type="date"
              required
              value={entryDate}
              onChange={e => setEntryDate(e.target.value)}
            />
            <Select
              label="طريقة الدفع"
              value={entryPaymentMethod}
              onChange={e => setEntryPaymentMethod(e.target.value)}
              options={FINANCE_PAYMENT_METHODS.map(m => ({ label: m, value: m }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="الحالة *"
              value={entryStatus}
              onChange={e => setEntryStatus(e.target.value as FinanceEntryStatus)}
              options={
                entryType === 'withdrawal'
                  ? [
                      { label: 'قيد الانتظار (لم يُصرف — لا يُخصم)', value: 'pending' },
                      { label: 'منصرف فعلياً (يُخصم من الرصيد)', value: 'paid' },
                      { label: 'ملغي', value: 'cancelled' },
                    ]
                  : [
                      { label: 'مدفوع / محصّل فعلياً', value: 'paid' },
                      { label: 'قيد الانتظار (لا يؤثر على الرصيد الفعلي)', value: 'pending' },
                      { label: 'متأخر', value: 'overdue' },
                      { label: 'ملغي', value: 'cancelled' },
                    ]
              }
            />

            {entryType === 'withdrawal' && entryStatus === 'paid' && (
              <Input
                label="تاريخ الصرف الفعلي *"
                type="date"
                required
                value={entryDisbursedAt}
                onChange={e => setEntryDisbursedAt(e.target.value)}
              />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="العميل (اختياري)"
              value={entryClientId}
              onChange={e => {
                setEntryClientId(e.target.value);
                setEntryProjectId('');
              }}
              options={[
                { label: 'بدون عميل محدد', value: '' },
                ...entryModalClients.map(c => ({ label: c.name, value: c.id })),
              ]}
            />
            <Select
              label="المشروع (اختياري)"
              value={entryProjectId}
              onChange={e => setEntryProjectId(e.target.value)}
              options={[
                { label: 'بدون مشروع محدد', value: '' },
                ...entryModalProjects.map(p => ({ label: p.name, value: p.id })),
              ]}
            />
          </div>

          <Textarea
            label="ملاحظات إضافية"
            rows={2}
            value={entryNotes}
            onChange={e => setEntryNotes(e.target.value)}
            placeholder="أي تفاصيل محاسبية أو مرجع التحويل..."
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsEntryModalOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSavingEntry}>
              {editingEntry ? 'حفظ التعديلات' : 'حفظ الحركة المالية'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ================================================================== */}
      {/* MODAL: ADD / EDIT SALARY                                           */}
      {/* ================================================================== */}
      <Modal
        isOpen={isSalaryModalOpen}
        onClose={() => setIsSalaryModalOpen(false)}
        title={editingSalary ? 'تعديل سجل راتب' : 'إضافة سجل راتب شهري'}
        subtitle="إدارة الراتب الأساسي والمكافآت والخصومات لموظف محدد (جنيه مصري)"
        maxWidth="lg"
      >
        <form onSubmit={handleSaveSalary} className="space-y-4" dir="rtl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="الشركة التابعة *"
              disabled={Boolean(editingSalary)}
              value={salaryCompanyId}
              onChange={e => {
                const nextCid = e.target.value;
                setSalaryCompanyId(nextCid);
                const first = employees.find(
                  emp => isActiveStatus(emp.status) && emp.companyId === nextCid
                );
                setSalaryEmployeeId(first?.id || '');
                if (!editingSalary && first) {
                  const defaults = resolveEmployeeDefaultBaseSalary(first.id);
                  setSalaryBase(String(defaults.baseSalary));
                }
              }}
              options={subsidiaryOptions}
            />

            <Select
              label="الموظف *"
              disabled={Boolean(editingSalary)}
              value={salaryEmployeeId}
              onChange={e => {
                const nextEmpId = e.target.value;
                setSalaryEmployeeId(nextEmpId);
                if (!editingSalary && nextEmpId) {
                  const defaults = resolveEmployeeDefaultBaseSalary(nextEmpId);
                  setSalaryBase(String(defaults.baseSalary));
                }
              }}
              options={
                salaryModalEmployees.length > 0
                  ? salaryModalEmployees.map(emp => ({
                      label: emp.displayName || emp.fullName || emp.email,
                      value: emp.id,
                    }))
                  : [{ label: 'لا يوجد موظفون نشطون في هذه الشركة', value: '' }]
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="الشهر *"
              type="month"
              required
              value={salaryMonth}
              onChange={e => setSalaryMonth(e.target.value)}
            />
            <Input label="العملة" disabled value="جنيه مصري (EGP)" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="الراتب الأساسي (ج.م) *"
              type="number"
              min="0"
              step="0.01"
              required
              value={salaryBase}
              onChange={e => setSalaryBase(e.target.value)}
            />
            <Input
              label="المكافآت"
              type="number"
              min="0"
              step="0.01"
              value={salaryBonus}
              onChange={e => setSalaryBonus(e.target.value)}
            />
            <Input
              label="الخصومات"
              type="number"
              min="0"
              step="0.01"
              value={salaryDeductions}
              onChange={e => setSalaryDeductions(e.target.value)}
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={salarySaveAsFixed}
              onChange={e => setSalarySaveAsFixed(e.target.checked)}
              className="rounded border-slate-300 text-[#22C55E] focus:ring-[#22C55E]"
            />
            <span>حفظ / تحديث الراتب الأساسي كراتب ثابت دائم لهذا الموظف</span>
          </label>

          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex items-center justify-between text-xs">
            <span className="font-bold text-emerald-900">صافي الراتب المستحق:</span>
            <span className="text-base font-extrabold text-emerald-700 tabular-nums">
              {formatFinanceAmount(salaryPreviewNet)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="الحالة *"
              value={salaryStatus}
              onChange={e => setSalaryStatus(e.target.value as FinanceSalaryStatus)}
              options={[
                { label: 'قيد الانتظار', value: 'pending' },
                { label: 'تم الصرف', value: 'paid' },
              ]}
            />
            {salaryStatus === 'paid' && (
              <Input
                label="تاريخ الصرف"
                type="date"
                value={salaryPaidAt}
                onChange={e => setSalaryPaidAt(e.target.value)}
              />
            )}
          </div>

          {salaryStatus === 'paid' && (
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={salarySyncEntry}
                onChange={e => setSalarySyncEntry(e.target.checked)}
                className="rounded border-slate-300 text-[#22C55E] focus:ring-[#22C55E]"
              />
              <span>إضافة / تحديث قيد مصروف الراتب في السجل المالي (بدون تكرار)</span>
            </label>
          )}

          <Textarea
            label="ملاحظات"
            rows={2}
            value={salaryNotes}
            onChange={e => setSalaryNotes(e.target.value)}
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsSalaryModalOpen(false)}>
              إلغاء
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={isSavingSalary}
              disabled={!salaryEmployeeId}
            >
              {editingSalary ? 'حفظ التعديلات' : 'حفظ سجل الراتب'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ================================================================== */}
      {/* MODAL: SET / EDIT FIXED SALARY PROFILE                             */}
      {/* ================================================================== */}
      <Modal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        title="تعيين / تعديل الراتب الثابت للموظف"
        subtitle="يُعتمد تلقائياً في مسيّر الرواتب الشهري (جنيه مصري)"
        maxWidth="md"
      >
        <form onSubmit={handleSaveSalaryProfile} className="space-y-4" dir="rtl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="الشركة التابعة *"
              value={profileCompanyId}
              onChange={e => {
                const nextCid = e.target.value;
                setProfileCompanyId(nextCid);
                const first = employees.find(
                  emp => isActiveStatus(emp.status) && emp.companyId === nextCid
                );
                setProfileEmployeeId(first?.id || '');
                if (first) {
                  const defaults = resolveEmployeeDefaultBaseSalary(first.id);
                  setProfileBaseSalary(String(defaults.baseSalary));
                  setProfileNotes(salaryProfileByEmployeeId[first.id]?.notes || '');
                } else {
                  setProfileBaseSalary('0');
                  setProfileNotes('');
                }
              }}
              options={subsidiaryOptions}
            />

            <Select
              label="الموظف *"
              value={profileEmployeeId}
              onChange={e => {
                const nextEmpId = e.target.value;
                setProfileEmployeeId(nextEmpId);
                if (nextEmpId) {
                  const defaults = resolveEmployeeDefaultBaseSalary(nextEmpId);
                  setProfileBaseSalary(String(defaults.baseSalary));
                  setProfileNotes(salaryProfileByEmployeeId[nextEmpId]?.notes || '');
                }
              }}
              options={
                employees.filter(emp => isActiveStatus(emp.status) && emp.companyId === profileCompanyId)
                  .length > 0
                  ? employees
                      .filter(emp => isActiveStatus(emp.status) && emp.companyId === profileCompanyId)
                      .map(emp => ({
                        label: emp.displayName || emp.fullName || emp.email,
                        value: emp.id,
                      }))
                  : [{ label: 'لا يوجد موظفون نشطون في هذه الشركة', value: '' }]
              }
            />
          </div>

          <Input
            label="الراتب الثابت الأساسي (ج.م) *"
            type="number"
            min="0"
            step="0.01"
            required
            value={profileBaseSalary}
            onChange={e => setProfileBaseSalary(e.target.value)}
          />

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={profileSyncPending}
              onChange={e => setProfileSyncPending(e.target.checked)}
              className="rounded border-slate-300 text-[#22C55E] focus:ring-[#22C55E]"
            />
            <span>تطبيق الراتب الجديد على سجلات الرواتب قيد الانتظار لهذا الموظف</span>
          </label>

          <Textarea
            label="ملاحظات الراتب الثابت"
            rows={2}
            value={profileNotes}
            onChange={e => setProfileNotes(e.target.value)}
            placeholder="أي تفاصيل أو بنود متفق عليها..."
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsProfileModalOpen(false)}>
              إلغاء
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={isSavingProfile}
              disabled={!profileEmployeeId}
            >
              حفظ الراتب الثابت
            </Button>
          </div>
        </form>
      </Modal>

      {/* ================================================================== */}
      {/* MODAL: MARK SALARY AS PAID                                         */}
      {/* ================================================================== */}
      <Modal
        isOpen={Boolean(payingSalary)}
        onClose={() => setPayingSalary(null)}
        title="تأكيد صرف الراتب"
        subtitle={payingSalary ? `${payingSalary.employeeName} — شهر ${payingSalary.month}` : ''}
        maxWidth="md"
      >
        {payingSalary && (
          <div className="space-y-4" dir="rtl">
            <div className="rounded-2xl bg-slate-50 p-4 flex items-center justify-between text-xs">
              <span className="text-slate-600 font-semibold">صافي المبلغ للصرف:</span>
              <span className="text-base font-extrabold text-emerald-700 tabular-nums">
                {formatFinanceAmount(payingSalary.netSalary, payingSalary.currency)}
              </span>
            </div>

            <Input
              label="تاريخ الصرف"
              type="date"
              value={paySalaryDate}
              onChange={e => setPaySalaryDate(e.target.value)}
            />

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={paySalarySyncEntry}
                onChange={e => setPaySalarySyncEntry(e.target.checked)}
                className="rounded border-slate-300 text-[#22C55E] focus:ring-[#22C55E]"
              />
              <span>تسجيل قيد مصروف تلقائياً في السجل المالي (بدون تكرار)</span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setPayingSalary(null)}>
                إلغاء
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={isMarkingSalaryPaid}
                onClick={handleConfirmPaySalary}
              >
                تأكيد الصرف
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* ================================================================== */}
      {/* MODAL: CREATE / EDIT INVOICE (OUTGOING OR INCOMING)                */}
      {/* ================================================================== */}
      <Modal
        isOpen={isInvoiceModalOpen}
        onClose={() => setIsInvoiceModalOpen(false)}
        title={
          editingInvoice
            ? `تعديل الفاتورة ${editingInvoice.invoiceNumber}`
            : invDirection === 'incoming'
            ? 'تسجيل فاتورة واردة جديدة'
            : 'إنشاء فاتورة صادرة جديدة'
        }
        subtitle="فواتير صادرة (عملاء) وفواتير واردة (موردين وجهات) — جنيه مصري"
        maxWidth="3xl"
      >
        <form onSubmit={handleSaveInvoice} className="space-y-4" dir="rtl">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="نوع الفاتورة *"
              value={invDirection}
              onChange={e => {
                const nextDir = e.target.value as FinanceInvoiceDirection;
                setInvDirection(nextDir);
                if (!editingInvoice) {
                  setInvNumber(
                    suggestNextInvoiceNumber(invoices, invCompanyId, new Date().getFullYear(), nextDir)
                  );
                }
                if (nextDir === 'outgoing') {
                  const firstClient = clients.find(c => c.companyId === invCompanyId);
                  setInvClientId(firstClient?.id || '');
                } else {
                  setInvClientId('');
                }
              }}
              options={[
                { label: 'فاتورة صادرة (عميل / مستحقات لنا)', value: 'outgoing' },
                { label: 'فاتورة واردة (مورد / مستحقات علينا)', value: 'incoming' },
              ]}
            />

            <Select
              label="الشركة المرتبطة *"
              disabled={Boolean(editingInvoice)}
              value={invCompanyId}
              onChange={e => {
                const nextCid = e.target.value;
                setInvCompanyId(nextCid);
                if (!editingInvoice) {
                  setInvNumber(
                    suggestNextInvoiceNumber(invoices, nextCid, new Date().getFullYear(), invDirection)
                  );
                }
                if (invDirection === 'outgoing') {
                  const firstClient = clients.find(c => c.companyId === nextCid);
                  setInvClientId(firstClient?.id || '');
                } else {
                  setInvClientId('');
                }
                setInvProjectId('');
              }}
              options={subsidiaryOptions}
            />

            <Input
              label="رقم الفاتورة *"
              required
              value={invNumber}
              onChange={e => setInvNumber(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {invDirection === 'outgoing' ? (
              <Select
                label="العميل *"
                value={invClientId}
                onChange={e => {
                  setInvClientId(e.target.value);
                  setInvProjectId('');
                }}
                options={
                  invoiceModalClients.length > 0
                    ? invoiceModalClients.map(c => ({ label: c.name, value: c.id }))
                    : [{ label: 'لا يوجد عملاء مسجلون في هذه الشركة', value: '' }]
                }
              />
            ) : (
              <Input
                label="اسم المورد / الجهة *"
                required
                value={invVendorName}
                onChange={e => setInvVendorName(e.target.value)}
                placeholder="مثال: شركة الكهرباء / مورد معدات..."
              />
            )}

            <Select
              label="المشروع المرتبط (اختياري)"
              value={invProjectId}
              onChange={e => setInvProjectId(e.target.value)}
              options={[
                { label: 'بدون مشروع محدد', value: '' },
                ...invoiceModalProjects.map(p => ({ label: p.name, value: p.id })),
              ]}
            />
          </div>

          <Input
            label="الوصف العام للفاتورة"
            value={invDescription}
            onChange={e => setInvDescription(e.target.value)}
            placeholder="ملخص سريع عن الفاتورة أو الخدمات المشمولة"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="التاريخ / الإصدار *"
              type="date"
              required
              value={invIssueDate}
              onChange={e => setInvIssueDate(e.target.value)}
            />
            <Input
              label="تاريخ الاستحقاق *"
              type="date"
              required
              value={invDueDate}
              onChange={e => setInvDueDate(e.target.value)}
            />
            <Select
              label="حالة السداد *"
              value={invStatus}
              onChange={e => {
                const next = e.target.value as FinanceInvoiceStatus;
                setInvStatus(next);
                if (next === 'paid') {
                  setInvAmountPaid(String(invoicePreviewTotals.total));
                } else if (next === 'sent' || next === 'draft') {
                  setInvAmountPaid('0');
                }
              }}
              options={[
                { label: 'غير مسددة', value: 'sent' },
                { label: 'مسددة بالكامل', value: 'paid' },
                { label: 'مسددة جزئياً', value: 'partial' },
                { label: 'متأخرة (غير مسددة)', value: 'overdue' },
                { label: 'مسودة', value: 'draft' },
                { label: 'ملغاة', value: 'cancelled' },
              ]}
            />
          </div>

          {/* Line Items */}
          <div className="space-y-2.5 rounded-2xl border border-slate-200 p-4 bg-slate-50/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">بنود وقيمة الفاتورة *</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={() =>
                  setInvItems(prev => [...prev, { description: '', quantity: 1, unitPrice: 0 }])
                }
              >
                إضافة بند
              </Button>
            </div>

            {invItems.map((item, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <div className="sm:col-span-6">
                  <Input
                    label={idx === 0 ? 'وصف البند' : undefined}
                    required
                    value={item.description}
                    onChange={e =>
                      setInvItems(prev =>
                        prev.map((row, rIdx) =>
                          rIdx === idx ? { ...row, description: e.target.value } : row
                        )
                      )
                    }
                    placeholder="وصف الخدمة أو الصنف"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label={idx === 0 ? 'الكمية' : undefined}
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={String(item.quantity)}
                    onChange={e =>
                      setInvItems(prev =>
                        prev.map((row, rIdx) =>
                          rIdx === idx ? { ...row, quantity: Number(e.target.value) || 0 } : row
                        )
                      )
                    }
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    label={idx === 0 ? 'القيمة (ج.م)' : undefined}
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={String(item.unitPrice)}
                    onChange={e =>
                      setInvItems(prev =>
                        prev.map((row, rIdx) =>
                          rIdx === idx ? { ...row, unitPrice: Number(e.target.value) || 0 } : row
                        )
                      )
                    }
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end pb-1">
                  {invItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setInvItems(prev => prev.filter((_, rIdx) => rIdx !== idx))}
                      className="p-2 rounded-full text-rose-500 hover:bg-rose-50 cursor-pointer"
                      aria-label="حذف البند"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="نسبة الضريبة (%)"
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={invTaxPercent}
              onChange={e => setInvTaxPercent(e.target.value)}
            />
            <Input
              label="المبلغ المدفوع حتى الآن (ج.م)"
              type="number"
              min="0"
              step="0.01"
              value={invAmountPaid}
              onChange={e => setInvAmountPaid(e.target.value)}
            />
            <Input
              label="تاريخ السداد الفعلي"
              type="date"
              disabled={(Number(invAmountPaid) || 0) <= 0 && invStatus !== 'paid'}
              value={invPaidAt}
              onChange={e => setInvPaidAt(e.target.value)}
            />
          </div>

          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 grid grid-cols-3 gap-2 text-center text-xs">
            <div>
              <p className="text-slate-500">المجموع الفرعي</p>
              <p className="font-bold text-slate-900 mt-0.5 tabular-nums">
                {formatFinanceAmount(invoicePreviewTotals.subtotal)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">الضريبة ({invTaxPercent || 0}%)</p>
              <p className="font-bold text-slate-900 mt-0.5 tabular-nums">
                {formatFinanceAmount(invoicePreviewTotals.taxAmount)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">الإجمالي النهائي</p>
              <p className="font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                {formatFinanceAmount(invoicePreviewTotals.total)}
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={invSyncEntry}
              onChange={e => setInvSyncEntry(e.target.checked)}
              className="rounded border-slate-300 text-[#22C55E] focus:ring-[#22C55E]"
            />
            <span>
              {invDirection === 'incoming'
                ? 'مزامنة المسدد كمصروف تشغيلي (فواتير واردة) في السجل المالي بدون تكرار'
                : 'مزامنة المحصّل كقيد إيراد في السجل المالي بدون تكرار'}
            </span>
          </label>

          <Textarea
            label="ملاحظات الفاتورة"
            rows={2}
            value={invNotes}
            onChange={e => setInvNotes(e.target.value)}
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsInvoiceModalOpen(false)}>
              إلغاء
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={isSavingInvoice}
              disabled={invDirection === 'outgoing' ? !invClientId : !invVendorName.trim()}
            >
              {editingInvoice ? 'حفظ التعديلات' : 'حفظ الفاتورة'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ================================================================== */}
      {/* MODAL: RECORD INVOICE PAYMENT                                      */}
      {/* ================================================================== */}
      <Modal
        isOpen={Boolean(paymentModalInvoice)}
        onClose={() => setPaymentModalInvoice(null)}
        title={`تسجيل دفعة — ${paymentModalInvoice?.invoiceNumber || ''}`}
        subtitle={paymentModalInvoice?.clientName}
        maxWidth="md"
      >
        {paymentModalInvoice && (
          <form onSubmit={handleConfirmRecordPayment} className="space-y-4" dir="rtl">
            <div className="rounded-2xl bg-slate-50 p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">إجمالي الفاتورة:</span>
                <span className="font-bold tabular-nums">
                  {formatFinanceAmount(paymentModalInvoice.total, paymentModalInvoice.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">المدفوع سابقاً:</span>
                <span className="font-bold text-emerald-700 tabular-nums">
                  {formatFinanceAmount(paymentModalInvoice.amountPaid, paymentModalInvoice.currency)}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <span className="text-slate-700 font-bold">المتبقي المستحق:</span>
                <span className="font-extrabold text-amber-700 tabular-nums">
                  {formatFinanceAmount(
                    Math.max(
                      0,
                      roundCurrency(
                        (Number(paymentModalInvoice.total) || 0) -
                          (Number(paymentModalInvoice.amountPaid) || 0)
                      )
                    ),
                    paymentModalInvoice.currency
                  )}
                </span>
              </div>
            </div>

            <Input
              label="مبلغ الدفعة الجديدة (ج.م) *"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={paymentAddAmount}
              onChange={e => setPaymentAddAmount(e.target.value)}
            />

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={paymentSyncEntry}
                onChange={e => setPaymentSyncEntry(e.target.checked)}
                className="rounded border-slate-300 text-[#22C55E] focus:ring-[#22C55E]"
              />
              <span>
                {getInvoiceDirection(paymentModalInvoice) === 'incoming'
                  ? 'تحديث قيد المصروف التشغيلي في السجل المالي (بدون تكرار)'
                  : 'تحديث قيد الإيراد في السجل المالي (بدون تكرار)'}
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setPaymentModalInvoice(null)}>
                إلغاء
              </Button>
              <Button type="submit" variant="primary" size="sm" isLoading={isRecordingPayment}>
                تسجيل الدفعة
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* ================================================================== */}
      {/* MODAL: ADD / EDIT FIXED RECURRING EXPENSE                          */}
      {/* ================================================================== */}
      <Modal
        isOpen={isFixedModalOpen}
        onClose={() => setIsFixedModalOpen(false)}
        title={editingFixedExpense ? 'تعديل مصروف ثابت شهري' : 'إضافة مصروف ثابت شهري'}
        subtitle="مثل: إيجار المقر، فاتورة الإنترنت، الكهرباء والمياه، اشتراكات البرامج (جنيه مصري)"
        maxWidth="lg"
      >
        <form onSubmit={handleSaveFixedExpense} className="space-y-4" dir="rtl">
          {!editingFixedExpense && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500">اختصارات سريعة:</p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { title: 'إيجار المقر', category: 'إيجار' },
                  { title: 'اشتراك الإنترنت والاتصالات', category: 'إنترنت واتصالات' },
                  { title: 'كهرباء ومياه ومرافق', category: 'تشغيل ومرافق' },
                  { title: 'اشتراكات البرامج والأدوات', category: 'اشتراكات وبرامج' },
                  { title: 'صيانة ونظافة المقر', category: 'صيانة' },
                ].map(preset => (
                  <button
                    key={preset.title}
                    type="button"
                    onClick={() => {
                      setFixedTitle(preset.title);
                      setFixedCategory(preset.category);
                    }}
                    className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-[#E8F8EE] hover:text-[#15803D] text-slate-700 text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    {preset.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="الشركة التابعة *"
              disabled={Boolean(editingFixedExpense)}
              value={fixedCompanyId}
              onChange={e => setFixedCompanyId(e.target.value)}
              options={subsidiaryOptions}
            />

            <Select
              label="النوع المحاسبي *"
              value={fixedEntryType}
              onChange={e => setFixedEntryType(e.target.value as FinanceFixedExpenseEntryType)}
              options={[
                { label: 'مصروف تشغيلي (يُدرج ضمن التشغيلية)', value: 'operating_expense' },
                { label: 'مصروف عام', value: 'expense' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="اسم المصروف الثابت *"
              required
              value={fixedTitle}
              onChange={e => setFixedTitle(e.target.value)}
              placeholder="مثال: إيجار المقر الإداري"
            />
            <div>
              <Input
                label="التصنيف *"
                required
                list="finance-fixed-expense-categories"
                value={fixedCategory}
                onChange={e => setFixedCategory(e.target.value)}
                placeholder="إيجار، مرافق، اشتراكات..."
              />
              <datalist id="finance-fixed-expense-categories">
                {FINANCE_FIXED_EXPENSE_CATEGORIES.map(cat => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="المبلغ الشهري (ج.م) *"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={fixedAmount}
              onChange={e => setFixedAmount(e.target.value)}
              placeholder="0.00"
            />
            <Input
              label="يوم الاستحقاق الشهري (1-31) *"
              type="number"
              min="1"
              max="31"
              step="1"
              required
              value={fixedDueDay}
              onChange={e => setFixedDueDay(e.target.value)}
            />
            <Select
              label="طريقة الدفع الافتراضية"
              value={fixedPaymentMethod}
              onChange={e => setFixedPaymentMethod(e.target.value)}
              options={FINANCE_PAYMENT_METHODS.map(m => ({ label: m, value: m }))}
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={fixedIsActive}
              onChange={e => setFixedIsActive(e.target.checked)}
              className="rounded border-slate-300 text-[#22C55E] focus:ring-[#22C55E]"
            />
            <span>مصروف ثابت نشط (يُدرج تلقائياً عند توليد مصاريف الشهر)</span>
          </label>

          <Textarea
            label="ملاحظات وتفاصيل العقد / الحساب"
            rows={2}
            value={fixedNotes}
            onChange={e => setFixedNotes(e.target.value)}
            placeholder="مثال: اسم المالك، رقم العداد، أو تاريخ انتهاء العقد..."
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsFixedModalOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSavingFixed}>
              {editingFixedExpense ? 'حفظ التعديلات' : 'حفظ المصروف الثابت'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ================================================================== */}
      {/* MODAL: DELETE CONFIRMATION                                         */}
      {/* ================================================================== */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="تأكيد الحذف النهائي"
        subtitle="لا يمكن التراجع عن هذا الإجراء بعد التنفيذ"
        maxWidth="sm"
      >
        {deleteTarget && (
          <div className="space-y-4" dir="rtl">
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 flex items-start gap-3 text-xs text-rose-900">
              <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                {deleteTarget.kind === 'entry' &&
                  `هل أنت متأكد من حذف الحركة المالية "${deleteTarget.item.title}"؟`}
                {deleteTarget.kind === 'salary' &&
                  `هل أنت متأكد من حذف سجل راتب "${deleteTarget.item.employeeName}" (${deleteTarget.item.month})؟ سيتم حذف أي قيد مصروف مرتبط به أيضاً.`}
                {deleteTarget.kind === 'invoice' &&
                  `هل أنت متأكد من حذف الفاتورة "${deleteTarget.item.invoiceNumber}"؟ سيتم حذف أي قيد مرتبط بها أيضاً.`}
                {deleteTarget.kind === 'fixed_expense' &&
                  `هل أنت متأكد من حذف المصروف الثابت "${deleteTarget.item.title}"؟ ستظل المصاريف المسددة سابقاً في السجل المالي كما هي.`}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>
                إلغاء
              </Button>
              <Button variant="danger" size="sm" isLoading={isDeleting} onClick={handleConfirmDelete}>
                تأكيد الحذف
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Entry Review & Audit Details Modal */}
      <FinanceEntryReviewModal
        entry={reviewingEntry}
        company={reviewingEntry ? companyMap[reviewingEntry.companyId] : undefined}
        client={reviewingEntry?.clientId ? clientMap[reviewingEntry.clientId] : undefined}
        project={reviewingEntry?.projectId ? projectMap[reviewingEntry.projectId] : undefined}
        isReviewing={isMarkingReviewed}
        onApproveReview={handleApproveEntryReview}
        onExecuteDisbursement={handleExecuteWithdrawal}
        onEdit={openEditEntryModal}
        onClose={() => setReviewingEntry(null)}
      />

      {/* Printable Invoice Preview */}
      <FinancePrintInvoiceModal
        invoice={printInvoice}
        company={printInvoice ? companyMap[printInvoice.companyId] : undefined}
        client={printInvoice?.clientId ? clientMap[printInvoice.clientId] : undefined}
        project={printInvoice?.projectId ? projectMap[printInvoice.projectId] : undefined}
        onClose={() => setPrintInvoice(null)}
      />

      {/* Excel Import Preview & Validation Modal */}
      {currentUser && (
        <FinanceExcelImportModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          actor={currentUser}
          companies={companies}
          clients={clients}
          projects={projects}
          defaultCompanyId={defaultWriteCompanyId}
          onImported={count => {
            setIsImportModalOpen(false);
            showToast(`تم استيراد وحفظ ${count} حركة مالية بنجاح`, 'success');
            onRefresh();
          }}
          onError={msg => showToast(msg, 'error')}
        />
      )}
    </div>
  );
}
