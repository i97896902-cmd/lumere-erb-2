import React, { useEffect, useMemo, useState } from 'react';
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
  BarChart3,
} from 'lucide-react';
import {
  Client,
  DailyRevenue,
  FinanceEntry,
  FinanceEntryStatus,
  FinanceEntryType,
  FinanceExpense,
  FinanceInvoice,
  FinanceInvoiceItem,
  FinanceInvoiceStatus,
  FinanceSalary,
  FinanceSalaryProfile,
  FinanceSalaryStatus,
  InvoiceDirection,
  OperatingExpense,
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
  FINANCE_CURRENCIES,
  FINANCE_PAYMENT_METHODS,
  computeEntriesSummary,
  computeFinanceReportByCompany,
  computeFinanceReportByDay,
  computeFinanceReportByMonth,
  computeInvoiceTotals,
  computeSalaryNet,
  computeUnifiedFinanceSummary,
  dayKeyOf,
  filterFinanceEntries,
  formatEGP,
  formatFinanceAmount,
  getCurrentMonthYM,
  getEntryStatusLabel,
  getEntryTypeLabel,
  getInvoiceStatusLabel,
  getSalaryStatusLabel,
  monthKeyOf,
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
import { OverviewTab } from './OverviewTab';

interface FinanceViewProps {
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  salaryProfiles: FinanceSalaryProfile[];
  invoices: FinanceInvoice[];
  employees: User[];
  clients: Client[];
  projects: Project[];
  onRefresh: () => void;
}

type FinanceInnerTab = 'overview' | 'entries' | 'salaries' | 'invoices' | 'reports';

type DeleteConfirmTarget =
  | { kind: 'entry'; item: FinanceEntry }
  | { kind: 'salary'; item: FinanceSalary }
  | { kind: 'invoice'; item: FinanceInvoice }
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
  employees,
  clients,
  projects,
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

  // Internal tabs & unified month scope
  const [activeTab, setActiveTab] = useState<FinanceInnerTab>('overview');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => monthKeyOf(new Date()));
  const [isExporting, setIsExporting] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [overviewSearch, setOverviewSearch] = useState('');
  const [focusRevenue, setFocusRevenue] = useState<(() => void) | null>(null);
  const [reviewEntry, setReviewEntry] = useState<FinanceEntry | null>(null);
  const [reportScope, setReportScope] = useState<'day' | 'month' | 'company'>('day');

  // Real-time streams for DailyRevenue, OperatingExpense, FinanceExpense
  const [dailyRevenues, setDailyRevenues] = useState<DailyRevenue[]>([]);
  const [operatingExpenses, setOperatingExpenses] = useState<OperatingExpense[]>([]);
  const [directExpenses, setDirectExpenses] = useState<FinanceExpense[]>([]);

  useEffect(() => {
    if (!currentUser) return;
    const queryCompanyId = isGroupView ? null : activeCompanyId;
    const unsubs = [
      DataService.subscribeDailyRevenues(setDailyRevenues, queryCompanyId, undefined, currentUser),
      DataService.subscribeOperatingExpenses(setOperatingExpenses, queryCompanyId, currentUser),
      DataService.subscribeFinanceExpenses(setDirectExpenses, queryCompanyId, undefined, currentUser),
    ];
    return () => unsubs.forEach(unsub => unsub());
  }, [currentUser, isGroupView, activeCompanyId]);

  // Lookup maps
  const companyMap = useMemo(() => Object.fromEntries(companies.map(c => [c.id, c])), [companies]);
  const clientMap = useMemo(() => Object.fromEntries(clients.map(c => [c.id, c])), [clients]);
  const projectMap = useMemo(() => Object.fromEntries(projects.map(p => [p.id, p])), [projects]);
  const salaryProfileByEmployeeId = useMemo(
    () => Object.fromEntries(salaryProfiles.map(p => [p.employeeId, p])),
    [salaryProfiles]
  );

  // Company-scoped baseline data (Group View shows all subsidiaries; Subsidiary View shows active subsidiary)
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

  const todayKey = dayKeyOf(new Date());
  const unified = useMemo(
    () =>
      computeUnifiedFinanceSummary({
        revenues: dailyRevenues,
        operatingExpenses,
        expenses: directExpenses,
        entries: scopedEntries,
        salaries: scopedSalaries,
        invoices: scopedInvoices,
        month: selectedMonth,
        todayKey,
      }),
    [
      dailyRevenues,
      operatingExpenses,
      directExpenses,
      scopedEntries,
      scopedSalaries,
      scopedInvoices,
      selectedMonth,
      todayKey,
    ]
  );

  // ==========================================
  // TAB 1 STATE: ENTRIES
  // ==========================================
  const [entrySearch, setEntrySearch] = useState('');
  const [entryCompanyFilter, setEntryCompanyFilter] = useState<string>('all');
  const [entryMonthFilter, setEntryMonthFilter] = useState<string>('');
  const [entryStartDate, setEntryStartDate] = useState<string>('');
  const [entryEndDate, setEntryEndDate] = useState<string>('');
  const [entryTypeFilter, setEntryTypeFilter] = useState<'all' | FinanceEntryType>('all');
  const [entryStatusFilter, setEntryStatusFilter] = useState<'all' | FinanceEntryStatus>('all');

  const [isEntryModalOpen, setIsEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FinanceEntry | null>(null);
  const [entryCompanyId, setEntryCompanyId] = useState(defaultWriteCompanyId);
  const [entryType, setEntryType] = useState<FinanceEntryType>('income');
  const [entryCategory, setEntryCategory] = useState<string>('عملاء');
  const [entryTitle, setEntryTitle] = useState('');
  const [entryAmount, setEntryAmount] = useState('');
  const [entryCurrency, setEntryCurrency] = useState('EGP');
  const [entryDate, setEntryDate] = useState(() => formatLocalDate(new Date()));
  const [entryStatus, setEntryStatus] = useState<FinanceEntryStatus>('paid');
  const [entryClientId, setEntryClientId] = useState('');
  const [entryProjectId, setEntryProjectId] = useState('');
  const [entryPaymentMethod, setEntryPaymentMethod] = useState('تحويل بنكي');
  const [entryNotes, setEntryNotes] = useState('');
  const [isSavingEntry, setIsSavingEntry] = useState(false);

  // ==========================================
  // TAB 2 STATE: SALARIES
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
  const [salaryCurrency, setSalaryCurrency] = useState('EGP');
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
  const [profileCurrency, setProfileCurrency] = useState('EGP');
  const [profileNotes, setProfileNotes] = useState('');
  const [profileSyncPending, setProfileSyncPending] = useState(true);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [payingSalary, setPayingSalary] = useState<FinanceSalary | null>(null);
  const [paySalarySyncEntry, setPaySalarySyncEntry] = useState(true);
  const [paySalaryDate, setPaySalaryDate] = useState(() => formatLocalDate(new Date()));
  const [isMarkingSalaryPaid, setIsMarkingSalaryPaid] = useState(false);

  // ==========================================
  // TAB 3 STATE: INVOICES
  // ==========================================
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceCompanyFilter, setInvoiceCompanyFilter] = useState<string>('all');
  const [invoiceDirectionFilter, setInvoiceDirectionFilter] = useState<'all' | InvoiceDirection>('all');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<'all' | FinanceInvoiceStatus>('all');

  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<FinanceInvoice | null>(null);
  const [invDirection, setInvDirection] = useState<InvoiceDirection>('issued');
  const [invCompanyId, setInvCompanyId] = useState(defaultWriteCompanyId);
  const [invNumber, setInvNumber] = useState('');
  const [invClientId, setInvClientId] = useState('');
  const [invPartyName, setInvPartyName] = useState('');
  const [invProjectId, setInvProjectId] = useState('');
  const [invIssueDate, setInvIssueDate] = useState(() => formatLocalDate(new Date()));
  const [invDueDate, setInvDueDate] = useState(() => formatLocalDate(new Date()));
  const [invItems, setInvItems] = useState<FinanceInvoiceItem[]>([
    { description: '', quantity: 1, unitPrice: 0 },
  ]);
  const [invTaxPercent, setInvTaxPercent] = useState('0');
  const [invAmountPaid, setInvAmountPaid] = useState('0');
  const [invCurrency, setInvCurrency] = useState('EGP');
  const [invStatus, setInvStatus] = useState<FinanceInvoiceStatus>('sent');
  const [invNotes, setInvNotes] = useState('');
  const [invSyncEntry, setInvSyncEntry] = useState(true);
  const [isSavingInvoice, setIsSavingInvoice] = useState(false);

  const [paymentModalInvoice, setPaymentModalInvoice] = useState<FinanceInvoice | null>(null);
  const [paymentAddAmount, setPaymentAddAmount] = useState('');
  const [paymentSyncEntry, setPaymentSyncEntry] = useState(true);
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);

  const [printInvoice, setPrintInvoice] = useState<FinanceInvoice | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteConfirmTarget>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // ==========================================
  // FILTERED LISTS
  // ==========================================
  const filteredEntries = useMemo(
    () =>
      filterFinanceEntries(scopedEntries, {
        companyId: isGroupView ? entryCompanyFilter : activeCompanyId,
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

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    return scopedInvoices.filter(inv => {
      if (isGroupView && invoiceCompanyFilter !== 'all' && inv.companyId !== invoiceCompanyFilter) {
        return false;
      }
      const dir = inv.direction === 'received' ? 'received' : 'issued';
      if (invoiceDirectionFilter !== 'all' && dir !== invoiceDirectionFilter) {
        return false;
      }
      const effectiveStatus = resolveInvoiceEffectiveStatus(inv);
      if (invoiceStatusFilter !== 'all' && effectiveStatus !== invoiceStatusFilter) {
        return false;
      }
      if (q) {
        const hay = `${inv.invoiceNumber} ${inv.clientName} ${inv.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    scopedInvoices,
    isGroupView,
    invoiceCompanyFilter,
    invoiceDirectionFilter,
    invoiceStatusFilter,
    invoiceSearch,
  ]);

  const dailyReportRows = useMemo(
    () =>
      computeFinanceReportByDay({
        revenues: dailyRevenues,
        expenses: directExpenses,
        entries: scopedEntries,
        month: selectedMonth,
      }),
    [dailyRevenues, directExpenses, scopedEntries, selectedMonth]
  );

  const monthlyReportRows = useMemo(
    () =>
      computeFinanceReportByMonth({
        revenues: dailyRevenues,
        operatingExpenses,
        expenses: directExpenses,
        entries: scopedEntries,
        salaries: scopedSalaries,
        invoices: scopedInvoices,
      }),
    [dailyRevenues, operatingExpenses, directExpenses, scopedEntries, scopedSalaries, scopedInvoices]
  );

  const companyReportRows = useMemo(
    () =>
      computeFinanceReportByCompany({
        companyIds: (isGroupView ? subsidiaries.map(s => s.id) : [activeCompanyId]).filter(
          id => id && id !== PARENT_COMPANY_ID
        ),
        revenues: dailyRevenues,
        operatingExpenses,
        expenses: directExpenses,
        entries: scopedEntries,
        salaries: scopedSalaries,
        invoices: scopedInvoices,
        month: selectedMonth,
      }),
    [
      isGroupView,
      subsidiaries,
      activeCompanyId,
      dailyRevenues,
      operatingExpenses,
      directExpenses,
      scopedEntries,
      scopedSalaries,
      scopedInvoices,
      selectedMonth,
    ]
  );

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
  // HANDLERS: ENTRIES CRUD
  // ==========================================
  const openCreateEntryModal = () => {
    const defaultCid = isGroupView
      ? entryCompanyFilter !== 'all'
        ? entryCompanyFilter
        : defaultWriteCompanyId
      : defaultWriteCompanyId;
    setEditingEntry(null);
    setEntryCompanyId(defaultCid);
    setEntryType('income');
    setEntryCategory('عملاء');
    setEntryTitle('');
    setEntryAmount('');
    setEntryCurrency('EGP');
    setEntryDate(formatLocalDate(new Date()));
    setEntryStatus('paid');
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
    setEntryCurrency(entry.currency || 'EGP');
    setEntryDate((entry.date || formatLocalDate(new Date())).slice(0, 10));
    setEntryStatus(entry.status);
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
      showToast('يرجى إدخال عنوان الحركة المالية', 'error');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      showToast('يرجى إدخال مبلغ صحيح أكبر من صفر', 'error');
      return;
    }

    setIsSavingEntry(true);
    try {
      if (editingEntry) {
        await DataService.updateFinanceEntry(
          editingEntry.id,
          {
            companyId: editingEntry.companyId,
            type: entryType,
            category: entryCategory.trim() || 'أخرى',
            title: entryTitle.trim(),
            amount: numericAmount,
            currency: entryCurrency,
            date: entryDate,
            status: entryStatus,
            clientId: entryClientId || undefined,
            projectId: entryProjectId || undefined,
            paymentMethod: entryPaymentMethod.trim() || undefined,
            notes: entryNotes.trim() || undefined,
          },
          currentUser
        );
        showToast('تم تحديث الحركة المالية بنجاح', 'success');
      } else {
        await DataService.createFinanceEntry(
          {
            companyId: entryCompanyId,
            type: entryType,
            category: entryCategory.trim() || 'أخرى',
            title: entryTitle.trim(),
            amount: numericAmount,
            currency: entryCurrency,
            date: entryDate,
            status: entryStatus,
            clientId: entryClientId || undefined,
            projectId: entryProjectId || undefined,
            paymentMethod: entryPaymentMethod.trim() || undefined,
            notes: entryNotes.trim() || undefined,
          },
          currentUser
        );
        showToast('تم إضافة الحركة المالية بنجاح', 'success');
      }
      setIsEntryModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الحركة المالية', 'error');
    } finally {
      setIsSavingEntry(false);
    }
  };

  // ==========================================
  // HANDLERS: SALARIES CRUD + BULK GENERATE
  // ==========================================
  const resolveEmployeeDefaultBaseSalary = (empId: string): { baseSalary: number; currency: string } => {
    const profile = salaryProfileByEmployeeId[empId];
    if (profile) {
      return { baseSalary: profile.baseSalary, currency: profile.currency || 'EGP' };
    }
    const prev = salaries
      .filter(s => s.employeeId === empId)
      .sort((a, b) => b.month.localeCompare(a.month))[0];
    return { baseSalary: prev?.baseSalary ?? 0, currency: prev?.currency || 'EGP' };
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
        const resolvedCurrency = profile ? profile.currency : (prevSalaries[0]?.currency ?? 'EGP');

        await DataService.createFinanceSalary(
          {
            companyId: emp.companyId || defaultWriteCompanyId,
            employeeId: emp.id,
            employeeName: emp.displayName || emp.fullName || emp.email,
            month: targetMonth,
            baseSalary: resolvedBase,
            bonus: 0,
            deductions: 0,
            currency: resolvedCurrency,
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
      : { baseSalary: 0, currency: 'EGP' };
    const existingProfile = chosenEmp ? salaryProfileByEmployeeId[chosenEmp.id] : undefined;

    setProfileCompanyId(cid);
    setProfileEmployeeId(chosenEmp?.id || '');
    setProfileBaseSalary(String(defaults.baseSalary));
    setProfileCurrency(defaults.currency);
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
          currency: profileCurrency,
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
      : { baseSalary: 0, currency: 'EGP' };

    setEditingSalary(null);
    setSalaryCompanyId(cid);
    setSalaryEmployeeId(firstEmp?.id || '');
    setSalaryMonth(salaryMonthFilter || getCurrentMonthYM());
    setSalaryBase(String(defaults.baseSalary));
    setSalaryBonus('0');
    setSalaryDeductions('0');
    setSalaryCurrency(defaults.currency);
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
    setSalaryCurrency(sal.currency || 'EGP');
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
            currency: salaryCurrency,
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
              currency: salaryCurrency,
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
            currency: salaryCurrency,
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
              currency: salaryCurrency,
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
  // HANDLERS: INVOICES CRUD + PAYMENT
  // ==========================================
  const openCreateInvoiceModal = (direction: InvoiceDirection = 'issued') => {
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
    setInvDirection(direction);
    setInvCompanyId(cid);
    setInvNumber(suggestNextInvoiceNumber(invoices, cid));
    setInvClientId(direction === 'issued' ? cidClients[0]?.id || '' : '');
    setInvPartyName(direction === 'issued' ? cidClients[0]?.name || '' : '');
    setInvProjectId('');
    setInvIssueDate(today);
    setInvDueDate(formatLocalDate(due));
    setInvItems([{ description: '', quantity: 1, unitPrice: 0 }]);
    setInvTaxPercent('0');
    setInvAmountPaid('0');
    setInvCurrency('EGP');
    setInvStatus('sent');
    setInvNotes('');
    setInvSyncEntry(true);
    setIsInvoiceModalOpen(true);
  };

  const openEditInvoiceModal = (inv: FinanceInvoice) => {
    setEditingInvoice(inv);
    setInvDirection(inv.direction === 'received' ? 'received' : 'issued');
    setInvCompanyId(inv.companyId);
    setInvNumber(inv.invoiceNumber);
    setInvClientId(inv.clientId || '');
    setInvPartyName(inv.clientName || '');
    setInvProjectId(inv.projectId || '');
    setInvIssueDate((inv.issueDate || formatLocalDate(new Date())).slice(0, 10));
    setInvDueDate((inv.dueDate || formatLocalDate(new Date())).slice(0, 10));
    setInvItems(
      inv.items.length > 0
        ? inv.items.map(i => ({ ...i }))
        : [{ description: '', quantity: 1, unitPrice: 0 }]
    );
    setInvTaxPercent(String(inv.taxPercent ?? 0));
    setInvAmountPaid(String(inv.amountPaid ?? 0));
    setInvCurrency(inv.currency || 'EGP');
    setInvStatus(inv.status);
    setInvNotes(inv.notes || '');
    setInvSyncEntry(true);
    setIsInvoiceModalOpen(true);
  };

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const client = invClientId
      ? clients.find(c => c.id === invClientId && c.companyId === invCompanyId)
      : undefined;
    const resolvedPartyName = (client?.name || invPartyName).trim();
    if (!resolvedPartyName) {
      showToast('يرجى إدخال اسم الشركة / الجهة المرتبطة بالفاتورة', 'error');
      return;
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

    setIsSavingInvoice(true);
    try {
      if (editingInvoice) {
        await DataService.updateFinanceInvoice(
          editingInvoice.id,
          {
            companyId: editingInvoice.companyId,
            direction: invDirection,
            invoiceNumber: invNumber.trim(),
            clientId: client?.id || '',
            clientName: resolvedPartyName,
            projectId: invProjectId || undefined,
            issueDate: invIssueDate,
            dueDate: invDueDate,
            items: cleanItems,
            taxPercent: Number(invTaxPercent) || 0,
            amountPaid: Number(invAmountPaid) || 0,
            currency: invCurrency,
            status: invStatus,
            notes: invNotes.trim() || undefined,
          },
          currentUser,
          { syncFinanceEntry: invSyncEntry }
        );
        showToast('تم تحديث الفاتورة بنجاح', 'success');
      } else {
        await DataService.createFinanceInvoice(
          {
            companyId: invCompanyId,
            direction: invDirection,
            invoiceNumber: invNumber.trim(),
            clientId: client?.id || '',
            clientName: resolvedPartyName,
            projectId: invProjectId || undefined,
            issueDate: invIssueDate,
            dueDate: invDueDate,
            items: cleanItems,
            taxPercent: Number(invTaxPercent) || 0,
            amountPaid: Number(invAmountPaid) || 0,
            currency: invCurrency,
            status: invStatus,
            notes: invNotes.trim() || undefined,
          },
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
            مركز الإدارة المالية الحصري لمدير المجموعة الأعلى: الإيرادات والمصروفات، مسيّر الرواتب، وفواتير العملاء.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="تحديد الشهر المالي"
            type="month"
            value={selectedMonth}
            onChange={e => e.target.value && setSelectedMonth(e.target.value)}
            className="h-9 rounded-full bg-white border border-slate-200/90 px-3 text-xs font-semibold text-slate-700 outline-none focus:border-[#22C55E]"
          />
          {activeTab === 'overview' && (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-4" />
              <input
                aria-label="البحث في الفواتير"
                value={overviewSearch}
                onChange={e => setOverviewSearch(e.target.value)}
                placeholder="بحث في الفواتير"
                className="h-9 w-full min-w-52 rounded-full bg-field-2 px-4 pr-4 pl-9 text-xs text-ink outline-none"
              />
            </div>
          )}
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
              id="btn-finance-add-revenue"
              size="sm"
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => focusRevenue?.()}
            >
              تسجيل إيراد
            </Button>
          )}
          {activeTab === 'entries' && (
            <Button
              id="btn-finance-add-entry"
              size="sm"
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={openCreateEntryModal}
            >
              إضافة حركة مالية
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
            <Button
              id="btn-finance-add-invoice"
              size="sm"
              variant="primary"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => openCreateInvoiceModal('issued')}
            >
              إنشاء فاتورة
            </Button>
          )}
        </div>
      </div>

      {/* Overview KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Card className="p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-500">الإيراد الشهري ({selectedMonth})</p>
            <p className="text-lg font-extrabold text-emerald-700 mt-1.5 tabular-nums">
              {formatEGP(unified.monthlyRevenue)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              إيراد اليوم: {formatEGP(unified.dailyRevenueToday)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-500">الرصيد الفعلي الصافي</p>
            <p
              className={`text-lg font-extrabold mt-1.5 tabular-nums ${
                unified.realizedNetBalance < 0 ? 'text-rose-700' : 'text-slate-900'
              }`}
            >
              {formatEGP(unified.realizedNetBalance)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              المتوقع بعد المستحقات: {formatEGP(unified.projectedNetBalance)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-500">المصاريف التشغيلية</p>
            <p className="text-lg font-extrabold text-orange-700 mt-1.5 tabular-nums">
              {formatEGP(unified.totalOperatingExpenses)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              ثابتة: {formatEGP(unified.fixedOperating)} · مباشرة: {formatEGP(unified.variableExpenses + unified.manualPaidExpenses)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
            <TrendingDown className="w-5 h-5" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-500">المسحوبات</p>
            <p className="text-lg font-extrabold text-purple-700 mt-1.5 tabular-nums">
              {formatEGP(unified.paidWithdrawals)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              معلق (غير مخصوم): {formatEGP(unified.pendingWithdrawals)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-500">الرواتب الشهرية</p>
            <p className="text-lg font-extrabold text-slate-900 mt-1.5 tabular-nums">
              {formatEGP(unified.totalSalaries)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              تم الصرف: {formatEGP(unified.paidSalaries)} · معلق: {formatEGP(unified.pendingSalaries)}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
        </Card>

        <Card className="p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-slate-500">مستحقات الفواتير</p>
            <p className="text-lg font-extrabold text-amber-700 mt-1.5 tabular-nums">
              {formatEGP(unified.issuedUnpaid)}
            </p>
            <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
              واردة علينا: {formatEGP(unified.receivedUnpaid)} · متأخرة: {unified.overdueInvoicesCount}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
        </Card>
      </div>

      {/* Internal Section Tabs */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200/80 w-fit">
        <button
          id="tab-finance-overview"
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
            activeTab === 'overview'
              ? 'bg-[#18181B] text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          النظرة العامة
        </button>
        <button
          id="tab-finance-entries"
          type="button"
          onClick={() => setActiveTab('entries')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'entries'
              ? 'bg-[#18181B] text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Wallet className="w-3.5 h-3.5" />
          <span>الحركات المالية ({scopedEntries.length})</span>
        </button>

        <button
          id="tab-finance-salaries"
          type="button"
          onClick={() => setActiveTab('salaries')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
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
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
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
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === 'reports'
              ? 'bg-[#18181B] text-white'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>التقارير والسجل</span>
        </button>
      </div>

      {activeTab === 'overview' && (
        <OverviewTab
          selectedMonth={selectedMonth}
          revenues={dailyRevenues}
          operating={operatingExpenses}
          expenses={directExpenses}
          entries={scopedEntries}
          invoices={scopedInvoices}
          companies={companies}
          summary={unified}
          search={overviewSearch}
          onFocusRevenue={setFocusRevenue}
          onOpenInvoiceModal={(dir, inv) => {
            if (inv) openEditInvoiceModal(inv);
            else openCreateInvoiceModal(dir);
          }}
          onReviewEntry={setReviewEntry}
        />
      )}

      {/* ================================================================== */}
      {/* TAB 1: REVENUE & EXPENSES (الحركات المالية)                         */}
      {/* ================================================================== */}
      {activeTab === 'entries' && (
        <div className="space-y-4">
          {/* Filters */}
          <Card className="p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="relative">
                <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={entrySearch}
                  onChange={e => setEntrySearch(e.target.value)}
                  placeholder="بحث بالعنوان، التصنيف، العميل، المشروع..."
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
                <option value="paid">مدفوع</option>
                <option value="pending">قيد الانتظار</option>
                <option value="overdue">متأخر</option>
                <option value="cancelled">ملغي</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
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
              <p className="text-[11px] font-semibold text-slate-500">الإيرادات</p>
              <p className="text-sm font-extrabold text-emerald-700 mt-1 tabular-nums">
                {formatFinanceAmount(filteredEntriesSummary.totalIncome)}
              </p>
            </Card>
            <Card className="p-3.5">
              <p className="text-[11px] font-semibold text-slate-500">المصروفات</p>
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
              <p className="text-[11px] font-semibold text-slate-500">المسحوبات</p>
              <p className="text-sm font-extrabold text-purple-700 mt-1 tabular-nums">
                {formatFinanceAmount(filteredEntriesSummary.totalWithdrawals)}
              </p>
            </Card>
            <Card className="p-3.5 col-span-2 md:col-span-1">
              <p className="text-[11px] font-semibold text-slate-500">الصافي للفترة</p>
              <p
                className={`text-sm font-extrabold mt-1 tabular-nums ${
                  filteredEntriesSummary.netBalance >= 0 ? 'text-slate-900' : 'text-rose-700'
                }`}
              >
                {formatFinanceAmount(filteredEntriesSummary.netBalance)}
              </p>
            </Card>
          </div>

          {filteredEntries.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-6 h-6" />}
              title="لا توجد حركات مالية مطابقة"
              description="سجل الإيرادات والمصروفات أو عدّل الفلاتر لعرض الحركات المسجلة."
              action={
                <Button size="sm" variant="primary" leftIcon={<Plus className="w-4 h-4" />} onClick={openCreateEntryModal}>
                  إضافة حركة مالية
                </Button>
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <Card className="hidden md:block overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-4 font-bold">التاريخ</th>
                        <th className="py-3 px-4 font-bold">الشركة</th>
                        <th className="py-3 px-4 font-bold">النوع</th>
                        <th className="py-3 px-4 font-bold">التصنيف</th>
                        <th className="py-3 px-4 font-bold">العنوان</th>
                        <th className="py-3 px-4 font-bold">العميل / المشروع</th>
                        <th className="py-3 px-4 font-bold">المبلغ</th>
                        <th className="py-3 px-4 font-bold">الحالة</th>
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
                            <td className="py-3 px-4 tabular-nums text-slate-600">
                              {(entry.date || '').slice(0, 10)}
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
                            </td>
                            <td className="py-3 px-4 text-slate-700">{entry.category}</td>
                            <td className="py-3 px-4">
                              <div className="font-bold text-slate-900">{entry.title}</div>
                              {entry.sourceType && (
                                <span className="text-[10px] text-slate-400">
                                  {entry.sourceType === 'salary'
                                    ? 'مربوط بسجل رواتب'
                                    : 'مربوط بفاتورة عميل'}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-slate-600">
                              {client || project ? (
                                <div className="space-y-0.5">
                                  {client && <div className="font-medium">{client.name}</div>}
                                  {project && (
                                    <div className="text-[11px] text-slate-400">{project.name}</div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td
                              className={`py-3 px-4 font-extrabold tabular-nums ${getEntryAmountTextClass(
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
                                {getEntryStatusLabel(entry.status)}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center justify-center gap-1.5">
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

              {/* Mobile Cards */}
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
                      </div>
                      <span
                        className={`text-xs font-extrabold tabular-nums ${getEntryAmountTextClass(
                          entry.type
                        )}`}
                      >
                        {formatFinanceAmount(entry.amount, entry.currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                      <span className="text-[11px] font-semibold text-slate-600">
                        {getEntryTypeLabel(entry.type)} — {getEntryStatusLabel(entry.status)}
                      </span>
                      <div className="flex items-center gap-1.5">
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
      {/* TAB 2: EMPLOYEE SALARIES / PAYROLL (الرواتب)                       */}
      {/* ================================================================== */}
      {activeTab === 'salaries' && (
        <div className="space-y-4">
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

          {/* Fixed Base Salaries Directory (SUPER_ADMIN only) */}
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
                            <button
                              type="button"
                              onClick={() => openProfileModalForEmployee(emp)}
                              className="px-3 py-1 rounded-full bg-[#E8F8EE] hover:bg-[#DCFCE7] text-[#15803D] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Edit2 className="w-3 h-3" />
                              <span>{profile ? 'تغيير الراتب' : 'تعيين راتب'}</span>
                            </button>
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
      {/* TAB 3: CLIENT INVOICES (الفواتير)                                   */}
      {/* ================================================================== */}
      {activeTab === 'invoices' && (
        <div className="space-y-4">
          <Card className="p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 w-full">
              <div className="relative w-full sm:w-72">
                <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={invoiceSearch}
                  onChange={e => setInvoiceSearch(e.target.value)}
                  placeholder="بحث برقم الفاتورة أو اسم العميل..."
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
                value={invoiceDirectionFilter}
                onChange={e =>
                  setInvoiceDirectionFilter(e.target.value as 'all' | InvoiceDirection)
                }
                className="px-4 py-2 text-xs bg-[#F1F3F5] rounded-full border border-transparent text-slate-700 font-medium focus:bg-white focus:border-[#22C55E] focus:outline-none"
              >
                <option value="all">جميع الفواتير (صادرة وواردة)</option>
                <option value="issued">فواتير صادرة</option>
                <option value="received">فواتير واردة</option>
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
                <option value="sent">مرسلة</option>
                <option value="partial">مدفوعة جزئياً</option>
                <option value="paid">مدفوعة</option>
                <option value="overdue">متأخرة</option>
                <option value="cancelled">ملغاة</option>
              </select>
            </div>
          </Card>

          {filteredInvoices.length === 0 ? (
            <EmptyState
              icon={<FileText className="w-6 h-6" />}
              title="لا توجد فواتير مطابقة"
              description="أنشئ فواتير العملاء مع حساب الضريبة والدفعات وإمكانية الطباعة الاحترافية."
              action={
                <Button size="sm" variant="primary" leftIcon={<Plus className="w-4 h-4" />} onClick={() => openCreateInvoiceModal('issued')}>
                  إنشاء فاتورة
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
                        <th className="py-3 px-4 font-bold">رقم الفاتورة</th>
                        <th className="py-3 px-4 font-bold">الشركة</th>
                        <th className="py-3 px-4 font-bold">العميل</th>
                        <th className="py-3 px-4 font-bold">الإصدار / الاستحقاق</th>
                        <th className="py-3 px-4 font-bold">الإجمالي</th>
                        <th className="py-3 px-4 font-bold">المدفوع</th>
                        <th className="py-3 px-4 font-bold">المتبقي</th>
                        <th className="py-3 px-4 font-bold">الحالة</th>
                        <th className="py-3 px-4 font-bold text-center">الإجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredInvoices.map(inv => {
                        const effectiveStatus = resolveInvoiceEffectiveStatus(inv);
                        const isOverdue = effectiveStatus === 'overdue';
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
                            <td className="py-3 px-4 font-mono font-bold text-slate-900">
                              {inv.invoiceNumber}
                            </td>
                            <td className="py-3 px-4 text-slate-700">
                              {companyMap[inv.companyId]?.name || inv.companyId}
                            </td>
                            <td className="py-3 px-4 font-semibold text-slate-900">
                              {inv.clientName || clientMap[inv.clientId]?.name || '—'}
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
                            <td className="py-3 px-4 tabular-nums text-emerald-700 font-semibold">
                              {formatFinanceAmount(inv.amountPaid, inv.currency)}
                            </td>
                            <td className="py-3 px-4 tabular-nums text-amber-700 font-bold">
                              {formatFinanceAmount(remaining, inv.currency)}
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
                                {getInvoiceStatusLabel(effectiveStatus)}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center justify-center gap-1.5">
                                {effectiveStatus !== 'paid' && effectiveStatus !== 'cancelled' && (
                                  <button
                                    type="button"
                                    title="تسجيل دفعة"
                                    onClick={() => openRecordPaymentModal(inv)}
                                    className="px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <CreditCard className="w-3 h-3" />
                                    <span>دفعة</span>
                                  </button>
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
                  const effectiveStatus = resolveInvoiceEffectiveStatus(inv);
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
                        <span>{getInvoiceStatusLabel(effectiveStatus)}</span>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-slate-100">
                        {effectiveStatus !== 'paid' && effectiveStatus !== 'cancelled' && (
                          <Button size="sm" variant="primary" onClick={() => openRecordPaymentModal(inv)}>
                            تسجيل دفعة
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
      {/* TAB 4: REPORTS & AUDIT LOG (التقارير والسجل)                       */}
      {/* ================================================================== */}
      {activeTab === 'reports' && (
        <div className="space-y-4">
          <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setReportScope('day')}
                className={`px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  reportScope === 'day' ? 'bg-[#18181B] text-white' : 'bg-[#F1F3F5] text-slate-700'
                }`}
              >
                تقرير حسب اليوم ({selectedMonth})
              </button>
              <button
                type="button"
                onClick={() => setReportScope('month')}
                className={`px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  reportScope === 'month' ? 'bg-[#18181B] text-white' : 'bg-[#F1F3F5] text-slate-700'
                }`}
              >
                تقرير حسب الشهر
              </button>
              <button
                type="button"
                onClick={() => setReportScope('company')}
                className={`px-4 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                  reportScope === 'company' ? 'bg-[#18181B] text-white' : 'bg-[#F1F3F5] text-slate-700'
                }`}
              >
                تقرير حسب الشركة ({selectedMonth})
              </button>
            </div>
            <span className="text-xs text-slate-500">جميع الأرقام بالجنيه المصري (EGP)</span>
          </Card>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              {reportScope === 'day' && (
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">التاريخ</th>
                      <th className="py-3 px-4 font-bold">الإيرادات</th>
                      <th className="py-3 px-4 font-bold">المصاريف</th>
                      <th className="py-3 px-4 font-bold">المسحوبات المصروفة</th>
                      <th className="py-3 px-4 font-bold">الصافي اليومي</th>
                      <th className="py-3 px-4 font-bold">عدد العمليات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dailyReportRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400">
                          لا توجد عمليات مسجلة في هذا الشهر.
                        </td>
                      </tr>
                    ) : (
                      dailyReportRows.map(row => (
                        <tr key={row.date} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-semibold tabular-nums">{row.date}</td>
                          <td className="py-3 px-4 text-emerald-700 font-bold tabular-nums">{formatEGP(row.revenue)}</td>
                          <td className="py-3 px-4 text-rose-700 tabular-nums">{formatEGP(row.expenses)}</td>
                          <td className="py-3 px-4 text-purple-700 tabular-nums">{formatEGP(row.withdrawals)}</td>
                          <td className={`py-3 px-4 font-extrabold tabular-nums ${row.net < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                            {formatEGP(row.net)}
                          </td>
                          <td className="py-3 px-4 tabular-nums">{row.count}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {reportScope === 'month' && (
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">الشهر</th>
                      <th className="py-3 px-4 font-bold">الإيراد الشهري</th>
                      <th className="py-3 px-4 font-bold">الرواتب المصروفة</th>
                      <th className="py-3 px-4 font-bold">المصاريف التشغيلية</th>
                      <th className="py-3 px-4 font-bold">المسحوبات المصروفة</th>
                      <th className="py-3 px-4 font-bold">الصافي الفعلي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthlyReportRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400">
                          لا توجد بيانات شهرية مسجلة بعد.
                        </td>
                      </tr>
                    ) : (
                      monthlyReportRows.map(row => (
                        <tr key={row.month} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-semibold tabular-nums">{row.month}</td>
                          <td className="py-3 px-4 text-emerald-700 font-bold tabular-nums">{formatEGP(row.revenue)}</td>
                          <td className="py-3 px-4 text-slate-700 tabular-nums">{formatEGP(row.salaries)}</td>
                          <td className="py-3 px-4 text-orange-700 tabular-nums">{formatEGP(row.operating)}</td>
                          <td className="py-3 px-4 text-purple-700 tabular-nums">{formatEGP(row.withdrawals)}</td>
                          <td className={`py-3 px-4 font-extrabold tabular-nums ${row.net < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                            {formatEGP(row.net)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}

              {reportScope === 'company' && (
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">الشركة</th>
                      <th className="py-3 px-4 font-bold">الإيراد</th>
                      <th className="py-3 px-4 font-bold">الرواتب</th>
                      <th className="py-3 px-4 font-bold">التشغيل</th>
                      <th className="py-3 px-4 font-bold">المسحوبات</th>
                      <th className="py-3 px-4 font-bold">مستحق لنا (صادر)</th>
                      <th className="py-3 px-4 font-bold">مستحق علينا (وارد)</th>
                      <th className="py-3 px-4 font-bold">الصافي الفعلي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {companyReportRows.map(row => (
                      <tr key={row.companyId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-bold text-slate-900">
                          {companyMap[row.companyId]?.name || row.companyId}
                        </td>
                        <td className="py-3 px-4 text-emerald-700 font-bold tabular-nums">{formatEGP(row.revenue)}</td>
                        <td className="py-3 px-4 tabular-nums">{formatEGP(row.salaries)}</td>
                        <td className="py-3 px-4 text-orange-700 tabular-nums">{formatEGP(row.operating)}</td>
                        <td className="py-3 px-4 text-purple-700 tabular-nums">{formatEGP(row.withdrawals)}</td>
                        <td className="py-3 px-4 text-amber-700 tabular-nums">{formatEGP(row.issuedUnpaid)}</td>
                        <td className="py-3 px-4 text-rose-700 tabular-nums">{formatEGP(row.receivedUnpaid)}</td>
                        <td className={`py-3 px-4 font-extrabold tabular-nums ${row.net < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                          {formatEGP(row.net)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </Card>

          {/* Audit Log of Recent Financial Transactions */}
          <Card className="p-5">
            <h3 className="text-sm font-bold text-slate-900 mb-3">سجل العمليات المالية السابقة ({scopedEntries.length})</h3>
            {scopedEntries.length === 0 ? (
              <p className="text-xs text-slate-400">لا توجد عمليات مسجلة في السجل بعد.</p>
            ) : (
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {scopedEntries.slice(0, 30).map(entry => (
                  <div key={entry.id} className="flex items-center justify-between py-2.5 text-xs gap-2">
                    <div className="min-w-0">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ml-2 ${getEntryTypeBadgeClass(entry.type)}`}>
                        {getEntryTypeLabel(entry.type)}
                      </span>
                      <span className="font-semibold text-slate-900">{entry.title}</span>
                      <span className="text-slate-400 mr-2 tabular-nums">
                        · {(entry.date || '').slice(0, 10)} · {companyMap[entry.companyId]?.name || entry.companyId}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`font-bold tabular-nums ${getEntryAmountTextClass(entry.type)}`}>
                        {formatEGP(entry.amount)}
                      </span>
                      <span className="text-[10px] text-slate-500">{getEntryStatusLabel(entry.status)}</span>
                      <button
                        type="button"
                        onClick={() => setReviewEntry(entry)}
                        className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer"
                        title="مراجعة التفاصيل"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ================================================================== */}
      {/* MODAL: ADD / EDIT FINANCE ENTRY                                    */}
      {/* ================================================================== */}
      <Modal
        isOpen={isEntryModalOpen}
        onClose={() => setIsEntryModalOpen(false)}
        title={editingEntry ? 'تعديل حركة مالية' : 'إضافة حركة مالية جديدة'}
        subtitle="تسجيل إيراد أو مصروف مرتبط بشركة تابعة"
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
                }
              }}
              options={[
                { label: 'إيرادات', value: 'income' },
                { label: 'مصروفات', value: 'expense' },
                { label: 'مصاريف تشغيلية', value: 'operating_expense' },
                { label: 'مسحوبات', value: 'withdrawal' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="العنوان / البيان *"
              required
              value={entryTitle}
              onChange={e => setEntryTitle(e.target.value)}
              placeholder="مثال: دفعة مشروع تصميم هوية بصرية"
            />

            <div>
              <Input
                label="التصنيف *"
                required
                list="finance-category-suggestions"
                value={entryCategory}
                onChange={e => setEntryCategory(e.target.value)}
                placeholder="رواتب، إيجار، معدات..."
              />
              <datalist id="finance-category-suggestions">
                {FINANCE_CATEGORIES.map(cat => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="المبلغ *"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={entryAmount}
              onChange={e => setEntryAmount(e.target.value)}
              placeholder="0.00"
            />
            <Select
              label="العملة *"
              value={entryCurrency}
              onChange={e => setEntryCurrency(e.target.value)}
              options={FINANCE_CURRENCIES.map(c => ({ label: c, value: c }))}
            />
            <Input
              label="التاريخ *"
              type="date"
              required
              value={entryDate}
              onChange={e => setEntryDate(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="الحالة *"
              value={entryStatus}
              onChange={e => setEntryStatus(e.target.value as FinanceEntryStatus)}
              options={[
                { label: 'مدفوع', value: 'paid' },
                { label: 'قيد الانتظار', value: 'pending' },
                { label: 'متأخر', value: 'overdue' },
                { label: 'ملغي', value: 'cancelled' },
              ]}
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
        subtitle="إدارة الراتب الأساسي والمكافآت والخصومات لموظف محدد"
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
                  setSalaryCurrency(defaults.currency);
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
                  setSalaryCurrency(defaults.currency);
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
            <Select
              label="العملة *"
              value={salaryCurrency}
              onChange={e => setSalaryCurrency(e.target.value)}
              options={FINANCE_CURRENCIES.map(c => ({ label: c, value: c }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="الراتب الأساسي *"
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
              {formatFinanceAmount(salaryPreviewNet, salaryCurrency)}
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
              <span>إضافة / تحديث قيد مصروف الراتب في جدول الحركات المالية (بدون تكرار)</span>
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
        subtitle="يُعتمد تلقائياً في مسيّر الرواتب الشهري ويمكن تغييره في أي وقت"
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
                  setProfileCurrency(defaults.currency);
                  setProfileNotes(salaryProfileByEmployeeId[first.id]?.notes || '');
                } else {
                  setProfileBaseSalary('0');
                  setProfileCurrency('EGP');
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
                  setProfileCurrency(defaults.currency);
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="الراتب الثابت الأساسي *"
              type="number"
              min="0"
              step="0.01"
              required
              value={profileBaseSalary}
              onChange={e => setProfileBaseSalary(e.target.value)}
            />
            <Select
              label="العملة *"
              value={profileCurrency}
              onChange={e => setProfileCurrency(e.target.value)}
              options={FINANCE_CURRENCIES.map(c => ({ label: c, value: c }))}
            />
          </div>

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
              <span>تسجيل قيد مصروف تلقائياً في الحركات المالية (بدون تكرار)</span>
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
      {/* MODAL: CREATE / EDIT INVOICE                                       */}
      {/* ================================================================== */}
      <Modal
        isOpen={isInvoiceModalOpen}
        onClose={() => setIsInvoiceModalOpen(false)}
        title={editingInvoice ? `تعديل الفاتورة ${editingInvoice.invoiceNumber}` : 'إنشاء فاتورة عميل جديدة'}
        subtitle="تُحسب المجاميع الفرعية والضريبة والإجمالي تلقائياً"
        maxWidth="3xl"
      >
        <form onSubmit={handleSaveInvoice} className="space-y-4" dir="rtl">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <Select
              label="نوع الفاتورة *"
              value={invDirection}
              onChange={e => setInvDirection(e.target.value as InvoiceDirection)}
              options={[
                { label: 'فاتورة صادرة (لعميل)', value: 'issued' },
                { label: 'فاتورة واردة (من مورد/شركة)', value: 'received' },
              ]}
            />
            <Select
              label="الشركة التابعة *"
              disabled={Boolean(editingInvoice)}
              value={invCompanyId}
              onChange={e => {
                const nextCid = e.target.value;
                setInvCompanyId(nextCid);
                if (!editingInvoice) {
                  setInvNumber(suggestNextInvoiceNumber(invoices, nextCid));
                }
                const firstClient = clients.find(c => c.companyId === nextCid);
                setInvClientId(firstClient?.id || '');
                setInvPartyName(firstClient?.name || '');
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

            <Select
              label="العملة *"
              value={invCurrency}
              onChange={e => setInvCurrency(e.target.value)}
              options={FINANCE_CURRENCIES.map(c => ({ label: c, value: c }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label={invDirection === 'issued' ? 'العميل (اختياري إذا كُتب اسم)' : 'ربط بعميل (اختياري)'}
              value={invClientId}
              onChange={e => {
                const cid = e.target.value;
                setInvClientId(cid);
                const found = invoiceModalClients.find(c => c.id === cid);
                if (found) setInvPartyName(found.name);
                setInvProjectId('');
              }}
              options={[
                { label: 'جهة / شركة خارجية (إدخال يدوي)', value: '' },
                ...invoiceModalClients.map(c => ({ label: c.name, value: c.id })),
              ]}
            />

            <Input
              label="الشركة / الجهة المرتبطة *"
              required
              value={invPartyName}
              onChange={e => setInvPartyName(e.target.value)}
              placeholder="اسم الشركة أو العميل أو المورد"
            />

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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="تاريخ الإصدار *"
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
              label="الحالة *"
              value={invStatus}
              onChange={e => setInvStatus(e.target.value as FinanceInvoiceStatus)}
              options={[
                { label: 'مسودة', value: 'draft' },
                { label: 'مرسلة', value: 'sent' },
                { label: 'مدفوعة جزئياً', value: 'partial' },
                { label: 'مدفوعة', value: 'paid' },
                { label: 'متأخرة', value: 'overdue' },
                { label: 'ملغاة', value: 'cancelled' },
              ]}
            />
          </div>

          {/* Line Items */}
          <div className="space-y-2.5 rounded-2xl border border-slate-200 p-4 bg-slate-50/50">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">بنود الفاتورة *</span>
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
                    label={idx === 0 ? 'الوصف' : undefined}
                    required
                    value={item.description}
                    onChange={e =>
                      setInvItems(prev =>
                        prev.map((row, rIdx) =>
                          rIdx === idx ? { ...row, description: e.target.value } : row
                        )
                      )
                    }
                    placeholder="وصف الخدمة أو المنتج"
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
                    label={idx === 0 ? 'سعر الوحدة' : undefined}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              label="المبلغ المدفوع حتى الآن"
              type="number"
              min="0"
              step="0.01"
              value={invAmountPaid}
              onChange={e => setInvAmountPaid(e.target.value)}
            />
          </div>

          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 grid grid-cols-3 gap-2 text-center text-xs">
            <div>
              <p className="text-slate-500">المجموع الفرعي</p>
              <p className="font-bold text-slate-900 mt-0.5 tabular-nums">
                {formatFinanceAmount(invoicePreviewTotals.subtotal, invCurrency)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">الضريبة ({invTaxPercent || 0}%)</p>
              <p className="font-bold text-slate-900 mt-0.5 tabular-nums">
                {formatFinanceAmount(invoicePreviewTotals.taxAmount, invCurrency)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">الإجمالي النهائي</p>
              <p className="font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                {formatFinanceAmount(invoicePreviewTotals.total, invCurrency)}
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
            <span>مزامنة المبلغ المدفوع كقيد إيراد في الحركات المالية (بدون تكرار)</span>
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
              disabled={!invClientId}
            >
              {editingInvoice ? 'حفظ التعديلات' : 'إنشاء الفاتورة'}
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
              label="مبلغ الدفعة الجديدة *"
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
              <span>إضافة / تحديث قيد الإيراد في الحركات المالية (بدون تكرار)</span>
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
                  `هل أنت متأكد من حذف الفاتورة "${deleteTarget.item.invoiceNumber}"؟ سيتم حذف أي قيد إيراد مرتبط بها أيضاً.`}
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

      {/* Printable Invoice Preview */}
      <FinancePrintInvoiceModal
        invoice={printInvoice}
        company={printInvoice ? companyMap[printInvoice.companyId] : undefined}
        client={printInvoice ? clientMap[printInvoice.clientId] : undefined}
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

      {/* Entry Details Review Modal */}
      <Modal
        isOpen={!!reviewEntry}
        onClose={() => setReviewEntry(null)}
        title="مراجعة تفاصيل العملية المالية"
        maxWidth="md"
      >
        {reviewEntry && (
          <div className="space-y-2.5 text-xs" dir="rtl">
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">النوع:</span>
              <span className={`px-2 py-0.5 rounded-full font-bold ${getEntryTypeBadgeClass(reviewEntry.type)}`}>
                {getEntryTypeLabel(reviewEntry.type)}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">البيان / السبب:</span>
              <span className="font-bold text-slate-900">{reviewEntry.title}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">{reviewEntry.type === 'withdrawal' ? 'المسؤول عنه:' : 'التصنيف:'}</span>
              <span className="font-semibold text-slate-800">{reviewEntry.category}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">الشركة:</span>
              <span className="font-semibold text-slate-800">
                {companyMap[reviewEntry.companyId]?.name || reviewEntry.companyId}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">القيمة:</span>
              <span className={`font-extrabold tabular-nums ${getEntryAmountTextClass(reviewEntry.type)}`}>
                {formatFinanceAmount(reviewEntry.amount, reviewEntry.currency)}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">التاريخ:</span>
              <span className="tabular-nums">{(reviewEntry.date || '').slice(0, 10)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">الحالة:</span>
              <span className="font-semibold">{getEntryStatusLabel(reviewEntry.status)}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">طريقة الدفع:</span>
              <span>{reviewEntry.paymentMethod || '—'}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-slate-100">
              <span className="text-slate-500">ملاحظات:</span>
              <span>{reviewEntry.notes || '—'}</span>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              {reviewEntry.type === 'withdrawal' && reviewEntry.status !== 'paid' && currentUser && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    await DataService.updateFinanceEntry(
                      reviewEntry.id,
                      { status: 'paid' },
                      currentUser
                    );
                    setReviewEntry(null);
                    showToast('تم تنفيذ صرف المسحوب وخصمه من الرصيد الفعلي', 'success');
                    onRefresh();
                  }}
                >
                  تنفيذ الصرف الفعلي
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => setReviewEntry(null)}>
                إغلاق
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
