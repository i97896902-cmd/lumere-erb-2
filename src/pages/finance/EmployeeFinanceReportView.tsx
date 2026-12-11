import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  Calendar,
  CheckCircle2,
  Edit2,
  FileSpreadsheet,
  Gift,
  Lock,
  MinusCircle,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Company,
  FinanceEntry,
  FinanceEntryStatus,
  FinanceSalary,
  FinanceSalaryProfile,
  FinanceSalaryStatus,
  User,
} from '../../types';
import { DEFAULT_SUBSIDIARY_ID, PARENT_COMPANY_ID } from '../../config/companies';
import { useAuth } from '../../context/AuthContext';
import { useCompany } from '../../context/CompanyContext';
import { useToast } from '../../context/ToastContext';
import { DataService } from '../../services/data/dataService';
import {
  canManageFinance,
  canViewFinance,
  getRoleArabicLabel,
  getUserCompanyId,
  isActiveStatus,
} from '../../utils/rbac';
import { formatLocalDate } from '../../utils/sanitize';
import {
  FINANCE_PAYMENT_METHODS,
  FINANCE_PRIMARY_CURRENCY,
  FINANCE_WITHDRAWAL_REASONS,
  computeEmployeeFinanceReport,
  computeSalaryNet,
  formatFinanceAmount,
  getCurrentMonthYM,
  getEntryStatusLabel,
  getSalaryStatusLabel,
  roundCurrency,
} from '../../utils/finance';
import { exportEmployeeFinanceToExcel } from '../../utils/financeExport';
import { Card, EmptyState } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { Input, Select, Textarea } from '../../components/ui/Input';

interface EmployeeFinanceReportViewProps {
  employeeId: string | null;
  employees: User[];
  companies: Company[];
  entries: FinanceEntry[];
  salaries: FinanceSalary[];
  salaryProfiles: FinanceSalaryProfile[];
  onSelectEmployee: (employeeId: string) => void;
  onBack: () => void;
  onRefresh: () => void;
}

type EmployeeReportTab = 'summary' | 'salaries' | 'bonuses' | 'deductions' | 'withdrawals';

type DeleteTarget =
  | { kind: 'salary'; item: FinanceSalary }
  | { kind: 'withdrawal'; item: FinanceEntry }
  | null;

export function EmployeeFinanceReportView({
  employeeId,
  employees,
  companies,
  entries,
  salaries,
  salaryProfiles,
  onSelectEmployee,
  onBack,
  onRefresh,
}: EmployeeFinanceReportViewProps) {
  const { currentUser, isSuperAdmin } = useAuth();
  const { activeCompanyId, isGroupView, defaultWriteCompanyId } = useCompany();
  const { showToast } = useToast();

  // Filters & active sub-tab
  const [innerTab, setInnerTab] = useState<EmployeeReportTab>('summary');
  const [yearFilter, setYearFilter] = useState<string>('');
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'pending'>('all');
  const [isExporting, setIsExporting] = useState(false);

  // Fixed base salary modal state
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [profileBaseSalary, setProfileBaseSalary] = useState('0');
  const [profileNotes, setProfileNotes] = useState('');
  const [profileSyncPending, setProfileSyncPending] = useState(true);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Monthly salary / bonus / deduction modal state
  const [isSalaryModalOpen, setIsSalaryModalOpen] = useState(false);
  const [editingSalary, setEditingSalary] = useState<FinanceSalary | null>(null);
  const [salaryMonth, setSalaryMonth] = useState(() => getCurrentMonthYM());
  const [salaryBase, setSalaryBase] = useState('0');
  const [salaryBonus, setSalaryBonus] = useState('0');
  const [salaryDeductions, setSalaryDeductions] = useState('0');
  const [salaryStatus, setSalaryStatus] = useState<FinanceSalaryStatus>('pending');
  const [salaryPaidAt, setSalaryPaidAt] = useState(() => formatLocalDate(new Date()));
  const [salaryNotes, setSalaryNotes] = useState('');
  const [salarySyncEntry, setSalarySyncEntry] = useState(true);
  const [salarySaveAsFixed, setSalarySaveAsFixed] = useState(false);
  const [isSavingSalary, setIsSavingSalary] = useState(false);

  // Quick pay salary confirmation
  const [payingSalary, setPayingSalary] = useState<FinanceSalary | null>(null);
  const [paySalaryDate, setPaySalaryDate] = useState(() => formatLocalDate(new Date()));
  const [paySalarySyncEntry, setPaySalarySyncEntry] = useState(true);
  const [isMarkingSalaryPaid, setIsMarkingSalaryPaid] = useState(false);

  // Withdrawal modal state
  const [isWithdrawalModalOpen, setIsWithdrawalModalOpen] = useState(false);
  const [editingWithdrawal, setEditingWithdrawal] = useState<FinanceEntry | null>(null);
  const [wdTitle, setWdTitle] = useState('');
  const [wdReason, setWdReason] = useState<string>(FINANCE_WITHDRAWAL_REASONS[0]);
  const [wdAmount, setWdAmount] = useState('');
  const [wdDate, setWdDate] = useState(() => formatLocalDate(new Date()));
  const [wdStatus, setWdStatus] = useState<FinanceEntryStatus>('pending');
  const [wdDisbursedAt, setWdDisbursedAt] = useState(() => formatLocalDate(new Date()));
  const [wdPaymentMethod, setWdPaymentMethod] = useState<string>(FINANCE_PAYMENT_METHODS[0]);
  const [wdNotes, setWdNotes] = useState('');
  const [isSavingWithdrawal, setIsSavingWithdrawal] = useState(false);
  const [disbursingId, setDisbursingId] = useState<string | null>(null);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const companyMap = useMemo(
    () => Object.fromEntries(companies.map(c => [c.id, c])),
    [companies]
  );

  // Eligible selectable employees (prefer active subsidiary employees; fallback to scoped employees)
  const selectableEmployees = useMemo(() => {
    const baseList = isGroupView
      ? employees.filter(e => getUserCompanyId(e) !== PARENT_COMPANY_ID)
      : employees.filter(e => getUserCompanyId(e) === activeCompanyId);
    const list = baseList.length > 0 ? baseList : employees;
    return [...list].sort((a, b) => {
      const aActive = isActiveStatus(a.status) ? 0 : 1;
      const bActive = isActiveStatus(b.status) ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return (a.displayName || a.email).localeCompare(b.displayName || b.email, 'ar');
    });
  }, [employees, isGroupView, activeCompanyId]);

  const selectedEmployee = useMemo(() => {
    if (employeeId) {
      const matched = employees.find(
        e => e.id === employeeId || (e.uid && e.uid === employeeId)
      );
      if (matched) return matched;
    }
    return selectableEmployees[0] ?? null;
  }, [employeeId, employees, selectableEmployees]);

  const salaryProfile = useMemo(() => {
    if (!selectedEmployee) return null;
    return (
      salaryProfiles.find(
        p =>
          p.employeeId === selectedEmployee.id ||
          (selectedEmployee.uid && p.employeeId === selectedEmployee.uid)
      ) ?? null
    );
  }, [selectedEmployee, salaryProfiles]);

  // Distinct years available for this employee's records
  const availableYears = useMemo(() => {
    const set = new Set<string>([String(new Date().getFullYear())]);
    if (selectedEmployee) {
      for (const s of salaries) {
        if (s.employeeId === selectedEmployee.id && s.month?.length >= 4) {
          set.add(s.month.slice(0, 4));
        }
      }
      for (const e of entries) {
        if (e.type === 'withdrawal' && e.date?.length >= 4) {
          set.add(e.date.slice(0, 4));
        }
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [selectedEmployee, salaries, entries]);

  const report = useMemo(() => {
    if (!selectedEmployee) return null;
    return computeEmployeeFinanceReport({
      employee: selectedEmployee,
      salaryProfile,
      salaries,
      entries,
      month: monthFilter,
      year: yearFilter,
      status: statusFilter,
    });
  }, [selectedEmployee, salaryProfile, salaries, entries, monthFilter, yearFilter, statusFilter]);

  const salaryPreviewNet = useMemo(
    () =>
      computeSalaryNet(
        Number(salaryBase) || 0,
        Number(salaryBonus) || 0,
        Number(salaryDeductions) || 0
      ),
    [salaryBase, salaryBonus, salaryDeductions]
  );

  // Strict RBAC guard
  if (!isSuperAdmin || !canViewFinance(currentUser) || !canManageFinance(currentUser)) {
    return (
      <EmptyState
        icon={<Lock className="w-7 h-7" />}
        title="صلاحية مرفوضة"
        description="التقرير المالي التفصيلي للموظف متاح لمدير المجموعة الأعلى فقط."
      />
    );
  }

  if (!selectedEmployee || !report) {
    return (
      <div className="space-y-4" dir="rtl">
        <div className="flex items-center justify-between">
          <Button variant="outline" size="sm" leftIcon={<ArrowRight className="w-4 h-4" />} onClick={onBack}>
            العودة
          </Button>
        </div>
        <EmptyState
          icon={<Users className="w-7 h-7" />}
          title="لا يوجد موظفون لعرض التقرير المالي"
          description="أضف موظفين ضمن الشركات التابعة أولاً لتتمكن من استعراض تقارير المرتب والخصومات والسحوبات والبونص."
        />
      </div>
    );
  }

  const employeeName =
    selectedEmployee.displayName || selectedEmployee.fullName || selectedEmployee.email;
  const employeeCompanyId =
    selectedEmployee.companyId && selectedEmployee.companyId !== PARENT_COMPANY_ID
      ? selectedEmployee.companyId
      : defaultWriteCompanyId || DEFAULT_SUBSIDIARY_ID;
  const employeeCompany = companyMap[employeeCompanyId];
  const companyLabel = employeeCompany?.arabicName
    ? `${employeeCompany.name} — ${employeeCompany.arabicName}`
    : employeeCompany?.name || employeeCompanyId;

  const hasFilters = Boolean(monthFilter || yearFilter || statusFilter !== 'all');

  const resolveDefaultBase = (): number => {
    if (salaryProfile) return salaryProfile.baseSalary;
    const latest = report.salaryRows[0];
    return latest?.baseSalary ?? 0;
  };

  // Handlers
  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const filename = await exportEmployeeFinanceToExcel({
        actor: currentUser,
        employee: selectedEmployee,
        salaryProfile,
        salaries,
        entries,
        companyName: companyLabel,
        month: monthFilter,
        year: yearFilter,
      });
      showToast(`تم تصدير التقرير المالي للموظف (${filename}) بنجاح`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تصدير التقرير المالي', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const openProfileModal = () => {
    setProfileBaseSalary(String(resolveDefaultBase()));
    setProfileNotes(salaryProfile?.notes || '');
    setProfileSyncPending(true);
    setIsProfileModalOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const baseNum = Number(profileBaseSalary);
    if (!Number.isFinite(baseNum) || baseNum < 0) {
      showToast('يرجى إدخال قيمة راتب ثابت صحيحة', 'error');
      return;
    }

    setIsSavingProfile(true);
    try {
      await DataService.upsertFinanceSalaryProfile(
        {
          companyId: employeeCompanyId,
          employeeId: selectedEmployee.id,
          employeeName,
          baseSalary: roundCurrency(baseNum),
          currency: FINANCE_PRIMARY_CURRENCY,
          notes: profileNotes.trim() || undefined,
        },
        currentUser,
        { syncPendingSalaries: profileSyncPending }
      );
      showToast(`تم تحديث الراتب الثابت للموظف "${employeeName}" بنجاح`, 'success');
      setIsProfileModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الراتب الثابت', 'error');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const openCreateSalaryModal = (presetFocus?: 'bonus' | 'deduction') => {
    setEditingSalary(null);
    setSalaryMonth(monthFilter || getCurrentMonthYM());
    setSalaryBase(String(resolveDefaultBase()));
    setSalaryBonus(presetFocus === 'bonus' ? '' : '0');
    setSalaryDeductions(presetFocus === 'deduction' ? '' : '0');
    setSalaryStatus('pending');
    setSalaryPaidAt(formatLocalDate(new Date()));
    setSalaryNotes('');
    setSalarySyncEntry(true);
    setSalarySaveAsFixed(!salaryProfile);
    setIsSalaryModalOpen(true);
  };

  const openEditSalaryModal = (sal: FinanceSalary) => {
    setEditingSalary(sal);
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
    const baseVal = Number(salaryBase) || 0;
    const bonusVal = Number(salaryBonus) || 0;
    const dedVal = Number(salaryDeductions) || 0;
    if (baseVal < 0 || bonusVal < 0 || dedVal < 0) {
      showToast('القيم المالية لا يمكن أن تكون سالبة', 'error');
      return;
    }

    setIsSavingSalary(true);
    try {
      if (editingSalary) {
        await DataService.updateFinanceSalary(
          editingSalary.id,
          {
            companyId: editingSalary.companyId,
            employeeId: selectedEmployee.id,
            employeeName,
            month: salaryMonth,
            baseSalary: baseVal,
            bonus: bonusVal,
            deductions: dedVal,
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
              employeeId: selectedEmployee.id,
              employeeName,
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
            companyId: employeeCompanyId,
            employeeId: selectedEmployee.id,
            employeeName,
            month: salaryMonth,
            baseSalary: baseVal,
            bonus: bonusVal,
            deductions: dedVal,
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
              companyId: employeeCompanyId,
              employeeId: selectedEmployee.id,
              employeeName,
              baseSalary: baseVal,
              currency: FINANCE_PRIMARY_CURRENCY,
            },
            currentUser
          );
        }
        showToast('تم حفظ سجل الشهر المالي للموظف بنجاح', 'success');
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
      showToast(`تم تسجيل صرف راتب "${employeeName}" لشهر ${payingSalary.month}`, 'success');
      setPayingSalary(null);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تسجيل صرف الراتب', 'error');
    } finally {
      setIsMarkingSalaryPaid(false);
    }
  };

  const openCreateWithdrawalModal = () => {
    setEditingWithdrawal(null);
    setWdTitle(`سحب / سلفة — ${employeeName}`);
    setWdReason(FINANCE_WITHDRAWAL_REASONS[0]);
    setWdAmount('');
    setWdDate(formatLocalDate(new Date()));
    setWdStatus('pending');
    setWdDisbursedAt(formatLocalDate(new Date()));
    setWdPaymentMethod(FINANCE_PAYMENT_METHODS[0]);
    setWdNotes('');
    setIsWithdrawalModalOpen(true);
  };

  const openEditWithdrawalModal = (entry: FinanceEntry) => {
    setEditingWithdrawal(entry);
    setWdTitle(entry.title);
    setWdReason(entry.reason || entry.category || FINANCE_WITHDRAWAL_REASONS[0]);
    setWdAmount(String(entry.amount));
    setWdDate((entry.date || formatLocalDate(new Date())).slice(0, 10));
    setWdStatus(entry.status);
    setWdDisbursedAt((entry.disbursedAt || entry.date || formatLocalDate(new Date())).slice(0, 10));
    setWdPaymentMethod(entry.paymentMethod || FINANCE_PAYMENT_METHODS[0]);
    setWdNotes(entry.notes || '');
    setIsWithdrawalModalOpen(true);
  };

  const handleSaveWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    const numericAmount = Number(wdAmount);
    if (!wdTitle.trim()) {
      showToast('يرجى إدخال عنوان أو بيان السحب', 'error');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      showToast('يرجى إدخال مبلغ سحب صحيح أكبر من صفر', 'error');
      return;
    }
    if (!wdReason.trim()) {
      showToast('يرجى إدخال سبب السحب', 'error');
      return;
    }

    setIsSavingWithdrawal(true);
    try {
      const payload = {
        type: 'withdrawal' as const,
        category: 'مسحوبات شخصية',
        title: wdTitle.trim(),
        amount: roundCurrency(numericAmount),
        currency: FINANCE_PRIMARY_CURRENCY,
        date: wdDate,
        status: wdStatus,
        reason: wdReason.trim(),
        employeeId: selectedEmployee.id,
        responsiblePerson: employeeName,
        disbursedAt: wdStatus === 'paid' ? wdDisbursedAt || wdDate : undefined,
        paymentMethod: wdPaymentMethod.trim() || undefined,
        notes: wdNotes.trim() || undefined,
      };

      if (editingWithdrawal) {
        await DataService.updateFinanceEntry(
          editingWithdrawal.id,
          { companyId: editingWithdrawal.companyId, ...payload },
          currentUser
        );
        showToast('تم تحديث سجل السحب بنجاح', 'success');
      } else {
        await DataService.createFinanceEntry(
          { companyId: employeeCompanyId, ...payload },
          currentUser
        );
        showToast(
          wdStatus === 'paid'
            ? 'تم تسجيل السحب وصرفه فعلياً'
            : 'تم تسجيل السحب (قيد الانتظار — يُخصم عند الصرف الفعلي)',
          'success'
        );
      }
      setIsWithdrawalModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ السحب', 'error');
    } finally {
      setIsSavingWithdrawal(false);
    }
  };

  const handleExecuteWithdrawal = async (entry: FinanceEntry) => {
    if (!currentUser) return;
    setDisbursingId(entry.id);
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
        `تم صرف السحب (${formatFinanceAmount(entry.amount, entry.currency)}) بنجاح`,
        'success'
      );
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تنفيذ صرف السحب', 'error');
    } finally {
      setDisbursingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!currentUser || !deleteTarget) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.kind === 'salary') {
        await DataService.deleteFinanceSalary(
          deleteTarget.item.id,
          currentUser,
          deleteTarget.item.companyId
        );
        showToast('تم حذف سجل الراتب بنجاح', 'success');
      } else {
        await DataService.deleteFinanceEntry(
          deleteTarget.item.id,
          currentUser,
          deleteTarget.item.companyId
        );
        showToast('تم حذف السحب بنجاح', 'success');
      }
      setDeleteTarget(null);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تنفيذ الحذف', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const initials = employeeName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0])
    .join('')
    .toUpperCase();

  return (
    <div className="space-y-5" dir="rtl">
      {/* Top Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<ArrowRight className="w-4 h-4" />}
            onClick={onBack}
          >
            العودة
          </Button>
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-zinc-900">
              التقرير المالي للموظف
            </h2>
            <p className="text-xs text-slate-500">
              كشف متكامل للمرتب، البونص، الخصومات، والسحوبات · سري لمدير المجموعة الأعلى
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="اختيار الموظف"
            value={selectedEmployee.id}
            onChange={e => onSelectEmployee(e.target.value)}
            className="px-4 py-2 text-xs bg-white border border-slate-200 rounded-full font-bold text-slate-800 focus:border-[#22C55E] focus:outline-none min-w-[200px]"
          >
            {selectableEmployees.map(emp => (
              <option key={emp.id} value={emp.id}>
                {emp.displayName || emp.fullName || emp.email}
                {emp.department ? ` — ${emp.department}` : ''}
              </option>
            ))}
          </select>

          <Button
            variant="outline"
            size="sm"
            leftIcon={<Printer className="w-4 h-4" />}
            onClick={() => window.print()}
          >
            طباعة كشف الحساب
          </Button>

          <Button
            variant="secondary"
            size="sm"
            isLoading={isExporting}
            leftIcon={<FileSpreadsheet className="w-4 h-4" />}
            onClick={handleExportExcel}
          >
            تصدير Excel
          </Button>
        </div>
      </div>

      {/* Employee Profile & Fixed Salary Header Card */}
      <Card className="p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-[#E8F8EE] text-[#15803D] font-extrabold text-lg flex items-center justify-center shrink-0 overflow-hidden">
              {selectedEmployee.photoURL ? (
                <img
                  src={selectedEmployee.photoURL}
                  alt={employeeName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                initials || 'EMP'
              )}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-extrabold text-slate-900 truncate">{employeeName}</h3>
                {!isActiveStatus(selectedEmployee.status) && (
                  <span className="text-xs font-semibold text-amber-700">
                    · حساب غير نشط
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <span className="font-semibold text-slate-700">
                  {getRoleArabicLabel(selectedEmployee.role)}
                </span>
                <span aria-hidden="true">·</span>
                <span>{companyLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedEmployee.department || 'عام'}</span>
                {selectedEmployee.position && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{selectedEmployee.position}</span>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                <span className="font-mono" dir="ltr">
                  {selectedEmployee.email}
                </span>
                {selectedEmployee.phone && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono" dir="ltr">
                      {selectedEmployee.phone}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
            <div className="text-right">
              <p className="text-[11px] font-semibold text-slate-500">الراتب الثابت الأساسي</p>
              <p className="text-lg font-extrabold text-emerald-700 tabular-nums">
                {report.hasFixedProfile
                  ? formatFinanceAmount(report.fixedBaseSalary, report.currency)
                  : 'غير محدد بعد'}
              </p>
              {report.fixedProfileNotes && (
                <p className="text-[11px] text-slate-400 max-w-[220px] truncate">
                  {report.fixedProfileNotes}
                </p>
              )}
            </div>
            <Button
              variant="outline"
              size="sm"
              className="print:hidden"
              leftIcon={<Edit2 className="w-3.5 h-3.5" />}
              onClick={openProfileModal}
            >
              تعديل الراتب الثابت
            </Button>
          </div>
        </div>
      </Card>

      {/* 5 Summary Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">إجمالي المرتب الصافي</span>
            <Banknote className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <p className="text-lg font-extrabold text-slate-900 mt-1.5 tabular-nums">
            {formatFinanceAmount(report.totalNetSalaries, report.currency)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            مصروف: {formatFinanceAmount(report.paidNetSalaries, report.currency)} · معلق:{' '}
            {formatFinanceAmount(report.pendingNetSalaries, report.currency)}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">الراتب الأساسي التراكمي</span>
            <UserCheck className="w-4 h-4 text-slate-600 shrink-0" />
          </div>
          <p className="text-lg font-extrabold text-slate-900 mt-1.5 tabular-nums">
            {formatFinanceAmount(report.totalBaseSalaries, report.currency)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            عدد الأشهر المسجلة: {report.salariesCount}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">إجمالي البونص والمكافآت</span>
            <Gift className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <p className="text-lg font-extrabold text-emerald-700 mt-1.5 tabular-nums">
            +{formatFinanceAmount(report.totalBonuses, report.currency)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            سجلات بمكافأة: {report.bonusRecordsCount} · مصروف:{' '}
            {formatFinanceAmount(report.paidBonuses, report.currency)}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">إجمالي الخصومات</span>
            <MinusCircle className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <p className="text-lg font-extrabold text-rose-700 mt-1.5 tabular-nums">
            -{formatFinanceAmount(report.totalDeductions, report.currency)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            سجلات بخصم: {report.deductionRecordsCount} · منفّذ:{' '}
            {formatFinanceAmount(report.paidDeductions, report.currency)}
          </p>
        </Card>

        <Card className="p-4 col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">السحوبات المنصرفة</span>
            <Wallet className="w-4 h-4 text-purple-600 shrink-0" />
          </div>
          <p className="text-lg font-extrabold text-purple-700 mt-1.5 tabular-nums">
            {formatFinanceAmount(report.totalPaidWithdrawals, report.currency)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
            معلق: {formatFinanceAmount(report.totalPendingWithdrawals, report.currency)} · الصافي بعد
            السحوبات: {formatFinanceAmount(report.netAfterPaidWithdrawals, report.currency)}
          </p>
        </Card>
      </div>

      {/* Filters & Quick Actions Bar */}
      <Card className="p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="تصفية حسب السنة"
            value={yearFilter}
            onChange={e => {
              setYearFilter(e.target.value);
              if (e.target.value && monthFilter && !monthFilter.startsWith(e.target.value)) {
                setMonthFilter('');
              }
            }}
            className="px-3.5 py-2 text-xs bg-[#F1F3F5] rounded-full text-slate-700 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/20"
          >
            <option value="">كل السنوات</option>
            {availableYears.map(yr => (
              <option key={yr} value={yr}>
                سنة {yr}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5 bg-[#F1F3F5] rounded-full px-3.5 py-1.5">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="month"
              aria-label="تصفية حسب الشهر"
              value={monthFilter}
              onChange={e => {
                setMonthFilter(e.target.value);
                if (e.target.value) setYearFilter('');
              }}
              className="bg-transparent text-xs text-slate-700 focus:outline-none"
            />
          </div>

          <select
            aria-label="تصفية حسب حالة الصرف"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as 'all' | 'paid' | 'pending')}
            className="px-3.5 py-2 text-xs bg-[#F1F3F5] rounded-full text-slate-700 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/20"
          >
            <option value="all">جميع الحالات</option>
            <option value="paid">تم الصرف / منصرف فعلياً</option>
            <option value="pending">قيد الانتظار</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setYearFilter('');
                setMonthFilter('');
                setStatusFilter('all');
              }}
              className="px-3 py-1.5 rounded-full text-xs font-semibold text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>إعادة ضبط</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Plus className="w-3.5 h-3.5" />}
            onClick={() => openCreateSalaryModal()}
          >
            إضافة راتب / بونص / خصم شهر
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="w-3.5 h-3.5" />}
            onClick={openCreateWithdrawalModal}
          >
            تسجيل سحب للموظف
          </Button>
        </div>
      </Card>

      {/* Sub-Tabs Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 print:hidden">
        {(
          [
            { id: 'summary', label: `كشف الحساب والملخص (${report.timeline.length})` },
            { id: 'salaries', label: `المرتب (${report.salariesCount})` },
            { id: 'bonuses', label: `البونص والمكافآت (${report.bonusRecordsCount})` },
            { id: 'deductions', label: `الخصومات (${report.deductionRecordsCount})` },
            { id: 'withdrawals', label: `السحوبات (${report.withdrawalsCount})` },
          ] as Array<{ id: EmployeeReportTab; label: string }>
        ).map(tab => {
          const active = innerTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setInnerTab(tab.id)}
              className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#18181B] text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB: SUMMARY / UNIFIED LEDGER */}
      {innerTab === 'summary' && (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <p className="text-slate-500">إجمالي المنصرف النقدي</p>
                <p className="text-base font-extrabold text-slate-900 mt-1 tabular-nums">
                  {formatFinanceAmount(report.totalDisbursedToEmployee, report.currency)}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">رواتب مصروفة + سحوبات منصرفة</p>
              </div>
              <div>
                <p className="text-slate-500">رواتب قيد الانتظار</p>
                <p className="text-base font-extrabold text-amber-700 mt-1 tabular-nums">
                  {formatFinanceAmount(report.pendingNetSalaries, report.currency)}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  عدد السجلات المعلقة: {report.pendingSalariesCount}
                </p>
              </div>
              <div>
                <p className="text-slate-500">سحوبات قيد الانتظار</p>
                <p className="text-base font-extrabold text-purple-700 mt-1 tabular-nums">
                  {formatFinanceAmount(report.totalPendingWithdrawals, report.currency)}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  تُخصم فقط عند تنفيذ الصرف الفعلي
                </p>
              </div>
              <div>
                <p className="text-slate-500">صافي استحقاق الفترة بعد السحوبات</p>
                <p
                  className={`text-base font-extrabold mt-1 tabular-nums ${
                    report.netAfterPaidWithdrawals >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {formatFinanceAmount(report.netAfterPaidWithdrawals, report.currency)}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  صافي الرواتب - السحوبات المنصرفة فعلياً
                </p>
              </div>
            </div>
          </Card>

          {report.timeline.length === 0 ? (
            <EmptyState
              icon={<Banknote className="w-6 h-6" />}
              title="لا توجد حركات مالية مسجلة لهذا الموظف"
              description="أضف سجل راتب شهري أو سجّل سحباً مالياً ليظهر كشف الحساب التفصيلي هنا."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => openCreateSalaryModal()}>
                    إضافة راتب شهري
                  </Button>
                  <Button size="sm" variant="primary" onClick={openCreateWithdrawalModal}>
                    تسجيل سحب
                  </Button>
                </div>
              }
            />
          ) : (
            <Card className="overflow-hidden p-0">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900">
                  التسلسل الزمني للحركات المالية ({report.timeline.length})
                </h4>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">التاريخ</th>
                      <th className="py-3 px-4 font-bold">النوع</th>
                      <th className="py-3 px-4 font-bold">البيان / التفاصيل</th>
                      <th className="py-3 px-4 font-bold">الأساسي / البونص / الخصم</th>
                      <th className="py-3 px-4 font-bold">الصافي / القيمة</th>
                      <th className="py-3 px-4 font-bold">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.timeline.map(item => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 tabular-nums text-slate-600">{item.date}</td>
                        <td className="py-3 px-4 font-bold">
                          <span
                            className={
                              item.kind === 'salary' ? 'text-emerald-700' : 'text-purple-700'
                            }
                          >
                            {item.kind === 'salary' ? 'مرتب شهري' : 'سحب مالي'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{item.title}</div>
                          {item.subtitle && (
                            <div className="text-[11px] text-slate-500 max-w-[260px] truncate">
                              {item.subtitle}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 tabular-nums text-slate-600">
                          {item.kind === 'salary' ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{formatFinanceAmount(item.baseSalary || 0, report.currency)}</span>
                              {(item.bonus || 0) > 0 && (
                                <span className="text-emerald-700 font-semibold">
                                  +{formatFinanceAmount(item.bonus || 0, report.currency)}
                                </span>
                              )}
                              {(item.deductions || 0) > 0 && (
                                <span className="text-rose-700 font-semibold">
                                  -{formatFinanceAmount(item.deductions || 0, report.currency)}
                                </span>
                              )}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td
                          className={`py-3 px-4 font-extrabold tabular-nums ${
                            item.kind === 'salary' ? 'text-slate-900' : 'text-purple-700'
                          }`}
                        >
                          {formatFinanceAmount(item.amount, report.currency)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-[11px] font-bold ${
                              item.status === 'paid'
                                ? 'text-emerald-700'
                                : item.status === 'cancelled'
                                  ? 'text-slate-400'
                                  : 'text-amber-700'
                            }`}
                          >
                            {item.statusLabel}
                          </span>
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

      {/* TAB: MONTHLY SALARIES */}
      {innerTab === 'salaries' && (
        <div className="space-y-4">
          {report.salaryRows.length === 0 ? (
            <EmptyState
              icon={<Banknote className="w-6 h-6" />}
              title="لا توجد سجلات مرتب مطابقة"
              description="سجّل مرتب الشهر لهذا الموظف متضمناً الأساسي وأي بونص أو خصومات."
              action={
                <Button size="sm" variant="primary" onClick={() => openCreateSalaryModal()}>
                  + إضافة راتب شهري
                </Button>
              }
            />
          ) : (
            <Card className="overflow-hidden p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">الشهر</th>
                      <th className="py-3 px-4 font-bold">الراتب الأساسي</th>
                      <th className="py-3 px-4 font-bold">البونص</th>
                      <th className="py-3 px-4 font-bold">الخصومات</th>
                      <th className="py-3 px-4 font-bold">الصافي</th>
                      <th className="py-3 px-4 font-bold">الحالة</th>
                      <th className="py-3 px-4 font-bold">تاريخ الصرف</th>
                      <th className="py-3 px-4 font-bold">ملاحظات</th>
                      <th className="py-3 px-4 font-bold text-center print:hidden">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.salaryRows.map(sal => (
                      <tr key={sal.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 tabular-nums font-bold text-slate-800">{sal.month}</td>
                        <td className="py-3 px-4 tabular-nums">
                          {formatFinanceAmount(sal.baseSalary, sal.currency)}
                        </td>
                        <td className="py-3 px-4 tabular-nums font-semibold text-emerald-700">
                          {sal.bonus > 0 ? `+${formatFinanceAmount(sal.bonus, sal.currency)}` : '—'}
                        </td>
                        <td className="py-3 px-4 tabular-nums font-semibold text-rose-700">
                          {sal.deductions > 0
                            ? `-${formatFinanceAmount(sal.deductions, sal.currency)}`
                            : '—'}
                        </td>
                        <td className="py-3 px-4 font-extrabold tabular-nums text-slate-900">
                          {formatFinanceAmount(sal.netSalary, sal.currency)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-[11px] font-bold ${
                              sal.status === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {getSalaryStatusLabel(sal.status)}
                          </span>
                        </td>
                        <td className="py-3 px-4 tabular-nums text-slate-500">
                          {sal.paidAt ? sal.paidAt.slice(0, 10) : '—'}
                        </td>
                        <td className="py-3 px-4 text-slate-500 max-w-[180px] truncate">
                          {sal.notes || '—'}
                        </td>
                        <td className="py-3 px-4 print:hidden">
                          <div className="flex items-center justify-center gap-1.5">
                            {sal.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPayingSalary(sal);
                                  setPaySalaryDate(formatLocalDate(new Date()));
                                  setPaySalarySyncEntry(true);
                                }}
                                className="px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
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
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-extrabold text-slate-900">
                    <tr>
                      <td className="py-3 px-4">الإجمالي ({report.salariesCount})</td>
                      <td className="py-3 px-4 tabular-nums">
                        {formatFinanceAmount(report.totalBaseSalaries, report.currency)}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-emerald-700">
                        +{formatFinanceAmount(report.totalBonuses, report.currency)}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-rose-700">
                        -{formatFinanceAmount(report.totalDeductions, report.currency)}
                      </td>
                      <td className="py-3 px-4 tabular-nums">
                        {formatFinanceAmount(report.totalNetSalaries, report.currency)}
                      </td>
                      <td colSpan={4} className="py-3 px-4 text-[11px] font-semibold text-slate-500">
                        مصروف: {formatFinanceAmount(report.paidNetSalaries, report.currency)} · متبقي:{' '}
                        {formatFinanceAmount(report.pendingNetSalaries, report.currency)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* TAB: BONUSES */}
      {innerTab === 'bonuses' && (
        <div className="space-y-4">
          {report.bonusRows.length === 0 ? (
            <EmptyState
              icon={<Gift className="w-6 h-6" />}
              title="لا توجد مكافآت أو بونص مسجل في الفترة المحددة"
              description="يمكنك إضافة مكافأة أو بونص على أي شهر ضمن ملف الموظف المالي."
              action={
                <Button size="sm" variant="primary" onClick={() => openCreateSalaryModal('bonus')}>
                  + إضافة بونص للموظف
                </Button>
              }
            />
          ) : (
            <Card className="overflow-hidden p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">الشهر</th>
                      <th className="py-3 px-4 font-bold">قيمة البونص</th>
                      <th className="py-3 px-4 font-bold">الأساسي في الشهر</th>
                      <th className="py-3 px-4 font-bold">نسبة من الأساسي</th>
                      <th className="py-3 px-4 font-bold">الحالة</th>
                      <th className="py-3 px-4 font-bold">الملاحظات / السبب</th>
                      <th className="py-3 px-4 font-bold text-center print:hidden">تعديل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.bonusRows.map(sal => {
                      const pct =
                        sal.baseSalary > 0
                          ? Math.round(((sal.bonus / sal.baseSalary) * 100) * 10) / 10
                          : 0;
                      return (
                        <tr key={sal.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 tabular-nums font-bold text-slate-800">{sal.month}</td>
                          <td className="py-3 px-4 tabular-nums font-extrabold text-emerald-700">
                            +{formatFinanceAmount(sal.bonus, sal.currency)}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-slate-600">
                            {formatFinanceAmount(sal.baseSalary, sal.currency)}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-slate-600">
                            {sal.baseSalary > 0 ? `${pct}%` : '—'}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`text-[11px] font-bold ${
                                sal.status === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {getSalaryStatusLabel(sal.status)}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-slate-600 max-w-[240px] truncate">
                            {sal.notes || 'مكافأة / بونص شهري'}
                          </td>
                          <td className="py-3 px-4 text-center print:hidden">
                            <button
                              type="button"
                              onClick={() => openEditSalaryModal(sal)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-extrabold">
                    <tr>
                      <td className="py-3 px-4 text-slate-900">الإجمالي ({report.bonusRecordsCount})</td>
                      <td className="py-3 px-4 tabular-nums text-emerald-700">
                        +{formatFinanceAmount(report.totalBonuses, report.currency)}
                      </td>
                      <td colSpan={5} className="py-3 px-4 text-[11px] font-semibold text-slate-500">
                        مصروف: {formatFinanceAmount(report.paidBonuses, report.currency)} · معلق:{' '}
                        {formatFinanceAmount(report.pendingBonuses, report.currency)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* TAB: DEDUCTIONS */}
      {innerTab === 'deductions' && (
        <div className="space-y-4">
          {report.deductionRows.length === 0 ? (
            <EmptyState
              icon={<MinusCircle className="w-6 h-6" />}
              title="لا توجد خصومات مسجلة في الفترة المحددة"
              description="لا توجد خصومات مخصومة على رواتب هذا الموظف في النطاق المحدد."
              action={
                <Button size="sm" variant="outline" onClick={() => openCreateSalaryModal('deduction')}>
                  + تسجيل خصم على شهر
                </Button>
              }
            />
          ) : (
            <Card className="overflow-hidden p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">الشهر</th>
                      <th className="py-3 px-4 font-bold">قيمة الخصم</th>
                      <th className="py-3 px-4 font-bold">الأساسي في الشهر</th>
                      <th className="py-3 px-4 font-bold">الصافي بعد الخصم</th>
                      <th className="py-3 px-4 font-bold">الحالة</th>
                      <th className="py-3 px-4 font-bold">السبب / الملاحظات</th>
                      <th className="py-3 px-4 font-bold text-center print:hidden">تعديل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.deductionRows.map(sal => (
                      <tr key={sal.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 tabular-nums font-bold text-slate-800">{sal.month}</td>
                        <td className="py-3 px-4 tabular-nums font-extrabold text-rose-700">
                          -{formatFinanceAmount(sal.deductions, sal.currency)}
                        </td>
                        <td className="py-3 px-4 tabular-nums text-slate-600">
                          {formatFinanceAmount(sal.baseSalary, sal.currency)}
                        </td>
                        <td className="py-3 px-4 tabular-nums font-bold text-slate-900">
                          {formatFinanceAmount(sal.netSalary, sal.currency)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-[11px] font-bold ${
                              sal.status === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {getSalaryStatusLabel(sal.status)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-[240px] truncate">
                          {sal.notes || 'خصم إداري / مالي'}
                        </td>
                        <td className="py-3 px-4 text-center print:hidden">
                          <button
                            type="button"
                            onClick={() => openEditSalaryModal(sal)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-extrabold">
                    <tr>
                      <td className="py-3 px-4 text-slate-900">
                        الإجمالي ({report.deductionRecordsCount})
                      </td>
                      <td className="py-3 px-4 tabular-nums text-rose-700">
                        -{formatFinanceAmount(report.totalDeductions, report.currency)}
                      </td>
                      <td colSpan={5} className="py-3 px-4 text-[11px] font-semibold text-slate-500">
                        منفّذ: {formatFinanceAmount(report.paidDeductions, report.currency)} · على رواتب
                        معلقة: {formatFinanceAmount(report.pendingDeductions, report.currency)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* TAB: WITHDRAWALS */}
      {innerTab === 'withdrawals' && (
        <div className="space-y-4">
          {report.withdrawalRows.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-6 h-6" />}
              title="لا توجد سحوبات مرتبطة بهذا الموظف"
              description="سجّل مسحوباً أو سلفة مرتبطة بالموظف لمتابعة المنصرف الفعلي والمبالغ قيد الانتظار."
              action={
                <Button size="sm" variant="primary" onClick={openCreateWithdrawalModal}>
                  + تسجيل سحب للموظف
                </Button>
              }
            />
          ) : (
            <Card className="overflow-hidden p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4 font-bold">التاريخ</th>
                      <th className="py-3 px-4 font-bold">البيان</th>
                      <th className="py-3 px-4 font-bold">السبب</th>
                      <th className="py-3 px-4 font-bold">القيمة</th>
                      <th className="py-3 px-4 font-bold">حالة الصرف</th>
                      <th className="py-3 px-4 font-bold">ملاحظات</th>
                      <th className="py-3 px-4 font-bold text-center print:hidden">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.withdrawalRows.map(w => (
                      <tr key={w.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 tabular-nums text-slate-600">
                          <div>{(w.date || '').slice(0, 10)}</div>
                          {w.disbursedAt && (
                            <div className="text-[10px] text-emerald-700">
                              صُرف: {w.disbursedAt.slice(0, 10)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900">{w.title}</td>
                        <td className="py-3 px-4 text-slate-700">{w.reason || w.category || '—'}</td>
                        <td className="py-3 px-4 font-extrabold text-purple-700 tabular-nums">
                          {formatFinanceAmount(w.amount, w.currency)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-[11px] font-bold ${
                              w.status === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {getEntryStatusLabel(w.status, 'withdrawal')}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-500 max-w-[180px] truncate">
                          {w.notes || '—'}
                        </td>
                        <td className="py-3 px-4 print:hidden">
                          <div className="flex items-center justify-center gap-1.5">
                            {w.status === 'pending' && (
                              <button
                                type="button"
                                disabled={disbursingId === w.id}
                                onClick={() => handleExecuteWithdrawal(w)}
                                className="px-2.5 py-1 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>صرف فعلي</span>
                              </button>
                            )}
                            <button
                              type="button"
                              title="تعديل"
                              onClick={() => openEditWithdrawalModal(w)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="حذف"
                              onClick={() => setDeleteTarget({ kind: 'withdrawal', item: w })}
                              className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-extrabold">
                    <tr>
                      <td colSpan={3} className="py-3 px-4 text-slate-900">
                        الإجمالي ({report.withdrawalsCount})
                      </td>
                      <td className="py-3 px-4 tabular-nums text-purple-700">
                        {formatFinanceAmount(report.totalWithdrawalsRequested, report.currency)}
                      </td>
                      <td colSpan={3} className="py-3 px-4 text-[11px] font-semibold text-slate-500">
                        منصرف فعلياً: {formatFinanceAmount(report.totalPaidWithdrawals, report.currency)} · قيد
                        الانتظار: {formatFinanceAmount(report.totalPendingWithdrawals, report.currency)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* MODAL: EDIT FIXED BASE SALARY */}
      <Modal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        title={`الراتب الثابت — ${employeeName}`}
        subtitle="يُحفظ الراتب الثابت كأساس دائم لتوليد رواتب الشهور القادمة"
        maxWidth="md"
      >
        <form onSubmit={handleSaveProfile} className="space-y-4" dir="rtl">
          <Input
            label="قيمة الراتب الثابت (ج.م) *"
            type="number"
            min="0"
            step="0.01"
            required
            value={profileBaseSalary}
            onChange={e => setProfileBaseSalary(e.target.value)}
          />
          <Textarea
            label="ملاحظات الراتب الثابت"
            rows={2}
            value={profileNotes}
            onChange={e => setProfileNotes(e.target.value)}
            placeholder="تاريخ التعديل أو البدلات الثابتة..."
          />
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={profileSyncPending}
              onChange={e => setProfileSyncPending(e.target.checked)}
              className="rounded border-slate-300 text-[#22C55E] focus:ring-[#22C55E]"
            />
            <span>تحديث سجلات الرواتب المعلقة (غير المصروفة) تلقائياً بهذا الراتب</span>
          </label>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsProfileModalOpen(false)}
            >
              إلغاء
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSavingProfile}>
              حفظ الراتب الثابت
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: ADD / EDIT MONTHLY SALARY, BONUS & DEDUCTIONS */}
      <Modal
        isOpen={isSalaryModalOpen}
        onClose={() => setIsSalaryModalOpen(false)}
        title={
          editingSalary
            ? `تعديل راتب ${editingSalary.month} — ${employeeName}`
            : `إضافة راتب / بونص / خصم — ${employeeName}`
        }
        subtitle="العملة الموحدة: الجنيه المصري (ج.م)"
        maxWidth="lg"
      >
        <form onSubmit={handleSaveSalary} className="space-y-4" dir="rtl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="الشهر *"
              type="month"
              required
              value={salaryMonth}
              onChange={e => setSalaryMonth(e.target.value)}
            />
            <Input label="الموظف" disabled value={employeeName} />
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
              label="البونص والمكافآت"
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

          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex items-center justify-between text-xs">
            <span className="font-bold text-emerald-900">صافي الراتب المستحق:</span>
            <span className="text-base font-extrabold text-emerald-700 tabular-nums">
              {formatFinanceAmount(salaryPreviewNet, report.currency)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="حالة الصرف *"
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

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={salarySaveAsFixed}
                onChange={e => setSalarySaveAsFixed(e.target.checked)}
                className="rounded border-slate-300 text-[#22C55E] focus:ring-[#22C55E]"
              />
              <span>حفظ / تحديث الراتب الأساسي كراتب ثابت دائم للموظف</span>
            </label>
            {salaryStatus === 'paid' && (
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={salarySyncEntry}
                  onChange={e => setSalarySyncEntry(e.target.checked)}
                  className="rounded border-slate-300 text-[#22C55E] focus:ring-[#22C55E]"
                />
                <span>إضافة / تحديث قيد مصروف الراتب في السجل المالي</span>
              </label>
            )}
          </div>

          <Textarea
            label="سبب البونص أو الخصم / ملاحظات"
            rows={2}
            value={salaryNotes}
            onChange={e => setSalaryNotes(e.target.value)}
            placeholder="تفاصيل المكافأة أو سبب الخصم..."
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsSalaryModalOpen(false)}
            >
              إلغاء
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSavingSalary}>
              {editingSalary ? 'حفظ التعديلات' : 'حفظ السجل'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: ADD / EDIT EMPLOYEE WITHDRAWAL */}
      <Modal
        isOpen={isWithdrawalModalOpen}
        onClose={() => setIsWithdrawalModalOpen(false)}
        title={
          editingWithdrawal
            ? `تعديل سحب — ${employeeName}`
            : `تسجيل سحب مالي — ${employeeName}`
        }
        subtitle="السحب المعلق لا يُخصم فعلياً إلا عند تحديد حالته (منصرف فعلياً)"
        maxWidth="lg"
      >
        <form onSubmit={handleSaveWithdrawal} className="space-y-4" dir="rtl">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="عنوان / بيان السحب *"
              required
              value={wdTitle}
              onChange={e => setWdTitle(e.target.value)}
              placeholder="مثال: سلفة على الراتب"
            />
            <div>
              <Input
                label="سبب السحب *"
                required
                list="emp-withdrawal-reasons"
                value={wdReason}
                onChange={e => setWdReason(e.target.value)}
              />
              <datalist id="emp-withdrawal-reasons">
                {FINANCE_WITHDRAWAL_REASONS.map(r => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input
              label="المبلغ (ج.م) *"
              type="number"
              min="0.01"
              step="0.01"
              required
              value={wdAmount}
              onChange={e => setWdAmount(e.target.value)}
            />
            <Input
              label="تاريخ السحب *"
              type="date"
              required
              value={wdDate}
              onChange={e => setWdDate(e.target.value)}
            />
            <Select
              label="طريقة الدفع"
              value={wdPaymentMethod}
              onChange={e => setWdPaymentMethod(e.target.value)}
              options={FINANCE_PAYMENT_METHODS.map(m => ({ label: m, value: m }))}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="حالة الصرف *"
              value={wdStatus}
              onChange={e => setWdStatus(e.target.value as FinanceEntryStatus)}
              options={[
                { label: 'قيد الانتظار (لم يُصرف — لا يُخصم)', value: 'pending' },
                { label: 'منصرف فعلياً (يُخصم من الرصيد)', value: 'paid' },
              ]}
            />
            {wdStatus === 'paid' && (
              <Input
                label="تاريخ الصرف الفعلي *"
                type="date"
                required
                value={wdDisbursedAt}
                onChange={e => setWdDisbursedAt(e.target.value)}
              />
            )}
          </div>

          <Textarea
            label="ملاحظات"
            rows={2}
            value={wdNotes}
            onChange={e => setWdNotes(e.target.value)}
            placeholder="أي ملاحظات إضافية عن السلفة أو السحب..."
          />

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsWithdrawalModalOpen(false)}
            >
              إلغاء
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSavingWithdrawal}>
              {editingWithdrawal ? 'حفظ التعديلات' : 'تسجيل السحب'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: PAY SALARY CONFIRM */}
      <Modal
        isOpen={Boolean(payingSalary)}
        onClose={() => setPayingSalary(null)}
        title={`صرف راتب شهر ${payingSalary?.month || ''}`}
        subtitle={`الموظف: ${employeeName}`}
        maxWidth="md"
      >
        {payingSalary && (
          <div className="space-y-4" dir="rtl">
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 flex items-center justify-between text-xs">
              <span className="font-bold text-emerald-900">صافي الراتب للصرف:</span>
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
              <span>إضافة قيد مصروف الراتب في السجل المالي تلقائياً</span>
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
                تأكيد صرف الراتب
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: DELETE CONFIRMATION */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="تأكيد الحذف"
        subtitle="هذا الإجراء نهائي ولا يمكن التراجع عنه"
        maxWidth="sm"
      >
        <div className="space-y-4" dir="rtl">
          <p className="text-xs text-slate-600 leading-relaxed">
            {deleteTarget?.kind === 'salary'
              ? `هل أنت متأكد من حذف سجل راتب شهر ${deleteTarget.item.month} للموظف ${employeeName}؟`
              : `هل أنت متأكد من حذف السحب "${deleteTarget?.item.title || ''}"؟`}
          </p>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setDeleteTarget(null)}>
              إلغاء
            </Button>
            <Button variant="danger" size="sm" isLoading={isDeleting} onClick={handleConfirmDelete}>
              حذف نهائي
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
