import React, { useState, useEffect, useMemo, useRef } from 'react';
import { AUTH_DISABLED, AuthProvider, useAuth } from './context/AuthContext';
import { CompanyProvider, useCompany } from './context/CompanyContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { Sidebar, TabType } from './components/layout/Sidebar';
import { Navbar } from './components/layout/Navbar';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { OfflineIndicator, PWAInstallBanner } from './components/ui/PWAInstallButton';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { GroupDashboardView } from './pages/dashboard/GroupDashboardView';
import { CompaniesManagementView } from './pages/organization/CompaniesManagementView';
import { DashboardView } from './pages/dashboard/DashboardView';
import { TasksView } from './pages/operations/TasksView';
import { ProjectsView } from './pages/operations/ProjectsView';
import { ClientsView } from './pages/organization/ClientsView';
import { EquipmentView } from './pages/organization/EquipmentView';
import { FinanceView } from './pages/finance/FinanceView';
import { EmployeeFinanceReportView } from './pages/finance/EmployeeFinanceReportView';
import { JoinRequestsView } from './pages/organization/JoinRequestsView';
import { CalendarView } from './pages/operations/CalendarView';
import { EmployeesView } from './pages/organization/EmployeesView';
import { DepartmentsView } from './pages/organization/DepartmentsView';
import { ReportsView } from './pages/analytics/ReportsView';
import { ActivityLogView } from './pages/analytics/ActivityLogView';
import { NotificationsView } from './pages/analytics/NotificationsView';
import { SettingsView } from './pages/account/SettingsView';
import { ProfileView } from './pages/account/ProfileView';
import { LoginView } from './pages/auth/LoginView';
import { CompleteProfileView } from './pages/auth/CompleteProfileView';
import { PendingApprovalView } from './pages/auth/PendingApprovalView';
import { RejectedView } from './pages/auth/RejectedView';
import { CreateTaskModal } from './components/modals/CreateTaskModal';
import { TaskDetailsModal } from './components/modals/TaskDetailsModal';
import {
  Task,
  User,
  Department,
  Notification,
  ActivityLog,
  Client,
  Project,
  Equipment,
  FinanceEntry,
  FinanceFixedExpense,
  FinanceSalary,
  FinanceSalaryProfile,
  FinanceInvoice,
} from './types';
import { DataService } from './services/data/dataService';
import { DeadlinePushService } from './services/integrations/deadlinePushService';
import { getFirestoreSubscriptionScope } from './utils/appGuards';
import {
  canAccessTab,
  canManageCompanies,
  canManageCompanyUsers,
  canSwitchCompanies,
  canViewActivityLogs,
  canViewFinance,
  canViewReports,
  getDefaultTabForRole,
  isPendingStatus,
  isRejectedStatus,
  isSuspendedStatus,
  scopeDepartmentsForUser,
  scopeEmployeesForUser,
  scopeTasksForUser,
} from './utils/rbac';
import { PARENT_COMPANY_ID } from './config/companies';
import {
  buildRouteUrl,
  getDocumentTitleForTab,
  parseRouteFromUrl,
  resolveInitialTab,
  syncBrowserHistory,
} from './utils/navigation';
import { AlertCircle } from 'lucide-react';

function LumereAppContent() {
  const { currentUser, firebaseUser, role, loading, isProfileIncomplete, logout } = useAuth();
  const {
    companies,
    activeCompany,
    activeCompanyId,
    isGroupView,
    queryCompanyId,
    switchCompany,
    refreshCompanies,
  } = useCompany();
  const { showToast } = useToast();

  const [currentTab, setCurrentTab] = useState<TabType>(() => {
    if (typeof window === 'undefined') return 'dashboard';
    return parseRouteFromUrl(window.location.pathname, window.location.search).tab || 'dashboard';
  });
  const initializedRoleKeyRef = useRef<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');

  const userCanSwitchCompanies = canSwitchCompanies(currentUser);

  // Modals (defined early so history/popstate handlers can sync ?task= cleanly)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createTaskDefaultProjectId, setCreateTaskDefaultProjectId] = useState<string | undefined>();
  const [createTaskDefaultClientId, setCreateTaskDefaultClientId] = useState<string | undefined>();
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return parseRouteFromUrl(window.location.pathname, window.location.search).taskId;
  });
  const [selectedEmployeeFinanceId, setSelectedEmployeeFinanceId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return parseRouteFromUrl(window.location.pathname, window.location.search).employeeId;
  });
  const [employeeFinanceBackTab, setEmployeeFinanceBackTab] = useState<'employees' | 'finance'>('finance');
  const pushedTaskHistoryRef = useRef<string | null>(null);

  // Centralized navigation helper that updates React state and Browser History atomically
  const navigateToRoute = (
    targetTab: TabType,
    options?: {
      mode?: 'push' | 'replace';
      companyId?: string;
      taskId?: string | null;
      employeeId?: string | null;
      clearSearch?: boolean;
    }
  ) => {
    const mode = options?.mode ?? 'push';
    const nextCompanyId = options?.companyId ?? activeCompanyId;
    const nextIsGroupView = userCanSwitchCompanies && nextCompanyId === PARENT_COMPANY_ID;
    const allowedTab =
      currentUser && !canAccessTab(currentUser, targetTab)
        ? getDefaultTabForRole(role, nextIsGroupView)
        : targetTab;
    const effectiveMode = allowedTab !== targetTab ? 'replace' : mode;
    const nextTaskId = options?.taskId !== undefined ? options.taskId : null;
    const nextEmployeeId =
      allowedTab === 'employee_finance'
        ? options?.employeeId !== undefined
          ? options.employeeId
          : selectedEmployeeFinanceId
        : null;

    setCurrentTab(allowedTab);
    setSelectedTaskId(nextTaskId);
    setSelectedEmployeeFinanceId(nextEmployeeId);
    if (options?.clearSearch) {
      setGlobalSearchQuery('');
    }

    const targetUrl = buildRouteUrl({
      tab: allowedTab,
      companyId: nextCompanyId,
      taskId: nextTaskId,
      employeeId: nextEmployeeId,
      includeCompanyParam: userCanSwitchCompanies,
    });

    syncBrowserHistory(targetUrl, effectiveMode, {
      lumereNav: true,
      tab: allowedTab,
      companyId: nextCompanyId,
      taskId: nextTaskId,
      employeeId: nextEmployeeId,
    });
  };

  // Resolve initial route on login / page refresh while preserving valid deep links
  // Uses replaceState (never pushState) so pressing Back from the entry page returns cleanly to Google Search
  useEffect(() => {
    if (!currentUser) {
      initializedRoleKeyRef.current = null;
      return;
    }
    const roleKey = `${currentUser.id}:${role}`;
    if (initializedRoleKeyRef.current !== roleKey) {
      initializedRoleKeyRef.current = roleKey;
      const parsed = parseRouteFromUrl(window.location.pathname, window.location.search);

      let effectiveCompanyId = activeCompanyId;
      if (userCanSwitchCompanies && parsed.companyId) {
        const matched = companies.some(c => c.id === parsed.companyId);
        if (matched && parsed.companyId !== activeCompanyId) {
          switchCompany(parsed.companyId);
          effectiveCompanyId = parsed.companyId;
        }
      }

      const effectiveIsGroupView =
        userCanSwitchCompanies && effectiveCompanyId === PARENT_COMPANY_ID;
      const defaultTab = getDefaultTabForRole(role, effectiveIsGroupView);
      const { tab: initialTab } = resolveInitialTab({
        parsedRoute: parsed,
        defaultTab,
        canAccess: tab => canAccessTab(currentUser, tab),
      });

      const resolvedEmployeeId = initialTab === 'employee_finance' ? parsed.employeeId : null;
      setCurrentTab(initialTab);
      setSelectedTaskId(parsed.taskId);
      setSelectedEmployeeFinanceId(resolvedEmployeeId);

      const canonicalUrl = buildRouteUrl({
        tab: initialTab,
        companyId: effectiveCompanyId,
        taskId: parsed.taskId,
        employeeId: resolvedEmployeeId,
        includeCompanyParam: userCanSwitchCompanies,
      });

      syncBrowserHistory(canonicalUrl, 'replace', {
        lumereNav: true,
        tab: initialTab,
        companyId: effectiveCompanyId,
        taskId: parsed.taskId,
        employeeId: resolvedEmployeeId,
      });
    }
  }, [currentUser, role, activeCompanyId, userCanSwitchCompanies, companies, switchCompany]);

  // Enforce strict route-level RBAC for every role without trapping Back navigation
  useEffect(() => {
    if (currentUser && !canAccessTab(currentUser, currentTab)) {
      const fallbackTab = getDefaultTabForRole(role, isGroupView);
      setCurrentTab(fallbackTab);
      setSelectedEmployeeFinanceId(null);
      const fallbackUrl = buildRouteUrl({
        tab: fallbackTab,
        companyId: activeCompanyId,
        includeCompanyParam: userCanSwitchCompanies,
      });
      syncBrowserHistory(fallbackUrl, 'replace', {
        lumereNav: true,
        tab: fallbackTab,
        companyId: activeCompanyId,
        taskId: null,
        employeeId: null,
      });
    }
  }, [currentUser, currentTab, role, isGroupView, activeCompanyId, userCanSwitchCompanies]);

  // Listen to native Browser Back & Forward (popstate) events
  useEffect(() => {
    const handlePopState = () => {
      setIsMobileSidebarOpen(false);
      pushedTaskHistoryRef.current = null;
      const parsed = parseRouteFromUrl(window.location.pathname, window.location.search);

      if (!currentUser) {
        if (parsed.tab) setCurrentTab(parsed.tab);
        setSelectedTaskId(parsed.taskId);
        setSelectedEmployeeFinanceId(parsed.employeeId);
        return;
      }

      let effectiveCompanyId = activeCompanyId;
      if (userCanSwitchCompanies) {
        const targetCompany =
          parsed.companyId && companies.some(c => c.id === parsed.companyId)
            ? parsed.companyId
            : PARENT_COMPANY_ID;
        if (targetCompany !== activeCompanyId) {
          switchCompany(targetCompany);
        }
        effectiveCompanyId = targetCompany;
      }

      const effectiveIsGroupView =
        userCanSwitchCompanies && effectiveCompanyId === PARENT_COMPANY_ID;
      const defaultTab = getDefaultTabForRole(role, effectiveIsGroupView);
      const { tab: resolvedTab, shouldReplaceUrl } = resolveInitialTab({
        parsedRoute: parsed,
        defaultTab,
        canAccess: tab => canAccessTab(currentUser, tab),
      });

      const resolvedEmployeeId = resolvedTab === 'employee_finance' ? parsed.employeeId : null;
      setCurrentTab(resolvedTab);
      setSelectedTaskId(parsed.taskId);
      setSelectedEmployeeFinanceId(resolvedEmployeeId);

      if (shouldReplaceUrl) {
        const canonicalUrl = buildRouteUrl({
          tab: resolvedTab,
          companyId: effectiveCompanyId,
          taskId: parsed.taskId,
          employeeId: resolvedEmployeeId,
          includeCompanyParam: userCanSwitchCompanies,
        });
        syncBrowserHistory(canonicalUrl, 'replace', {
          lumereNav: true,
          tab: resolvedTab,
          companyId: effectiveCompanyId,
          taskId: parsed.taskId,
          employeeId: resolvedEmployeeId,
        });
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentUser, role, activeCompanyId, userCanSwitchCompanies, companies, switchCompany]);

  // Keep document.title synchronized so Chrome Back/Forward history dropdown shows exact page names
  useEffect(() => {
    if (!currentUser) {
      document.title = 'Luméré — نظام إدارة الشركة';
      return;
    }
    document.title = getDocumentTitleForTab(currentTab, activeCompany.name);
  }, [currentUser, currentTab, activeCompany.name]);

  // Core Data Collections (strictly scoped to queryCompanyId)
  const [tasks, setTasks] = useState<Task[]>([]);
  const [employees, setEmployees] = useState<User[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [financeEntries, setFinanceEntries] = useState<FinanceEntry[]>([]);
  const [financeSalaries, setFinanceSalaries] = useState<FinanceSalary[]>([]);
  const [financeSalaryProfiles, setFinanceSalaryProfiles] = useState<FinanceSalaryProfile[]>([]);
  const [financeInvoices, setFinanceInvoices] = useState<FinanceInvoice[]>([]);
  const [financeFixedExpenses, setFinanceFixedExpenses] = useState<FinanceFixedExpense[]>([]);
  const [pendingUsers, setPendingUsers] = useState<User[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);

  const currentUserId = currentUser?.id ?? null;
  const currentUserRole = currentUser?.role ?? null;
  const currentUserEmail = currentUser?.email ?? null;
  const currentUserCompanyId = currentUser?.companyId ?? null;
  const currentUserStatus = currentUser?.status ?? null;
  const currentUserRef = useRef<User | null>(currentUser);
  currentUserRef.current = currentUser;

  const effectiveScopeCompanyId = queryCompanyId || activeCompanyId;
  const permissionActor = useMemo(
    () =>
      currentUserId && currentUserRole && currentUserStatus
        ? {
            id: currentUserId,
            role: currentUserRole,
            email: currentUserEmail || '',
            companyId: currentUserCompanyId || '',
            status: currentUserStatus,
          }
        : null,
    [
      currentUserId,
      currentUserRole,
      currentUserEmail,
      currentUserCompanyId,
      currentUserStatus,
    ]
  );

  const allowActivityLogs = useMemo(
    () => canViewActivityLogs(permissionActor, effectiveScopeCompanyId),
    [permissionActor, effectiveScopeCompanyId]
  );
  const allowPendingUsers = useMemo(
    () => canManageCompanyUsers(permissionActor, effectiveScopeCompanyId),
    [permissionActor, effectiveScopeCompanyId]
  );
  const allowFinance = useMemo(
    () => canViewFinance(permissionActor),
    [permissionActor]
  );

  const subscriptionScope = getFirestoreSubscriptionScope({
    loading,
    isAuthenticated: AUTH_DISABLED ? Boolean(currentUser) : Boolean(firebaseUser && currentUser),
    isProfileIncomplete,
    status: currentUserStatus,
  });

  // Real-time subscriptions gated on auth + active company scope (resets state on company switch)
  const prevQueryCompanyRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (prevQueryCompanyRef.current !== undefined && prevQueryCompanyRef.current !== queryCompanyId) {
      setSelectedTaskId(null);
    }
    prevQueryCompanyRef.current = queryCompanyId;

    if (subscriptionScope === 'none') {
      setEmployees([]);
      setDepartments([]);
      setTasks([]);
      setActivityLogs([]);
      setClients([]);
      setProjects([]);
      setEquipment([]);
      setFinanceEntries([]);
      setFinanceSalaries([]);
      setFinanceSalaryProfiles([]);
      setFinanceInvoices([]);
      setFinanceFixedExpenses([]);
      setPendingUsers([]);
      return;
    }

    if (subscriptionScope === 'departments_only') {
      setEmployees([]);
      setTasks([]);
      setActivityLogs([]);
      setClients([]);
      setProjects([]);
      setEquipment([]);
      setFinanceEntries([]);
      setFinanceSalaries([]);
      setFinanceSalaryProfiles([]);
      setFinanceInvoices([]);
      setFinanceFixedExpenses([]);
      setPendingUsers([]);
      const unsubDepartments = DataService.subscribeDepartments(fetchedDepts => {
        setDepartments(fetchedDepts);
      }, null, true);
      return () => {
        unsubDepartments();
      };
    }

    // Clear prior company records immediately to prevent cross-company flash
    setEmployees([]);
    setDepartments([]);
    setTasks([]);
    setActivityLogs([]);
    setClients([]);
    setProjects([]);
    setEquipment([]);
    setFinanceEntries([]);
    setFinanceSalaries([]);
    setFinanceSalaryProfiles([]);
    setFinanceInvoices([]);
    setFinanceFixedExpenses([]);
    setPendingUsers([]);

    const actorForFinance = currentUserRef.current;

    const unsubDepartments = DataService.subscribeDepartments(fetchedDepts => {
      setDepartments(fetchedDepts);
    }, queryCompanyId);

    const unsubEmployees = DataService.subscribeEmployees(fetchedEmployees => {
      setEmployees(fetchedEmployees);
    }, queryCompanyId);

    const unsubTasks = DataService.subscribeTasks(fetchedTasks => {
      setTasks(fetchedTasks);
    }, queryCompanyId);

    const unsubLogs = allowActivityLogs
      ? DataService.subscribeActivityLogs(fetchedLogs => {
          setActivityLogs(fetchedLogs);
        }, queryCompanyId)
      : () => {};

    const unsubClients = DataService.subscribeClients(fetchedClients => {
      setClients(fetchedClients);
    }, queryCompanyId);

    const unsubProjects = DataService.subscribeProjects(fetchedProjects => {
      setProjects(fetchedProjects);
    }, queryCompanyId);

    const unsubEquipment = DataService.subscribeEquipment(fetchedEquipment => {
      setEquipment(fetchedEquipment);
    }, queryCompanyId);

    const unsubPendingUsers = allowPendingUsers
      ? DataService.subscribePendingUsers(fetchedPending => {
          setPendingUsers(fetchedPending);
        }, queryCompanyId)
      : () => {};

    const unsubFinanceEntries = allowFinance
      ? DataService.subscribeFinanceEntries(
          fetchedEntries => {
            setFinanceEntries(fetchedEntries);
          },
          queryCompanyId,
          actorForFinance
        )
      : () => {};

    const unsubFinanceSalaries = allowFinance
      ? DataService.subscribeFinanceSalaries(
          fetchedSalaries => {
            setFinanceSalaries(fetchedSalaries);
          },
          queryCompanyId,
          actorForFinance
        )
      : () => {};

    const unsubFinanceSalaryProfiles = allowFinance
      ? DataService.subscribeFinanceSalaryProfiles(
          fetchedProfiles => {
            setFinanceSalaryProfiles(fetchedProfiles);
          },
          queryCompanyId,
          actorForFinance
        )
      : () => {};

    const unsubFinanceInvoices = allowFinance
      ? DataService.subscribeFinanceInvoices(
          fetchedInvoices => {
            setFinanceInvoices(fetchedInvoices);
          },
          queryCompanyId,
          actorForFinance
        )
      : () => {};

    const unsubFinanceFixedExpenses = allowFinance
      ? DataService.subscribeFinanceFixedExpenses(
          fetchedFixed => {
            setFinanceFixedExpenses(fetchedFixed);
          },
          queryCompanyId,
          actorForFinance
        )
      : () => {};

    return () => {
      unsubEmployees();
      unsubDepartments();
      unsubTasks();
      unsubLogs();
      unsubClients();
      unsubProjects();
      unsubEquipment();
      unsubPendingUsers();
      unsubFinanceEntries();
      unsubFinanceSalaries();
      unsubFinanceSalaryProfiles();
      unsubFinanceInvoices();
      unsubFinanceFixedExpenses();
    };
  }, [subscriptionScope, queryCompanyId, allowActivityLogs, allowPendingUsers, allowFinance]);

  // Subscribe to Notifications for Current Active User
  useEffect(() => {
    if (subscriptionScope !== 'full' || !currentUserId || !currentUserRole) {
      setNotifications([]);
      return;
    }
    const unsubNotifs = DataService.subscribeNotifications(
      currentUserId,
      currentUserRole,
      userNotifs => {
        setNotifications(userNotifs);
      },
      queryCompanyId
    );
    return () => unsubNotifs();
  }, [subscriptionScope, currentUserId, currentUserRole, queryCompanyId]);

  // Handler to open task modal (pushes ?task= so browser Back closes the modal naturally)
  const handleSelectTask = (taskId: string) => {
    setSelectedTaskId(taskId);
    const preservedEmployeeId =
      currentTab === 'employee_finance' ? selectedEmployeeFinanceId : null;
    const taskUrl = buildRouteUrl({
      tab: currentTab,
      companyId: activeCompanyId,
      taskId,
      employeeId: preservedEmployeeId,
      includeCompanyParam: userCanSwitchCompanies,
    });
    const pushed = syncBrowserHistory(taskUrl, 'push', {
      lumereNav: true,
      tab: currentTab,
      companyId: activeCompanyId,
      taskId,
      employeeId: preservedEmployeeId,
    });
    if (pushed) {
      pushedTaskHistoryRef.current = taskId;
    }
  };

  const handleCloseTaskModal = () => {
    const closingId = selectedTaskId;
    setSelectedTaskId(null);

    if (
      closingId &&
      pushedTaskHistoryRef.current === closingId &&
      typeof window !== 'undefined' &&
      window.history.state?.lumereNav &&
      window.history.state?.taskId === closingId
    ) {
      pushedTaskHistoryRef.current = null;
      window.history.back();
      return;
    }

    pushedTaskHistoryRef.current = null;
    const preservedEmployeeId =
      currentTab === 'employee_finance' ? selectedEmployeeFinanceId : null;
    const cleanUrl = buildRouteUrl({
      tab: currentTab,
      companyId: activeCompanyId,
      taskId: null,
      employeeId: preservedEmployeeId,
      includeCompanyParam: userCanSwitchCompanies,
    });
    syncBrowserHistory(cleanUrl, 'replace', {
      lumereNav: true,
      tab: currentTab,
      companyId: activeCompanyId,
      taskId: null,
      employeeId: preservedEmployeeId,
    });
  };

  // Start automated background deadline push notification service
  useEffect(() => {
    DeadlinePushService.setOnTaskSelect(handleSelectTask);

    if (tasks.length > 0) {
      DeadlinePushService.startAutoScheduler(
        () => tasks,
        () => currentUser,
        60
      );
    }

    return () => {
      DeadlinePushService.stopAutoScheduler();
    };
  }, [tasks, currentUser]);

  const handleEnterCompanyWorkspace = (companyId: string) => {
    switchCompany(companyId);
    const nextTab: TabType =
      companyId === PARENT_COMPANY_ID ? 'group_dashboard' : 'dashboard';
    navigateToRoute(nextTab, { mode: 'push', companyId, taskId: null, clearSearch: true });
  };

  const handleCompanySwitchedFromSidebar = (companyId: string) => {
    const nextTab: TabType =
      companyId === PARENT_COMPANY_ID
        ? 'group_dashboard'
        : currentTab === 'group_dashboard' ||
            currentTab === 'companies' ||
            currentTab === 'employee_finance'
          ? currentTab === 'employee_finance'
            ? 'finance'
            : 'dashboard'
          : currentTab;
    navigateToRoute(nextTab, {
      mode: 'push',
      companyId,
      taskId: null,
      employeeId: null,
      clearSearch: true,
    });
  };

  const handleTaskUpdated = (updatedTask: Task) => {
    setTasks(prev => prev.map(t => (t.id === updatedTask.id ? updatedTask : t)));
  };

  const handleTaskDeleted = (taskId: string) => {
    setTasks(prev => prev.filter(t => t.id !== taskId));
    handleCloseTaskModal();
  };

  const handleTaskCreated = (newTask: Task) => {
    setTasks(prev => (prev.some(t => t.id === newTask.id) ? prev : [newTask, ...prev]));
  };

  const handleMarkNotificationRead = async (id: string) => {
    try {
      await DataService.markNotificationAsRead(id);
    } catch (err) {
      console.error('Failed to mark notification read:', err);
      showToast('تعذر تحديث حالة التنبيه', 'error');
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    if (!currentUser) return;
    try {
      await DataService.markAllNotificationsAsRead(currentUser.id);
      showToast('تم تحديد جميع التنبيهات كمقروءة', 'info');
    } catch (err) {
      console.error('Failed to mark all notifications read:', err);
      showToast('تعذر تحديث حالة التنبيهات', 'error');
    }
  };

  const handleOpenCreateTaskWithContext = (defaultProjId?: string, defaultCliId?: string) => {
    setCreateTaskDefaultProjectId(defaultProjId);
    setCreateTaskDefaultClientId(defaultCliId);
    setIsCreateModalOpen(true);
  };

  const handleRefreshAllCollections = async () => {
    if (subscriptionScope !== 'full') return;
    try {
      const [emps, depts, clis, projs, tsks, equip] = await Promise.all([
        DataService.getEmployees(queryCompanyId),
        DataService.getDepartments(queryCompanyId),
        DataService.getClients(queryCompanyId),
        DataService.getProjects(queryCompanyId),
        DataService.getTasks(queryCompanyId),
        DataService.getEquipment(queryCompanyId),
      ]);
      await refreshCompanies();
      if (emps) setEmployees(emps);
      if (depts) setDepartments(depts);
      if (clis) setClients(clis);
      if (projs) setProjects(projs);
      if (tsks) setTasks(tsks);
      if (equip) setEquipment(equip);
      if (canViewFinance(currentUser)) {
        const [fEntries, fSalaries, fSalaryProfiles, fInvoices, fFixed] = await Promise.all([
          DataService.getFinanceEntries(queryCompanyId, currentUser),
          DataService.getFinanceSalaries(queryCompanyId, currentUser),
          DataService.getFinanceSalaryProfiles(queryCompanyId, currentUser),
          DataService.getFinanceInvoices(queryCompanyId, currentUser),
          DataService.getFinanceFixedExpenses(queryCompanyId, currentUser),
        ]);
        setFinanceEntries(fEntries);
        setFinanceSalaries(fSalaries);
        setFinanceSalaryProfiles(fSalaryProfiles);
        setFinanceInvoices(fInvoices);
        setFinanceFixedExpenses(fFixed);
      }
    } catch (err) {
      console.error('Failed to refresh collections:', err);
    }
  };

  const scopedEmployees = useMemo(
    () => scopeEmployeesForUser(currentUser, employees),
    [currentUser, employees]
  );

  const scopedDepartments = useMemo(
    () => scopeDepartmentsForUser(currentUser, departments),
    [currentUser, departments]
  );

  const scopedTasks = useMemo(
    () => scopeTasksForUser(currentUser, tasks, employees),
    [currentUser, tasks, employees]
  );

  const handleSelectTabSafe = (tab: TabType) => {
    navigateToRoute(tab, { mode: 'push', taskId: null, clearSearch: true });
  };

  const handleOpenEmployeeFinance = (
    employeeId: string,
    returnTab: 'employees' | 'finance' = 'finance'
  ) => {
    if (!canViewFinance(currentUser)) return;
    setEmployeeFinanceBackTab(returnTab);
    navigateToRoute('employee_finance', {
      mode: 'push',
      employeeId,
      taskId: null,
      clearSearch: false,
    });
  };

  const selectedTask = scopedTasks.find(t => t.id === selectedTaskId) || null;

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F6F8] flex flex-col items-center justify-center p-4" dir="rtl">
        <img
          src="/assets/aistudio/image_4888628b.png"
          alt="Luméré"
          className="h-20 w-auto object-contain animate-pulse select-none"
        />
        <p className="mt-4 text-xs tracking-wider font-bold text-slate-500">
          جارِ تهيئة منظومة LUMERE GROUP المؤسسية...
        </p>
      </div>
    );
  }

  // 1. Logged out -> Login View (only when auth is enabled)
  if (!AUTH_DISABLED && !currentUser) {
    return <LoginView />;
  }
  if (!currentUser) {
    return null;
  }

  // 2. Incomplete employee profile -> Onboarding with Company & Department selection
  if (isProfileIncomplete) {
    return <CompleteProfileView departments={departments} />;
  }

  // 3. Pending approval
  if (isPendingStatus(currentUser.status)) {
    return <PendingApprovalView />;
  }

  // 4. Rejected
  if (isRejectedStatus(currentUser.status)) {
    return <RejectedView />;
  }

  // 5. Suspended / Inactive
  if (isSuspendedStatus(currentUser.status)) {
    return (
      <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center p-4" dir="rtl">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200/75 p-8 text-center shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto mb-4 text-rose-600">
            <AlertCircle className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 mb-2">الحساب موقوف مؤقتاً</h2>
          <p className="text-xs text-slate-500 mb-6 leading-relaxed">
            تم إيقاف صلاحيات الوصول لهذا الحساب من قِبل إدارة {activeCompany.name}. يرجى التواصل مع مسؤول النظام لمعرفة التفاصيل وإعادة التفعيل.
          </p>
          <button
            onClick={() => logout()}
            className="w-full py-2.5 px-5 rounded-full bg-[#18181B] hover:bg-neutral-800 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            تسجيل الخروج
          </button>
        </div>
      </div>
    );
  }

  // Active Multi-Company Workspace with RTL Support
  return (
    <div className="min-h-screen bg-[#F5F6F8] flex" dir="rtl">
      <PWAInstallBanner />
      <OfflineIndicator />

      {/* Sidebar (Desktop) & Bottom Sheet More Menu (Mobile) */}
      <Sidebar
        currentTab={currentTab}
        onSelectTab={handleSelectTabSafe}
        onCompanySwitched={handleCompanySwitchedFromSidebar}
        isOpenMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        unreadNotificationsCount={notifications.filter(n => !n.read).length}
        pendingRequestsCount={pendingUsers.length}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col lg:pr-64 min-w-0">
        <Navbar
          onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
          onOpenCreateTask={() => handleOpenCreateTaskWithContext()}
          notifications={notifications}
          onMarkNotificationRead={handleMarkNotificationRead}
          onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
          onSelectTask={handleSelectTask}
          onOpenNotificationsTab={() => handleSelectTabSafe('notifications')}
          searchQuery={globalSearchQuery}
          onSearchChange={setGlobalSearchQuery}
          tasks={scopedTasks}
        />

        <main className="flex-1 p-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 lg:pb-8 max-w-7xl w-full mx-auto">
          {currentTab === 'group_dashboard' && canManageCompanies(currentUser) && (
            <GroupDashboardView
              companies={companies}
              employees={employees}
              departments={departments}
              clients={clients}
              projects={projects}
              tasks={tasks}
              activityLogs={activityLogs}
              onEnterCompany={handleEnterCompanyWorkspace}
              onOpenCompaniesManagement={() => handleSelectTabSafe('companies')}
              onOpenReports={() => handleSelectTabSafe('reports')}
              onOpenFinance={
                canViewFinance(currentUser) ? () => handleSelectTabSafe('finance') : undefined
              }
            />
          )}

          {currentTab === 'companies' && canManageCompanies(currentUser) && (
            <CompaniesManagementView
              companies={companies}
              employees={employees}
              departments={departments}
              clients={clients}
              projects={projects}
              tasks={tasks}
              onEnterCompany={handleEnterCompanyWorkspace}
              onRefreshAll={handleRefreshAllCollections}
            />
          )}

          {currentTab === 'dashboard' && canAccessTab(currentUser, 'dashboard') && (
            <DashboardView
              tasks={scopedTasks}
              employees={scopedEmployees}
              departments={scopedDepartments}
              activityLogs={activityLogs}
              onSelectTask={handleSelectTask}
              onOpenCreateTask={() => handleOpenCreateTaskWithContext()}
              onNavigateToTab={tab => handleSelectTabSafe(tab as TabType)}
            />
          )}

          {currentTab === 'tasks' && canAccessTab(currentUser, 'tasks') && (
            <TasksView
              tasks={scopedTasks}
              employees={scopedEmployees}
              departments={scopedDepartments}
              onSelectTask={handleSelectTask}
              onOpenCreateTask={() => handleOpenCreateTaskWithContext()}
              initialSearchQuery={globalSearchQuery}
            />
          )}

          {currentTab === 'projects' && canAccessTab(currentUser, 'projects') && (
            <ProjectsView
              projects={projects}
              clients={clients}
              tasks={scopedTasks}
              users={employees}
              departments={departments}
              onRefresh={handleRefreshAllCollections}
              onOpenCreateTask={(projId, cliId) => handleOpenCreateTaskWithContext(projId, cliId)}
              onSelectTask={task => handleSelectTask(task.id)}
            />
          )}

          {currentTab === 'clients' && canAccessTab(currentUser, 'clients') && (
            <ClientsView
              clients={clients}
              projects={projects}
              tasks={scopedTasks}
              onRefresh={handleRefreshAllCollections}
            />
          )}

          {currentTab === 'equipment' && canAccessTab(currentUser, 'equipment') && (
            <EquipmentView
              equipment={equipment}
              employees={employees}
              projects={projects}
              onRefresh={handleRefreshAllCollections}
            />
          )}

          {currentTab === 'finance' &&
            canAccessTab(currentUser, 'finance') &&
            canViewFinance(currentUser) && (
              <FinanceView
                entries={financeEntries}
                salaries={financeSalaries}
                salaryProfiles={financeSalaryProfiles}
                invoices={financeInvoices}
                fixedExpenses={financeFixedExpenses}
                employees={employees}
                clients={clients}
                projects={projects}
                activityLogs={activityLogs}
                onOpenEmployeeFinance={empId => handleOpenEmployeeFinance(empId, 'finance')}
                onRefresh={handleRefreshAllCollections}
              />
            )}

          {currentTab === 'employee_finance' &&
            canAccessTab(currentUser, 'employee_finance') &&
            canViewFinance(currentUser) && (
              <EmployeeFinanceReportView
                employeeId={selectedEmployeeFinanceId}
                employees={employees}
                companies={companies}
                entries={financeEntries}
                salaries={financeSalaries}
                salaryProfiles={financeSalaryProfiles}
                onSelectEmployee={empId =>
                  navigateToRoute('employee_finance', {
                    mode: 'replace',
                    employeeId: empId,
                    taskId: null,
                  })
                }
                onBack={() =>
                  navigateToRoute(employeeFinanceBackTab, {
                    mode: 'push',
                    taskId: null,
                    employeeId: null,
                  })
                }
                onRefresh={handleRefreshAllCollections}
              />
            )}

          {currentTab === 'join_requests' && canAccessTab(currentUser, 'join_requests') && (
            <JoinRequestsView
              pendingUsers={pendingUsers}
              departments={departments}
              onRefresh={() => handleRefreshAllCollections()}
            />
          )}

          {currentTab === 'calendar' && canAccessTab(currentUser, 'calendar') && (
            <CalendarView tasks={scopedTasks} onSelectTask={handleSelectTask} />
          )}

          {currentTab === 'employees' && canAccessTab(currentUser, 'employees') && (
            <EmployeesView
              employees={scopedEmployees}
              tasks={scopedTasks}
              departments={scopedDepartments}
              onSelectTask={handleSelectTask}
              onOpenEmployeeFinance={
                canViewFinance(currentUser)
                  ? empId => handleOpenEmployeeFinance(empId, 'employees')
                  : undefined
              }
              onRefreshEmployees={handleRefreshAllCollections}
            />
          )}

          {currentTab === 'departments' && canAccessTab(currentUser, 'departments') && (
            <DepartmentsView
              departments={scopedDepartments}
              tasks={scopedTasks}
              employees={scopedEmployees}
              onRefreshDepartments={handleRefreshAllCollections}
              onOpenCreateTask={() => handleOpenCreateTaskWithContext()}
              onSelectTask={handleSelectTask}
              onNavigateToTab={tab => handleSelectTabSafe(tab)}
            />
          )}

          {currentTab === 'reports' && canViewReports(currentUser) && (
            <ReportsView tasks={scopedTasks} employees={scopedEmployees} departments={scopedDepartments} />
          )}

          {currentTab === 'activity' && canViewActivityLogs(currentUser) && (
            <ActivityLogView activityLogs={activityLogs} />
          )}

          {currentTab === 'notifications' && canAccessTab(currentUser, 'notifications') && (
            <NotificationsView
              notifications={notifications}
              tasks={scopedTasks}
              currentUser={currentUser}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onSelectTask={handleSelectTask}
            />
          )}

          {currentTab === 'settings' && canAccessTab(currentUser, 'settings') && (
            <SettingsView onRefreshAllData={handleRefreshAllCollections} />
          )}

          {currentTab === 'profile' && canAccessTab(currentUser, 'profile') && <ProfileView />}
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar */}
      <MobileBottomNav
        currentTab={currentTab}
        isMoreOpen={isMobileSidebarOpen}
        unreadNotificationsCount={notifications.filter(n => !n.read).length}
        onSelectTab={handleSelectTabSafe}
        onOpenMore={() => setIsMobileSidebarOpen(true)}
      />

      {/* Create Task Modal */}
      <CreateTaskModal
        isOpen={isCreateModalOpen}
        onClose={() => {
          setIsCreateModalOpen(false);
          setCreateTaskDefaultProjectId(undefined);
          setCreateTaskDefaultClientId(undefined);
        }}
        employees={employees}
        departments={departments}
        projects={projects}
        clients={clients}
        defaultProjectId={createTaskDefaultProjectId}
        defaultClientId={createTaskDefaultClientId}
        onTaskCreated={handleTaskCreated}
      />

      {/* Task Details Modal */}
      <TaskDetailsModal
        isOpen={!!selectedTaskId}
        task={selectedTask}
        employees={employees}
        onClose={handleCloseTaskModal}
        onTaskUpdated={handleTaskUpdated}
        onTaskDeleted={handleTaskDeleted}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <CompanyProvider>
            <LumereAppContent />
          </CompanyProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
