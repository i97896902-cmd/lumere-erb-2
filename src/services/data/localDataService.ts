import { Unsubscribe } from 'firebase/firestore';
import {
  ActivityAction,
  ActivityLog,
  CanonicalRole,
  Client,
  Company,
  Department,
  Equipment,
  EquipmentHistory,
  Notification,
  Project,
  Role,
  Task,
  TaskComment,
  TaskStatus,
  User,
  FinanceEntry,
  FinanceEntryType,
  FinanceEntryStatus,
  FinanceSalary,
  FinanceSalaryProfile,
  FinanceInvoice,
  FinanceInvoiceStatus,
  FinanceSourceType,
  DailyRevenue,
  OperatingExpense,
  FinanceExpense,
  InvoiceRecord,
} from '../../types';
import {
  CORE_COMPANIES,
  DEFAULT_SUBSIDIARY_ID,
  PARENT_COMPANY_ID,
  SUGGESTED_DEPARTMENTS_BY_COMPANY,
} from '../../config/companies';
import {
  canAssignRole,
  canDeleteEmployee,
  getUserCompanyId,
  isPendingStatus,
  isSuperAdmin,
  normalizeRole,
} from '../../utils/rbac';
import { computeInvoiceTotals, computeSalaryNet, roundCurrency } from '../../utils/finance';
import { formatLocalDate, stripUndefined } from '../../utils/sanitize';
import type { StoredReport } from './dataService';
import { N8nService } from '../integrations/n8nService';

const STORAGE_KEY = 'lumere_group_erp_local_store_v1';

export const DEFAULT_DIRECT_ACCESS_USER: User = {
  id: 'lumere-super-admin',
  uid: 'lumere-super-admin',
  companyId: PARENT_COMPANY_ID,
  companyName: 'LUMERE GROUP',
  email: 'yousef555554321@gmail.com',
  displayName: 'إدارة LUMERE GROUP',
  fullName: 'إدارة LUMERE GROUP',
  role: 'SUPER_ADMIN',
  department: 'الإدارة المركزية',
  position: 'مدير المجموعة الأعلى',
  jobTitle: 'مدير المجموعة الأعلى',
  phone: '',
  status: 'active',
  joinedDate: new Date().toISOString().split('T')[0],
  createdAt: new Date().toISOString(),
};

interface LocalStoreState {
  companies: Company[];
  users: User[];
  departments: Department[];
  clients: Client[];
  projects: Project[];
  tasks: Task[];
  commentsByTask: Record<string, TaskComment[]>;
  equipment: Equipment[];
  equipmentHistory: EquipmentHistory[];
  notifications: Notification[];
  activityLogs: ActivityLog[];
  reports: StoredReport[];
  financeEntries: FinanceEntry[];
  financeSalaries: FinanceSalary[];
  financeSalaryProfiles: FinanceSalaryProfile[];
  financeInvoices: FinanceInvoice[];
  financeDailyRevenues: DailyRevenue[];
  financeOperatingExpenses: OperatingExpense[];
  financeExpenses: FinanceExpense[];
  financeInvoiceRecords: InvoiceRecord[];
}

type StoreKey = keyof LocalStoreState;
type Listener = () => void;

const listeners: Record<StoreKey, Set<Listener>> = {
  companies: new Set(),
  users: new Set(),
  departments: new Set(),
  clients: new Set(),
  projects: new Set(),
  tasks: new Set(),
  commentsByTask: new Set(),
  equipment: new Set(),
  equipmentHistory: new Set(),
  notifications: new Set(),
  activityLogs: new Set(),
  reports: new Set(),
  financeEntries: new Set(),
  financeSalaries: new Set(),
  financeSalaryProfiles: new Set(),
  financeInvoices: new Set(),
  financeDailyRevenues: new Set(),
  financeOperatingExpenses: new Set(),
  financeExpenses: new Set(),
  financeInvoiceRecords: new Set(),
};

function buildInitialDepartments(): Department[] {
  const now = new Date().toISOString();
  const list: Department[] = [];
  for (const [companyId, seeds] of Object.entries(SUGGESTED_DEPARTMENTS_BY_COMPANY)) {
    for (const seed of seeds) {
      list.push({
        id: seed.id,
        companyId,
        name: seed.name,
        description: seed.description,
        color: seed.color,
        createdAt: now,
      });
    }
  }
  return list;
}

function createInitialState(): LocalStoreState {
  return {
    companies: [...CORE_COMPANIES],
    users: [DEFAULT_DIRECT_ACCESS_USER],
    departments: buildInitialDepartments(),
    clients: [],
    projects: [],
    tasks: [],
    commentsByTask: {},
    equipment: [],
    equipmentHistory: [],
    notifications: [],
    activityLogs: [],
    reports: [],
    financeEntries: [],
    financeSalaries: [],
    financeSalaryProfiles: [],
    financeInvoices: [],
    financeDailyRevenues: [],
    financeOperatingExpenses: [],
    financeExpenses: [],
    financeInvoiceRecords: [],
  };
}

let cachedState: LocalStoreState | null = null;

function readState(): LocalStoreState {
  if (cachedState) return cachedState;
  const fallback = createInitialState();
  if (typeof window === 'undefined' || !window.localStorage) {
    cachedState = fallback;
    return cachedState;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cachedState = fallback;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedState));
      return cachedState;
    }
    const parsed = JSON.parse(raw) as Partial<LocalStoreState>;
    cachedState = {
      companies: Array.isArray(parsed.companies) && parsed.companies.length > 0 ? parsed.companies : fallback.companies,
      users: Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : fallback.users,
      departments: Array.isArray(parsed.departments) ? parsed.departments : fallback.departments,
      clients: Array.isArray(parsed.clients) ? parsed.clients : [],
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      commentsByTask: parsed.commentsByTask && typeof parsed.commentsByTask === 'object' ? parsed.commentsByTask : {},
      equipment: Array.isArray(parsed.equipment) ? parsed.equipment : [],
      equipmentHistory: Array.isArray(parsed.equipmentHistory) ? parsed.equipmentHistory : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [],
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      financeEntries: Array.isArray(parsed.financeEntries) ? parsed.financeEntries : [],
      financeSalaries: Array.isArray(parsed.financeSalaries) ? parsed.financeSalaries : [],
      financeSalaryProfiles: Array.isArray(parsed.financeSalaryProfiles) ? parsed.financeSalaryProfiles : [],
      financeInvoices: Array.isArray(parsed.financeInvoices) ? parsed.financeInvoices : [],
      financeDailyRevenues: Array.isArray(parsed.financeDailyRevenues) ? parsed.financeDailyRevenues : [],
      financeOperatingExpenses: Array.isArray(parsed.financeOperatingExpenses) ? parsed.financeOperatingExpenses : [],
      financeExpenses: Array.isArray(parsed.financeExpenses) ? parsed.financeExpenses : [],
      financeInvoiceRecords: Array.isArray(parsed.financeInvoiceRecords) ? parsed.financeInvoiceRecords : [],
    };
    return cachedState;
  } catch {
    cachedState = fallback;
    return cachedState;
  }
}

function persistState(mutatedKeys: StoreKey[]): void {
  if (typeof window !== 'undefined' && window.localStorage && cachedState) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedState));
    } catch {
      // Ignore quota errors
    }
  }
  for (const key of mutatedKeys) {
    listeners[key].forEach(cb => {
      try {
        cb();
      } catch (err) {
        console.error('Local store listener error:', err);
      }
    });
  }
}

function subscribeKey(key: StoreKey, emit: () => void): Unsubscribe {
  listeners[key].add(emit);
  // Emit current state asynchronously on next microtask so React effects settle cleanly
  queueMicrotask(emit);
  return () => {
    listeners[key].delete(emit);
  };
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function filterByCompany<T extends { companyId?: string }>(items: T[], companyId?: string | null): T[] {
  if (!companyId || companyId === PARENT_COMPANY_ID) return [...items];
  return items.filter(item => (item.companyId || DEFAULT_SUBSIDIARY_ID) === companyId);
}

function sortByIsoDesc<T>(items: T[], selector: (item: T) => string | undefined): T[] {
  return [...items].sort(
    (a, b) => new Date(selector(b) || 0).getTime() - new Date(selector(a) || 0).getTime()
  );
}

function resolveDocCompanyId(explicitCompanyId: string | undefined, actor?: User): string {
  if (explicitCompanyId && explicitCompanyId.trim().length > 0 && explicitCompanyId !== PARENT_COMPANY_ID) {
    return explicitCompanyId.trim();
  }
  if (actor) {
    const actorCid = getUserCompanyId(actor);
    if (actorCid !== PARENT_COMPANY_ID) return actorCid;
  }
  return DEFAULT_SUBSIDIARY_ID;
}

function assertSuperAdminActor(actor?: User | null): User {
  if (!actor || !isSuperAdmin(actor)) {
    throw new Error('صلاحية مرفوضة: إدارة الأموال والحسابات متاحة لمدير المجموعة الأعلى فقط.');
  }
  return actor;
}

function resolveFinanceCompanyId(explicitCompanyId: string | undefined, actor: User): string {
  const resolved = resolveDocCompanyId(explicitCompanyId, actor);
  if (!resolved || resolved === PARENT_COMPANY_ID) {
    return DEFAULT_SUBSIDIARY_ID;
  }
  return resolved;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف المرفوع محلياً.'));
    reader.readAsDataURL(file);
  });
}

export const LocalDataService = {
  // ==========================================
  // COMPANIES
  // ==========================================
  async getCompanies(companyId?: string | null): Promise<Company[]> {
    const state = readState();
    if (companyId && companyId !== PARENT_COMPANY_ID) {
      return state.companies.filter(c => c.id === companyId);
    }
    return [...state.companies];
  },

  subscribeCompanies(
    companyId: string | null | undefined,
    callback: (companies: Company[]) => void
  ): Unsubscribe {
    return subscribeKey('companies', () => {
      const state = readState();
      if (companyId && companyId !== PARENT_COMPANY_ID) {
        callback(state.companies.filter(c => c.id === companyId));
      } else {
        callback([...state.companies]);
      }
    });
  },

  async createCompany(
    companyData: Omit<Company, 'id' | 'createdAt' | 'updatedAt'>,
    actor: User,
    seedSuggestedDepartments = false
  ): Promise<Company> {
    const state = readState();
    const now = new Date().toISOString();
    const companyId = companyData.slug.trim().toLowerCase();
    const created: Company = {
      id: companyId,
      ...companyData,
      slug: companyId,
      type: companyData.type || 'subsidiary',
      parentCompanyId: companyData.type === 'parent' ? null : PARENT_COMPANY_ID,
      status: companyData.status || 'active',
      adminIds: companyData.adminIds || [],
      createdAt: now,
      updatedAt: now,
    };

    const existingIdx = state.companies.findIndex(c => c.id === companyId);
    if (existingIdx >= 0) {
      state.companies[existingIdx] = created;
    } else {
      state.companies.push(created);
    }

    const mutated: StoreKey[] = ['companies'];
    if (seedSuggestedDepartments) {
      const seeds = SUGGESTED_DEPARTMENTS_BY_COMPANY[companyId] || [
        {
          id: `${companyId}-operations`,
          name: 'العمليات والإدارة',
          description: 'إدارة العمليات اليومية وتنسيق فرق العمل.',
          color: 'bg-emerald-600',
        },
      ];
      for (const seed of seeds) {
        if (!state.departments.some(d => d.id === seed.id)) {
          state.departments.push({
            id: seed.id,
            companyId,
            name: seed.name,
            description: seed.description,
            color: seed.color,
            createdAt: now,
          });
        }
      }
      mutated.push('departments');
    }

    persistState(mutated);

    await this.logActivity({
      companyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Company Created',
      target: companyData.name,
      targetId: companyId,
      timestamp: now,
      metadata: `تم إنشاء الشركة التابعة ${companyData.name}`,
    });

    return created;
  },

  async updateCompany(
    companyId: string,
    partial: Partial<Company>,
    actor: User,
    action: ActivityAction = 'Company Updated'
  ): Promise<void> {
    const state = readState();
    const now = new Date().toISOString();
    state.companies = state.companies.map(c =>
      c.id === companyId ? { ...c, ...partial, updatedAt: now } : c
    );
    persistState(['companies']);

    await this.logActivity({
      companyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action,
      target: partial.name || companyId,
      targetId: companyId,
      timestamp: now,
      metadata: partial.status ? `تم تحديث حالة الشركة إلى ${partial.status}` : 'تم تحديث بيانات الشركة',
    });
  },

  async assignCompanyAdmin(
    userId: string,
    companyId: string,
    companyName: string | undefined,
    actor: User
  ): Promise<void> {
    const state = readState();
    const now = new Date().toISOString();
    state.users = state.users.map(u =>
      u.id === userId
        ? {
            ...u,
            role: 'COMPANY_ADMIN',
            companyId,
            ...(companyName ? { companyName } : {}),
            status: 'active',
            updatedAt: now,
          }
        : u
    );
    state.companies = state.companies.map(c =>
      c.id === companyId
        ? {
            ...c,
            adminIds: Array.from(new Set([...(c.adminIds || []), userId])),
            updatedAt: now,
          }
        : c
    );
    persistState(['users', 'companies']);

    await this.logActivity({
      companyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Company Admin Assigned',
      target: companyName || companyId,
      targetId: userId,
      timestamp: now,
      metadata: `تم تعيين مدير شركة للشركة ${companyId}`,
    });
  },

  async uploadCompanyLogo(_companyId: string, file: File): Promise<string> {
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('حجم الشعار يتجاوز الحد الأقصى المسموح (5 ميجابايت).');
    }
    if (!file.type.startsWith('image/')) {
      throw new Error('يرجى رفع ملف صورة صالح (PNG, JPG, WebP, SVG).');
    }
    return readFileAsDataUrl(file);
  },

  async uploadTaskAttachment(_companyId: string, _taskId: string, file: File): Promise<string> {
    if (file.size > 15 * 1024 * 1024) {
      throw new Error(`حجم الملف ${file.name} يتجاوز الحد المسموح (15 ميجابايت).`);
    }
    return readFileAsDataUrl(file);
  },

  // ==========================================
  // USERS / EMPLOYEES
  // ==========================================
  async getUsers(companyId?: string | null): Promise<User[]> {
    return filterByCompany(readState().users, companyId);
  },

  async getEmployees(companyId?: string | null): Promise<User[]> {
    return this.getUsers(companyId);
  },

  subscribeEmployees(
    callback: (users: User[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    return subscribeKey('users', () => {
      callback(filterByCompany(readState().users, companyId));
    });
  },

  async getUserById(id: string): Promise<User | null> {
    return readState().users.find(u => u.id === id) || null;
  },

  async createUser(userData: Omit<User, 'id'>, actor: User): Promise<User> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveDocCompanyId(userData.companyId, actor);
    const requestedRole = normalizeRole(userData.role);
    const safeRole: CanonicalRole = canAssignRole(actor, requestedRole) ? requestedRole : 'EMPLOYEE';

    const created: User = {
      id: makeId('usr'),
      ...userData,
      companyId: targetCompanyId,
      role: safeRole,
      createdAt: now,
      updatedAt: now,
    };
    state.users.push(created);
    persistState(['users']);

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Employee Created',
      target: userData.displayName,
      targetId: created.id,
      timestamp: now,
      metadata: `${safeRole} في ${userData.department} (${targetCompanyId})`,
    });

    return created;
  },

  async saveUser(user: User): Promise<void> {
    const state = readState();
    const updated: User = {
      ...user,
      companyId: user.companyId || DEFAULT_SUBSIDIARY_ID,
      updatedAt: new Date().toISOString(),
    };
    const idx = state.users.findIndex(u => u.id === user.id);
    if (idx >= 0) {
      state.users[idx] = { ...state.users[idx], ...updated };
    } else {
      state.users.push(updated);
    }
    persistState(['users']);
  },

  async updateUser(userId: string, partial: Partial<User>, actor?: User): Promise<void> {
    const state = readState();
    const now = new Date().toISOString();
    state.users = state.users.map(u =>
      u.id === userId ? { ...u, ...partial, updatedAt: now } : u
    );
    persistState(['users']);

    if (actor) {
      const companyId = resolveDocCompanyId(partial.companyId, actor);
      await this.logActivity({
        companyId,
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: normalizeRole(actor.role, actor.email),
        action: 'Employee Updated',
        target: partial.displayName || `Employee #${userId.slice(-4)}`,
        targetId: userId,
        timestamp: now,
        metadata: 'تم تحديث بيانات الموظف',
      });
    }
  },

  async deleteUser(
    userId: string,
    actor: User,
    targetUser?: Partial<Pick<User, 'id' | 'uid' | 'email' | 'displayName' | 'companyId'>>
  ): Promise<void> {
    if (!actor || !isSuperAdmin(actor)) {
      throw new Error('صلاحية مرفوضة: حذف الموظفين متاح لمدير المجموعة الأعلى فقط.');
    }
    const state = readState();
    const existing: Partial<Pick<User, 'id' | 'uid' | 'email' | 'displayName' | 'companyId'>> =
      state.users.find(u => u.id === userId) || targetUser || { id: userId };
    if (!canDeleteEmployee(actor, existing)) {
      throw new Error('لا يمكن حذف هذا الحساب.');
    }

    const now = new Date().toISOString();
    state.users = state.users.filter(u => u.id !== userId);
    state.financeSalaryProfiles = state.financeSalaryProfiles.filter(
      p => p.employeeId !== userId && p.id !== userId
    );
    persistState(['users', 'financeSalaryProfiles']);

    await this.logActivity({
      companyId: resolveDocCompanyId(existing.companyId, actor),
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Employee Deleted',
      target: existing.displayName || `Employee #${userId.slice(-4)}`,
      targetId: userId,
      timestamp: now,
      metadata: 'تم حذف حساب الموظف من النظام',
    });
  },

  // ==========================================
  // TASKS
  // ==========================================
  async getTasks(companyId?: string | null): Promise<Task[]> {
    return sortByIsoDesc(filterByCompany(readState().tasks, companyId), t => t.createdAt);
  },

  subscribeTasks(callback: (tasks: Task[]) => void, companyId?: string | null): Unsubscribe {
    return subscribeKey('tasks', () => {
      callback(sortByIsoDesc(filterByCompany(readState().tasks, companyId), t => t.createdAt));
    });
  },

  async getTaskById(taskId: string): Promise<Task | null> {
    return readState().tasks.find(t => t.id === taskId) || null;
  },

  async createTask(
    taskData: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>,
    actor: User
  ): Promise<Task> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveDocCompanyId(taskData.companyId, actor);
    const created: Task = {
      id: makeId('tsk'),
      ...taskData,
      companyId: targetCompanyId,
      createdAt: now,
      updatedAt: now,
    };
    state.tasks.unshift(created);
    persistState(['tasks']);

    await this.createNotification({
      companyId: targetCompanyId,
      userId: taskData.assignedTo,
      title: 'مهمة جديدة مسندة إليك',
      message: `تم إسناد المهمة "${taskData.title}" في قسم ${taskData.department}.`,
      type: 'task_assigned',
      relatedTaskId: created.id,
      read: false,
      createdAt: now,
    });

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Task Created',
      target: taskData.title,
      targetId: created.id,
      timestamp: now,
      metadata: `مسندة إلى ${taskData.assignedToName} (${taskData.priority})`,
    });

    void N8nService.notifyTaskCreated(created);

    return created;
  },

  async updateTask(taskId: string, partial: Partial<Task>, actor: User): Promise<void> {
    const state = readState();
    const now = new Date().toISOString();
    let updatedTask: Task | undefined;
    state.tasks = state.tasks.map(t => {
      if (t.id !== taskId) return t;
      updatedTask = { ...t, ...partial, updatedAt: now };
      return updatedTask;
    });
    persistState(['tasks']);

    await this.logActivity({
      companyId: resolveDocCompanyId(partial.companyId, actor),
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Task Updated',
      target: partial.title || `Task #${taskId.slice(-4)}`,
      targetId: taskId,
      timestamp: now,
      metadata: partial.status ? `تحديث الحالة إلى ${partial.status}` : 'تم تحديث تفاصيل المهمة',
    });

    if (
      updatedTask &&
      (partial.status !== undefined || partial.completionPercentage !== undefined)
    ) {
      void N8nService.notifyTaskStatusUpdated(updatedTask);
    }
  },

  async updateTaskStatus(
    task: Task,
    newStatus: TaskStatus,
    actor: User,
    reviewStatus?: 'none' | 'pending_review' | 'approved' | 'rejected'
  ): Promise<void> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveDocCompanyId(task.companyId, actor);
    const updates: Partial<Task> = {
      status: newStatus,
      updatedAt: now,
      ...(reviewStatus ? { reviewStatus } : {}),
      ...(newStatus === 'Completed' ? { completedAt: now, completionPercentage: 100 } : {}),
    };

    state.tasks = state.tasks.map(t => (t.id === task.id ? { ...t, ...updates } : t));
    persistState(['tasks']);

    if (newStatus === 'Review') {
      await this.createNotification({
        companyId: targetCompanyId,
        userId: task.createdBy,
        title: 'مهمة جاهزة للمراجعة',
        message: `قام ${actor.displayName} بتسليم "${task.title}" للمراجعة.`,
        type: 'task_approved',
        relatedTaskId: task.id,
        read: false,
        createdAt: now,
      });
    } else if (newStatus === 'Completed') {
      await this.createNotification({
        companyId: targetCompanyId,
        userId: task.assignedTo,
        title: 'تم اعتماد وإنجاز المهمة',
        message: `تم اعتماد "${task.title}" كمهمة مكتملة.`,
        type: 'task_approved',
        relatedTaskId: task.id,
        read: false,
        createdAt: now,
      });
    } else if (newStatus === 'Rejected') {
      await this.createNotification({
        companyId: targetCompanyId,
        userId: task.assignedTo,
        title: 'المهمة تحتاج تعديل',
        message: `تمت مراجعة "${task.title}" وتحتاج إلى تعديلات إضافية.`,
        type: 'task_rejected',
        relatedTaskId: task.id,
        read: false,
        createdAt: now,
      });
    }

    let action: 'Task Status Changed' | 'Task Completed' | 'Task Rejected' = 'Task Status Changed';
    if (newStatus === 'Completed') action = 'Task Completed';
    if (newStatus === 'Rejected') action = 'Task Rejected';

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action,
      target: task.title,
      targetId: task.id,
      timestamp: now,
      metadata: `تغيير الحالة من ${task.status} إلى ${newStatus}`,
    });

    void N8nService.notifyTaskStatusUpdated({ ...task, ...updates });
  },

  async deleteTask(
    taskId: string,
    taskTitle: string,
    actor: User,
    companyId?: string
  ): Promise<void> {
    const state = readState();
    state.tasks = state.tasks.filter(t => t.id !== taskId);
    delete state.commentsByTask[taskId];
    persistState(['tasks', 'commentsByTask']);

    await this.logActivity({
      companyId: resolveDocCompanyId(companyId, actor),
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Task Updated',
      target: taskTitle,
      targetId: taskId,
      timestamp: new Date().toISOString(),
      metadata: 'تم حذف المهمة بواسطة الإدارة',
    });
  },

  // ==========================================
  // COMMENTS
  // ==========================================
  async getComments(taskId: string): Promise<TaskComment[]> {
    const list = readState().commentsByTask[taskId] || [];
    return [...list].sort(
      (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
    );
  },

  async addComment(
    taskId: string,
    commentData: Omit<TaskComment, 'id' | 'createdAt'>,
    task: Task
  ): Promise<TaskComment> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = task.companyId || commentData.companyId || DEFAULT_SUBSIDIARY_ID;
    const created: TaskComment = {
      id: makeId('cmt'),
      ...commentData,
      companyId: targetCompanyId,
      createdAt: now,
    };
    state.commentsByTask[taskId] = [...(state.commentsByTask[taskId] || []), created];
    persistState(['commentsByTask']);

    const recipientId = commentData.userId === task.assignedTo ? task.createdBy : task.assignedTo;
    if (recipientId && recipientId !== commentData.userId) {
      await this.createNotification({
        companyId: targetCompanyId,
        userId: recipientId,
        title: `تعليق جديد على "${task.title.slice(0, 30)}"`,
        message: `${commentData.userName}: ${commentData.message.slice(0, 60)}`,
        type: 'comment_added',
        relatedTaskId: taskId,
        read: false,
        createdAt: now,
      });
    }

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: commentData.userId,
      actorName: commentData.userName,
      actorRole: commentData.userRole,
      action: 'Comment Added',
      target: task.title,
      targetId: taskId,
      timestamp: now,
    });

    return created;
  },

  // ==========================================
  // DEPARTMENTS
  // ==========================================
  async getDepartments(companyId?: string | null): Promise<Department[]> {
    return filterByCompany(readState().departments, companyId);
  },

  subscribeDepartments(
    callback: (departments: Department[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    return subscribeKey('departments', () => {
      callback(filterByCompany(readState().departments, companyId));
    });
  },

  async createDepartment(deptData: Omit<Department, 'id'>, actor: User): Promise<Department> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveDocCompanyId(deptData.companyId, actor);
    const created: Department = {
      id: makeId('dept'),
      ...deptData,
      companyId: targetCompanyId,
      createdAt: now,
    };
    state.departments.push(created);
    persistState(['departments']);

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Department Created',
      target: deptData.name,
      targetId: created.id,
      timestamp: now,
    });

    return created;
  },

  async updateDepartment(deptId: string, partial: Partial<Department>, actor: User): Promise<void> {
    const state = readState();
    state.departments = state.departments.map(d => (d.id === deptId ? { ...d, ...partial } : d));
    persistState(['departments']);

    await this.logActivity({
      companyId: resolveDocCompanyId(partial.companyId, actor),
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Department Updated',
      target: partial.name || `Department #${deptId.slice(-4)}`,
      targetId: deptId,
      timestamp: new Date().toISOString(),
    });
  },

  async saveDepartment(dept: Department, actor: User): Promise<void> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveDocCompanyId(dept.companyId, actor);
    const record: Department = {
      ...dept,
      companyId: targetCompanyId,
      createdAt: dept.createdAt || now,
    };
    const idx = state.departments.findIndex(d => d.id === dept.id);
    if (idx >= 0) {
      state.departments[idx] = { ...state.departments[idx], ...record };
    } else {
      state.departments.push(record);
    }
    persistState(['departments']);

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Department Created',
      target: dept.name,
      targetId: dept.id,
      timestamp: now,
    });
  },

  async deleteDepartment(
    deptId: string,
    deptName: string,
    actor: User,
    companyId?: string
  ): Promise<void> {
    const state = readState();
    state.departments = state.departments.filter(d => d.id !== deptId);
    persistState(['departments']);

    await this.logActivity({
      companyId: resolveDocCompanyId(companyId, actor),
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Department Updated',
      target: deptName,
      targetId: deptId,
      timestamp: new Date().toISOString(),
      metadata: 'تم حذف القسم',
    });
  },

  // ==========================================
  // NOTIFICATIONS
  // ==========================================
  async getNotifications(userId: string): Promise<Notification[]> {
    return sortByIsoDesc(
      readState().notifications.filter(n => n.userId === userId),
      n => n.createdAt
    );
  },

  subscribeNotifications(
    userId: string,
    _role: Role,
    callback: (notifs: Notification[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    return subscribeKey('notifications', () => {
      let list = readState().notifications.filter(n => n.userId === userId);
      if (companyId && companyId !== PARENT_COMPANY_ID) {
        list = list.filter(n => !n.companyId || n.companyId === companyId);
      }
      callback(sortByIsoDesc(list, n => n.createdAt));
    });
  },

  async createNotification(
    notif: Omit<Notification, 'id' | 'createdAt'> & { createdAt?: string }
  ): Promise<void> {
    const state = readState();
    state.notifications.unshift({
      id: makeId('ntf'),
      ...notif,
      companyId: notif.companyId || DEFAULT_SUBSIDIARY_ID,
      createdAt: notif.createdAt || new Date().toISOString(),
    });
    persistState(['notifications']);
  },

  async markNotificationAsRead(id: string): Promise<void> {
    const state = readState();
    state.notifications = state.notifications.map(n => (n.id === id ? { ...n, read: true } : n));
    persistState(['notifications']);
  },

  async markAllNotificationsAsRead(userId: string): Promise<void> {
    const state = readState();
    state.notifications = state.notifications.map(n =>
      n.userId === userId ? { ...n, read: true } : n
    );
    persistState(['notifications']);
  },

  // ==========================================
  // ACTIVITY LOGS
  // ==========================================
  async getActivityLogs(companyId?: string | null): Promise<ActivityLog[]> {
    return sortByIsoDesc(filterByCompany(readState().activityLogs, companyId), l => l.timestamp).slice(0, 60);
  },

  subscribeActivityLogs(
    callback: (logs: ActivityLog[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    return subscribeKey('activityLogs', () => {
      callback(
        sortByIsoDesc(filterByCompany(readState().activityLogs, companyId), l => l.timestamp).slice(0, 60)
      );
    });
  },

  async logActivity(log: Omit<ActivityLog, 'id'>): Promise<void> {
    const state = readState();
    state.activityLogs.unshift({
      id: makeId('log'),
      ...log,
      companyId: log.companyId || DEFAULT_SUBSIDIARY_ID,
    });
    persistState(['activityLogs']);
  },

  // ==========================================
  // CLIENTS
  // ==========================================
  async getClients(companyId?: string | null): Promise<Client[]> {
    return sortByIsoDesc(filterByCompany(readState().clients, companyId), c => c.createdAt);
  },

  subscribeClients(callback: (clients: Client[]) => void, companyId?: string | null): Unsubscribe {
    return subscribeKey('clients', () => {
      callback(sortByIsoDesc(filterByCompany(readState().clients, companyId), c => c.createdAt));
    });
  },

  async getClientById(id: string): Promise<Client | null> {
    return readState().clients.find(c => c.id === id) || null;
  },

  async createClient(
    clientData: Omit<Client, 'id' | 'createdAt' | 'updatedAt'>,
    actor: User
  ): Promise<Client> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveDocCompanyId(clientData.companyId, actor);
    const created: Client = {
      id: makeId('cli'),
      ...clientData,
      companyId: targetCompanyId,
      status: clientData.status || 'active',
      createdAt: now,
      updatedAt: now,
    };
    state.clients.unshift(created);
    persistState(['clients']);

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Client Created',
      target: clientData.name,
      targetId: created.id,
      timestamp: now,
      metadata: `نوع العميل: ${clientData.clientType}`,
    });

    return created;
  },

  async updateClient(clientId: string, partial: Partial<Client>, actor?: User): Promise<void> {
    const state = readState();
    const now = new Date().toISOString();
    state.clients = state.clients.map(c =>
      c.id === clientId ? { ...c, ...partial, updatedAt: now } : c
    );
    persistState(['clients']);

    if (actor) {
      await this.logActivity({
        companyId: resolveDocCompanyId(partial.companyId, actor),
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: normalizeRole(actor.role, actor.email),
        action: 'Client Updated',
        target: partial.name || `عميل #${clientId.slice(-4)}`,
        targetId: clientId,
        timestamp: now,
        metadata: 'تم تحديث بيانات العميل',
      });
    }
  },

  async deleteClient(clientId: string, actor?: User, companyId?: string): Promise<void> {
    const state = readState();
    state.clients = state.clients.filter(c => c.id !== clientId);
    persistState(['clients']);

    if (actor) {
      await this.logActivity({
        companyId: resolveDocCompanyId(companyId, actor),
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: normalizeRole(actor.role, actor.email),
        action: 'Client Deleted',
        target: `عميل #${clientId.slice(-4)}`,
        targetId: clientId,
        timestamp: new Date().toISOString(),
      });
    }
  },

  // ==========================================
  // PROJECTS
  // ==========================================
  async getProjects(companyId?: string | null): Promise<Project[]> {
    return sortByIsoDesc(filterByCompany(readState().projects, companyId), p => p.createdAt);
  },

  subscribeProjects(
    callback: (projects: Project[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    return subscribeKey('projects', () => {
      callback(sortByIsoDesc(filterByCompany(readState().projects, companyId), p => p.createdAt));
    });
  },

  async getProjectById(id: string): Promise<Project | null> {
    return readState().projects.find(p => p.id === id) || null;
  },

  async createProject(
    projectData: Omit<Project, 'id' | 'createdAt' | 'updatedAt'>,
    actor: User
  ): Promise<Project> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveDocCompanyId(projectData.companyId, actor);
    const created: Project = {
      id: makeId('prj'),
      ...projectData,
      companyId: targetCompanyId,
      createdAt: now,
      updatedAt: now,
    };
    state.projects.unshift(created);
    persistState(['projects']);

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'Project Created',
      target: projectData.name,
      targetId: created.id,
      timestamp: now,
      metadata: `العميل: ${projectData.clientName}`,
    });

    return created;
  },

  async updateProject(projectId: string, partial: Partial<Project>, actor?: User): Promise<void> {
    const state = readState();
    const now = new Date().toISOString();
    state.projects = state.projects.map(p =>
      p.id === projectId ? { ...p, ...partial, updatedAt: now } : p
    );
    persistState(['projects']);

    if (actor) {
      await this.logActivity({
        companyId: resolveDocCompanyId(partial.companyId, actor),
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: normalizeRole(actor.role, actor.email),
        action: 'Project Updated',
        target: partial.name || `مشروع #${projectId.slice(-4)}`,
        targetId: projectId,
        timestamp: now,
        metadata: 'تم تحديث بيانات المشروع',
      });
    }
  },

  async deleteProject(projectId: string, actor?: User, companyId?: string): Promise<void> {
    const state = readState();
    state.projects = state.projects.filter(p => p.id !== projectId);
    persistState(['projects']);

    if (actor) {
      await this.logActivity({
        companyId: resolveDocCompanyId(companyId, actor),
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: normalizeRole(actor.role, actor.email),
        action: 'Project Deleted',
        target: `مشروع #${projectId.slice(-4)}`,
        targetId: projectId,
        timestamp: new Date().toISOString(),
      });
    }
  },

  // ==========================================
  // EQUIPMENT
  // ==========================================
  async getEquipment(companyId?: string | null): Promise<Equipment[]> {
    return sortByIsoDesc(filterByCompany(readState().equipment, companyId), e => e.createdAt);
  },

  subscribeEquipment(
    callback: (items: Equipment[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    return subscribeKey('equipment', () => {
      callback(sortByIsoDesc(filterByCompany(readState().equipment, companyId), e => e.createdAt));
    });
  },

  async createEquipment(
    equipmentData: Omit<Equipment, 'id' | 'createdAt' | 'updatedAt'>,
    actor: User
  ): Promise<Equipment> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveDocCompanyId(equipmentData.companyId, actor);
    const created: Equipment = {
      id: makeId('eqp'),
      ...equipmentData,
      companyId: targetCompanyId,
      createdAt: now,
      updatedAt: now,
    };
    state.equipment.unshift(created);
    state.equipmentHistory.unshift({
      id: makeId('eqh'),
      companyId: targetCompanyId,
      equipmentId: created.id,
      equipmentName: equipmentData.name,
      action: 'created',
      newStatus: equipmentData.status,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      timestamp: now,
    });
    persistState(['equipment', 'equipmentHistory']);

    return created;
  },

  // ==========================================
  // STORED REPORTS
  // ==========================================
  async saveReport(
    report: Omit<StoredReport, 'id' | 'createdAt'>,
    actor: User
  ): Promise<StoredReport> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveDocCompanyId(report.companyId, actor);
    const created: StoredReport = {
      id: makeId('rpt'),
      ...report,
      companyId: targetCompanyId,
      createdAt: now,
    };
    state.reports.unshift(created);
    persistState(['reports']);
    return created;
  },

  async getReports(companyId?: string | null): Promise<StoredReport[]> {
    return sortByIsoDesc(filterByCompany(readState().reports, companyId), r => r.createdAt).slice(0, 50);
  },

  // ==========================================
  // JOIN REQUESTS / PENDING APPROVALS
  // ==========================================
  async getPendingUsers(companyId?: string | null): Promise<User[]> {
    const all = await this.getUsers(companyId);
    return all.filter(u => isPendingStatus(u.status));
  },

  subscribePendingUsers(
    callback: (users: User[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    return subscribeKey('users', () => {
      callback(filterByCompany(readState().users, companyId).filter(u => isPendingStatus(u.status)));
    });
  },

  async approveUser(
    userId: string,
    assignedRole: Role,
    actor: User,
    companyId?: string
  ): Promise<void> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveDocCompanyId(companyId, actor);
    const requestedRole = normalizeRole(assignedRole);
    const safeRole: CanonicalRole = canAssignRole(actor, requestedRole) ? requestedRole : 'EMPLOYEE';

    state.users = state.users.map(u =>
      u.id === userId
        ? {
            ...u,
            status: 'active',
            role: safeRole,
            companyId: targetCompanyId,
            approvedBy: actor.id,
            approvedByName: actor.displayName,
            approvedAt: now,
            updatedAt: now,
          }
        : u
    );
    persistState(['users']);

    await this.createNotification({
      companyId: targetCompanyId,
      userId,
      title: 'تمت الموافقة على انضمامك إلى المنظومة',
      message: `مرحباً بك في الفريق! تمت الموافقة على حسابك وتم تفعيل صلاحياتك.`,
      type: 'join_approved',
      read: false,
    });

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'User Approved',
      target: `الموظف #${userId.slice(-4)}`,
      targetId: userId,
      timestamp: now,
      metadata: `تم التعيين برتبة: ${safeRole} في الشركة: ${targetCompanyId}`,
    });
  },

  async rejectUser(
    userId: string,
    reason: string,
    actor: User,
    companyId?: string
  ): Promise<void> {
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveDocCompanyId(companyId, actor);

    state.users = state.users.map(u =>
      u.id === userId
        ? {
            ...u,
            status: 'rejected',
            rejectionReason: reason,
            updatedAt: now,
          }
        : u
    );
    persistState(['users']);

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: actor.id,
      actorName: actor.displayName,
      actorRole: normalizeRole(actor.role, actor.email),
      action: 'User Rejected',
      target: `مستخدم #${userId.slice(-4)}`,
      targetId: userId,
      timestamp: now,
      metadata: `السبب: ${reason || 'لم يتم تحديد سبب'}`,
    });
  },

  // ==========================================
  // FINANCE (SUPER_ADMIN ONLY)
  // ==========================================
  async _syncLinkedFinanceEntry(
    params: {
      sourceType: FinanceSourceType;
      sourceId: string;
      companyId: string;
      type: FinanceEntryType;
      category: string;
      title: string;
      amount: number;
      currency: string;
      date: string;
      clientId?: string;
      projectId?: string;
      paymentMethod?: string;
      notes?: string;
    },
    actor: User
  ): Promise<void> {
    const state = readState();
    const now = new Date().toISOString();
    const existing = state.financeEntries.find(
      e => e.sourceType === params.sourceType && e.sourceId === params.sourceId
    );

    if (existing) {
      state.financeEntries = state.financeEntries.map(e =>
        e.id === existing.id
          ? stripUndefined({
              ...e,
              companyId: params.companyId,
              type: params.type,
              category: params.category,
              title: params.title,
              amount: roundCurrency(params.amount),
              currency: params.currency || 'EGP',
              date: params.date,
              status: 'paid' as FinanceEntryStatus,
              clientId: params.clientId,
              projectId: params.projectId,
              paymentMethod: params.paymentMethod,
              notes: params.notes,
              updatedAt: now,
            })
          : e
      );
      persistState(['financeEntries']);
      return;
    }

    const created: FinanceEntry = stripUndefined({
      id: makeId('fent'),
      companyId: params.companyId,
      type: params.type,
      category: params.category,
      title: params.title,
      amount: roundCurrency(params.amount),
      currency: params.currency || 'EGP',
      date: params.date,
      status: 'paid' as FinanceEntryStatus,
      clientId: params.clientId,
      projectId: params.projectId,
      paymentMethod: params.paymentMethod,
      notes: params.notes,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    });
    state.financeEntries.unshift(created);
    persistState(['financeEntries']);
  },

  async _deleteLinkedFinanceEntries(sourceType: FinanceSourceType, sourceId: string): Promise<void> {
    const state = readState();
    const before = state.financeEntries.length;
    state.financeEntries = state.financeEntries.filter(
      e => !(e.sourceType === sourceType && e.sourceId === sourceId)
    );
    if (state.financeEntries.length !== before) {
      persistState(['financeEntries']);
    }
  },

  async getFinanceEntries(companyId?: string | null, actor?: User | null): Promise<FinanceEntry[]> {
    assertSuperAdminActor(actor);
    return sortByIsoDesc(filterByCompany(readState().financeEntries, companyId), e => e.date || e.createdAt);
  },

  subscribeFinanceEntries(
    callback: (entries: FinanceEntry[]) => void,
    companyId?: string | null,
    actor?: User | null
  ): Unsubscribe {
    if (!isSuperAdmin(actor)) {
      callback([]);
      return () => {};
    }
    return subscribeKey('financeEntries', () => {
      callback(
        sortByIsoDesc(filterByCompany(readState().financeEntries, companyId), e => e.date || e.createdAt)
      );
    });
  },

  async createFinanceEntry(
    entryData: Omit<FinanceEntry, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
    actor: User
  ): Promise<FinanceEntry> {
    const safeActor = assertSuperAdminActor(actor);
    const amount = roundCurrency(Number(entryData.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('يجب أن يكون مبلغ الحركة المالية أكبر من صفر.');
    }
    if (!entryData.title?.trim()) {
      throw new Error('عنوان الحركة المالية مطلوب.');
    }

    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveFinanceCompanyId(entryData.companyId, safeActor);
    const created: FinanceEntry = stripUndefined({
      id: makeId('fent'),
      ...entryData,
      companyId: targetCompanyId,
      title: entryData.title.trim(),
      category: (entryData.category || 'أخرى').trim(),
      amount,
      currency: (entryData.currency || 'EGP').trim(),
      date: (entryData.date || formatLocalDate(new Date())).slice(0, 10),
      createdBy: safeActor.id,
      createdAt: now,
      updatedAt: now,
    });
    state.financeEntries.unshift(created);
    persistState(['financeEntries']);

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Finance Entry Created',
      target: 'سجل مالي (مقيد للمدير الأعلى)',
      targetId: created.id,
      timestamp: now,
      metadata: 'عملية مالية مقيدة الصلاحية',
    });

    return created;
  },

  async updateFinanceEntry(
    entryId: string,
    partial: Partial<Omit<FinanceEntry, 'id' | 'createdBy' | 'createdAt'>>,
    actor: User
  ): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    if (partial.amount !== undefined) {
      const nextAmount = roundCurrency(Number(partial.amount));
      if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
        throw new Error('يجب أن يكون مبلغ الحركة المالية أكبر من صفر.');
      }
      partial = { ...partial, amount: nextAmount };
    }

    const state = readState();
    const now = new Date().toISOString();
    const existing = state.financeEntries.find(e => e.id === entryId);
    const { companyId: _ignoredCompanyId, ...safePartial } = partial;

    state.financeEntries = state.financeEntries.map(e =>
      e.id === entryId ? stripUndefined({ ...e, ...safePartial, updatedAt: now }) : e
    );
    persistState(['financeEntries']);

    await this.logActivity({
      companyId: resolveFinanceCompanyId(existing?.companyId || partial.companyId, safeActor),
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Finance Entry Updated',
      target: 'سجل مالي (مقيد للمدير الأعلى)',
      targetId: entryId,
      timestamp: now,
      metadata: 'تحديث عملية مالية مقيدة الصلاحية',
    });
  },

  async deleteFinanceEntry(entryId: string, actor: User, companyId?: string): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const now = new Date().toISOString();
    const existing = state.financeEntries.find(e => e.id === entryId);
    state.financeEntries = state.financeEntries.filter(e => e.id !== entryId);
    persistState(['financeEntries']);

    await this.logActivity({
      companyId: resolveFinanceCompanyId(existing?.companyId || companyId, safeActor),
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Finance Entry Deleted',
      target: 'سجل مالي (مقيد للمدير الأعلى)',
      targetId: entryId,
      timestamp: now,
      metadata: 'حذف عملية مالية مقيدة الصلاحية',
    });
  },

  async getFinanceSalaries(companyId?: string | null, actor?: User | null): Promise<FinanceSalary[]> {
    assertSuperAdminActor(actor);
    return sortByIsoDesc(filterByCompany(readState().financeSalaries, companyId), s => s.month || s.createdAt);
  },

  subscribeFinanceSalaries(
    callback: (salaries: FinanceSalary[]) => void,
    companyId?: string | null,
    actor?: User | null
  ): Unsubscribe {
    if (!isSuperAdmin(actor)) {
      callback([]);
      return () => {};
    }
    return subscribeKey('financeSalaries', () => {
      callback(
        sortByIsoDesc(filterByCompany(readState().financeSalaries, companyId), s => s.month || s.createdAt)
      );
    });
  },

  async createFinanceSalary(
    salaryData: Omit<FinanceSalary, 'id' | 'netSalary' | 'createdBy' | 'createdAt' | 'updatedAt'> & {
      netSalary?: number;
    },
    actor: User,
    options?: { syncFinanceEntry?: boolean }
  ): Promise<FinanceSalary> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveFinanceCompanyId(salaryData.companyId, safeActor);
    const baseSalary = roundCurrency(Math.max(0, Number(salaryData.baseSalary) || 0));
    const bonus = roundCurrency(Math.max(0, Number(salaryData.bonus) || 0));
    const deductions = roundCurrency(Math.max(0, Number(salaryData.deductions) || 0));
    const netSalary = computeSalaryNet(baseSalary, bonus, deductions);

    const created: FinanceSalary = stripUndefined({
      id: makeId('fsal'),
      companyId: targetCompanyId,
      employeeId: salaryData.employeeId,
      employeeName: salaryData.employeeName,
      month: salaryData.month,
      baseSalary,
      bonus,
      deductions,
      netSalary,
      currency: (salaryData.currency || 'EGP').trim(),
      status: salaryData.status,
      paidAt: salaryData.status === 'paid' ? salaryData.paidAt || formatLocalDate(new Date()) : salaryData.paidAt,
      notes: salaryData.notes,
      createdBy: safeActor.id,
      createdAt: now,
      updatedAt: now,
    });

    state.financeSalaries.unshift(created);
    persistState(['financeSalaries']);

    if (options?.syncFinanceEntry && created.status === 'paid' && netSalary > 0) {
      await this._syncLinkedFinanceEntry(
        {
          sourceType: 'salary',
          sourceId: created.id,
          companyId: targetCompanyId,
          type: 'expense',
          category: 'رواتب',
          title: `راتب ${created.employeeName} (${created.month})`,
          amount: netSalary,
          currency: created.currency,
          date: (created.paidAt || formatLocalDate(new Date())).slice(0, 10),
          paymentMethod: 'تحويل بنكي',
          notes: created.notes,
        },
        safeActor
      );
    }

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: created.status === 'paid' ? 'Salary Paid' : 'Salary Created',
      target: 'سجل رواتب (مقيد للمدير الأعلى)',
      targetId: created.id,
      timestamp: now,
      metadata: 'عملية رواتب مقيدة الصلاحية',
    });

    return created;
  },

  async updateFinanceSalary(
    salaryId: string,
    partial: Partial<Omit<FinanceSalary, 'id' | 'createdBy' | 'createdAt'>>,
    actor: User,
    options?: { syncFinanceEntry?: boolean }
  ): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const now = new Date().toISOString();
    const existing = state.financeSalaries.find(s => s.id === salaryId);
    const baseSalary = roundCurrency(Math.max(0, Number(partial.baseSalary ?? existing?.baseSalary ?? 0)));
    const bonus = roundCurrency(Math.max(0, Number(partial.bonus ?? existing?.bonus ?? 0)));
    const deductions = roundCurrency(Math.max(0, Number(partial.deductions ?? existing?.deductions ?? 0)));
    const netSalary = computeSalaryNet(baseSalary, bonus, deductions);
    const nextStatus = partial.status ?? existing?.status ?? 'pending';
    const nextPaidAt =
      nextStatus === 'paid' ? partial.paidAt || existing?.paidAt || formatLocalDate(new Date()) : undefined;

    const { companyId: _ignoredCompanyId, ...safePartial } = partial;
    state.financeSalaries = state.financeSalaries.map(s =>
      s.id === salaryId
        ? stripUndefined({
            ...s,
            ...safePartial,
            baseSalary,
            bonus,
            deductions,
            netSalary,
            status: nextStatus,
            paidAt: nextPaidAt,
            updatedAt: now,
          })
        : s
    );
    persistState(['financeSalaries']);

    const targetCompanyId = resolveFinanceCompanyId(existing?.companyId || partial.companyId, safeActor);

    if (options?.syncFinanceEntry) {
      if (nextStatus === 'paid' && netSalary > 0) {
        await this._syncLinkedFinanceEntry(
          {
            sourceType: 'salary',
            sourceId: salaryId,
            companyId: targetCompanyId,
            type: 'expense',
            category: 'رواتب',
            title: `راتب ${partial.employeeName || existing?.employeeName || ''} (${partial.month || existing?.month || ''})`,
            amount: netSalary,
            currency: partial.currency || existing?.currency || 'EGP',
            date: (nextPaidAt || formatLocalDate(new Date())).slice(0, 10),
            paymentMethod: 'تحويل بنكي',
            notes: partial.notes ?? existing?.notes,
          },
          safeActor
        );
      } else if (nextStatus === 'pending') {
        await this._deleteLinkedFinanceEntries('salary', salaryId);
      }
    }

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: nextStatus === 'paid' ? 'Salary Paid' : 'Salary Updated',
      target: 'سجل رواتب (مقيد للمدير الأعلى)',
      targetId: salaryId,
      timestamp: now,
      metadata: 'تحديث رواتب مقيد الصلاحية',
    });
  },

  async deleteFinanceSalary(salaryId: string, actor: User, companyId?: string): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const now = new Date().toISOString();
    const existing = state.financeSalaries.find(s => s.id === salaryId);
    state.financeSalaries = state.financeSalaries.filter(s => s.id !== salaryId);
    persistState(['financeSalaries']);
    await this._deleteLinkedFinanceEntries('salary', salaryId);

    await this.logActivity({
      companyId: resolveFinanceCompanyId(existing?.companyId || companyId, safeActor),
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Salary Deleted',
      target: 'سجل رواتب (مقيد للمدير الأعلى)',
      targetId: salaryId,
      timestamp: now,
      metadata: 'حذف سجل رواتب مقيد الصلاحية',
    });
  },

  async getFinanceSalaryProfiles(
    companyId?: string | null,
    actor?: User | null
  ): Promise<FinanceSalaryProfile[]> {
    assertSuperAdminActor(actor);
    return sortByIsoDesc(
      filterByCompany(readState().financeSalaryProfiles, companyId),
      p => p.updatedAt || p.createdAt
    );
  },

  subscribeFinanceSalaryProfiles(
    callback: (profiles: FinanceSalaryProfile[]) => void,
    companyId?: string | null,
    actor?: User | null
  ): Unsubscribe {
    if (!isSuperAdmin(actor)) {
      callback([]);
      return () => {};
    }
    return subscribeKey('financeSalaryProfiles', () => {
      callback(
        sortByIsoDesc(
          filterByCompany(readState().financeSalaryProfiles, companyId),
          p => p.updatedAt || p.createdAt
        )
      );
    });
  },

  async upsertFinanceSalaryProfile(
    profileData: Omit<FinanceSalaryProfile, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
    actor: User,
    options?: { syncPendingSalaries?: boolean }
  ): Promise<FinanceSalaryProfile> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveFinanceCompanyId(profileData.companyId, safeActor);
    const baseSalary = roundCurrency(Math.max(0, Number(profileData.baseSalary) || 0));
    const currency = (profileData.currency || 'EGP').trim() || 'EGP';

    const existing = state.financeSalaryProfiles.find(
      p => p.id === profileData.employeeId || p.employeeId === profileData.employeeId
    );
    const nextProfile: FinanceSalaryProfile = stripUndefined({
      id: profileData.employeeId,
      companyId: targetCompanyId,
      employeeId: profileData.employeeId,
      employeeName: profileData.employeeName,
      baseSalary,
      currency,
      notes: profileData.notes,
      createdBy: existing?.createdBy || safeActor.id,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    });

    if (existing) {
      state.financeSalaryProfiles = state.financeSalaryProfiles.map(p =>
        p.id === existing.id ? nextProfile : p
      );
    } else {
      state.financeSalaryProfiles.unshift(nextProfile);
    }

    if (options?.syncPendingSalaries) {
      state.financeSalaries = state.financeSalaries.map(s => {
        if (s.employeeId !== profileData.employeeId || s.status !== 'pending') return s;
        return {
          ...s,
          baseSalary,
          currency,
          netSalary: computeSalaryNet(baseSalary, Number(s.bonus) || 0, Number(s.deductions) || 0),
          updatedAt: now,
        };
      });
      persistState(['financeSalaryProfiles', 'financeSalaries']);
    } else {
      persistState(['financeSalaryProfiles']);
    }

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Salary Profile Updated',
      target: 'راتب ثابت لموظف (مقيد للمدير الأعلى)',
      targetId: profileData.employeeId,
      timestamp: now,
      metadata: 'تحديث الراتب الثابت لموظف مقيد الصلاحية',
    });

    return nextProfile;
  },

  async deleteFinanceSalaryProfile(
    profileId: string,
    actor: User,
    companyId?: string
  ): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const now = new Date().toISOString();
    const existing = state.financeSalaryProfiles.find(
      p => p.id === profileId || p.employeeId === profileId
    );
    state.financeSalaryProfiles = state.financeSalaryProfiles.filter(
      p => p.id !== profileId && p.employeeId !== profileId
    );
    persistState(['financeSalaryProfiles']);

    await this.logActivity({
      companyId: resolveFinanceCompanyId(existing?.companyId || companyId, safeActor),
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Salary Profile Updated',
      target: 'راتب ثابت لموظف (مقيد للمدير الأعلى)',
      targetId: profileId,
      timestamp: now,
      metadata: 'حذف إعداد الراتب الثابت لموظف',
    });
  },

  async getFinanceInvoices(companyId?: string | null, actor?: User | null): Promise<FinanceInvoice[]> {
    assertSuperAdminActor(actor);
    return sortByIsoDesc(filterByCompany(readState().financeInvoices, companyId), inv => inv.issueDate || inv.createdAt);
  },

  subscribeFinanceInvoices(
    callback: (invoices: FinanceInvoice[]) => void,
    companyId?: string | null,
    actor?: User | null
  ): Unsubscribe {
    if (!isSuperAdmin(actor)) {
      callback([]);
      return () => {};
    }
    return subscribeKey('financeInvoices', () => {
      callback(
        sortByIsoDesc(filterByCompany(readState().financeInvoices, companyId), inv => inv.issueDate || inv.createdAt)
      );
    });
  },

  async createFinanceInvoice(
    invoiceData: Omit<
      FinanceInvoice,
      'id' | 'subtotal' | 'total' | 'createdBy' | 'createdAt' | 'updatedAt'
    > & { subtotal?: number; total?: number },
    actor: User,
    options?: { syncFinanceEntry?: boolean }
  ): Promise<FinanceInvoice> {
    const safeActor = assertSuperAdminActor(actor);
    if (!Array.isArray(invoiceData.items) || invoiceData.items.length === 0) {
      throw new Error('يجب إضافة بند واحد على الأقل في الفاتورة.');
    }
    if (!invoiceData.invoiceNumber?.trim()) {
      throw new Error('رقم الفاتورة مطلوب.');
    }

    const state = readState();
    const now = new Date().toISOString();
    const targetCompanyId = resolveFinanceCompanyId(invoiceData.companyId, safeActor);
    const taxPercent = Math.min(100, Math.max(0, Number(invoiceData.taxPercent) || 0));
    const { subtotal, total } = computeInvoiceTotals(invoiceData.items, taxPercent);
    const amountPaid = roundCurrency(Math.min(total, Math.max(0, Number(invoiceData.amountPaid) || 0)));
    const nextStatus: FinanceInvoiceStatus =
      invoiceData.status === 'cancelled'
        ? 'cancelled'
        : total > 0 && amountPaid >= total
          ? 'paid'
          : amountPaid > 0 && invoiceData.status !== 'draft'
            ? 'partial'
            : invoiceData.status;

    const created: FinanceInvoice = stripUndefined({
      id: makeId('finv'),
      companyId: targetCompanyId,
      direction: invoiceData.direction || 'issued',
      invoiceNumber: invoiceData.invoiceNumber.trim(),
      clientId: invoiceData.clientId || '',
      clientName: invoiceData.clientName,
      projectId: invoiceData.projectId,
      issueDate: (invoiceData.issueDate || formatLocalDate(new Date())).slice(0, 10),
      dueDate: (invoiceData.dueDate || formatLocalDate(new Date())).slice(0, 10),
      items: invoiceData.items,
      subtotal,
      taxPercent,
      total,
      amountPaid,
      currency: (invoiceData.currency || 'EGP').trim(),
      status: nextStatus,
      notes: invoiceData.notes,
      createdBy: safeActor.id,
      createdAt: now,
      updatedAt: now,
    });

    state.financeInvoices.unshift(created);
    persistState(['financeInvoices']);

    if (options?.syncFinanceEntry && amountPaid > 0 && nextStatus !== 'cancelled') {
      const isReceived = created.direction === 'received';
      await this._syncLinkedFinanceEntry(
        {
          sourceType: 'invoice',
          sourceId: created.id,
          companyId: targetCompanyId,
          type: isReceived ? 'expense' : 'income',
          category: isReceived ? 'فواتير واردة' : 'عملاء',
          title: `${isReceived ? 'سداد فاتورة واردة' : 'تحصيل فاتورة'} ${created.invoiceNumber} — ${created.clientName}`,
          amount: amountPaid,
          currency: created.currency,
          date: formatLocalDate(new Date()),
          clientId: created.clientId || undefined,
          projectId: created.projectId,
          paymentMethod: 'تحويل بنكي',
          notes: created.notes,
        },
        safeActor
      );
    }

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Invoice Created',
      target: 'فاتورة مالية (مقيدة للمدير الأعلى)',
      targetId: created.id,
      timestamp: now,
      metadata: 'إنشاء فاتورة مقيدة الصلاحية',
    });

    return created;
  },

  async updateFinanceInvoice(
    invoiceId: string,
    partial: Partial<Omit<FinanceInvoice, 'id' | 'createdBy' | 'createdAt'>>,
    actor: User,
    options?: { syncFinanceEntry?: boolean }
  ): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const now = new Date().toISOString();
    const existing = state.financeInvoices.find(inv => inv.id === invoiceId);
    const items = partial.items ?? existing?.items ?? [];
    const taxPercent = Math.min(100, Math.max(0, Number(partial.taxPercent ?? existing?.taxPercent ?? 0)));
    const { subtotal, total } = computeInvoiceTotals(items, taxPercent);
    const amountPaid = roundCurrency(Math.min(total, Math.max(0, Number(partial.amountPaid ?? existing?.amountPaid ?? 0))));
    const rawStatus: FinanceInvoiceStatus = partial.status ?? existing?.status ?? 'sent';
    const nextStatus: FinanceInvoiceStatus =
      rawStatus === 'cancelled'
        ? 'cancelled'
        : total > 0 && amountPaid >= total
          ? 'paid'
          : amountPaid > 0 && rawStatus !== 'draft'
            ? 'partial'
            : rawStatus;

    const { companyId: _ignoredCompanyId, ...safePartial } = partial;
    state.financeInvoices = state.financeInvoices.map(inv =>
      inv.id === invoiceId
        ? stripUndefined({
            ...inv,
            ...safePartial,
            items,
            taxPercent,
            subtotal,
            total,
            amountPaid,
            status: nextStatus,
            updatedAt: now,
          })
        : inv
    );
    persistState(['financeInvoices']);

    const targetCompanyId = resolveFinanceCompanyId(existing?.companyId || partial.companyId, safeActor);

    if (options?.syncFinanceEntry) {
      if (amountPaid > 0 && nextStatus !== 'cancelled') {
        const isReceived = (partial.direction ?? existing?.direction) === 'received';
        await this._syncLinkedFinanceEntry(
          {
            sourceType: 'invoice',
            sourceId: invoiceId,
            companyId: targetCompanyId,
            type: isReceived ? 'expense' : 'income',
            category: isReceived ? 'فواتير واردة' : 'عملاء',
            title: `${isReceived ? 'سداد فاتورة واردة' : 'تحصيل فاتورة'} ${partial.invoiceNumber || existing?.invoiceNumber || ''} — ${partial.clientName || existing?.clientName || ''}`,
            amount: amountPaid,
            currency: partial.currency || existing?.currency || 'EGP',
            date: formatLocalDate(new Date()),
            clientId: (partial.clientId ?? existing?.clientId) || undefined,
            projectId: partial.projectId ?? existing?.projectId,
            paymentMethod: 'تحويل بنكي',
            notes: partial.notes ?? existing?.notes,
          },
          safeActor
        );
      } else if (nextStatus === 'cancelled' || amountPaid === 0) {
        await this._deleteLinkedFinanceEntries('invoice', invoiceId);
      }
    }

    await this.logActivity({
      companyId: targetCompanyId,
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Invoice Updated',
      target: 'فاتورة مالية (مقيدة للمدير الأعلى)',
      targetId: invoiceId,
      timestamp: now,
      metadata: 'تحديث فاتورة مقيدة الصلاحية',
    });
  },

  async deleteFinanceInvoice(invoiceId: string, actor: User, companyId?: string): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const now = new Date().toISOString();
    const existing = state.financeInvoices.find(inv => inv.id === invoiceId);
    state.financeInvoices = state.financeInvoices.filter(inv => inv.id !== invoiceId);
    persistState(['financeInvoices']);
    await this._deleteLinkedFinanceEntries('invoice', invoiceId);

    await this.logActivity({
      companyId: resolveFinanceCompanyId(existing?.companyId || companyId, safeActor),
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Invoice Deleted',
      target: 'فاتورة مالية (مقيد للمدير الأعلى)',
      targetId: invoiceId,
      timestamp: now,
      metadata: 'حذف فاتورة مقيدة الصلاحية',
    });
  },

  // ==========================================
  // FINANCE OVERVIEW (SUPER_ADMIN ONLY)
  // ==========================================
  async getDailyRevenues(companyId?: string | null, month?: string, actor?: User | null): Promise<DailyRevenue[]> {
    assertSuperAdminActor(actor);
    return filterByCompany(readState().financeDailyRevenues, companyId)
      .filter(row => !month || (row.date || '').slice(0, 7) === month)
      .sort((a, b) => b.date.localeCompare(a.date));
  },

  subscribeDailyRevenues(callback: (rows: DailyRevenue[]) => void, companyId?: string | null, month?: string, actor?: User | null): Unsubscribe {
    if (!isSuperAdmin(actor)) {
      callback([]);
      return () => {};
    }
    return subscribeKey('financeDailyRevenues', () => {
      callback(
        filterByCompany(readState().financeDailyRevenues, companyId)
          .filter(row => !month || (row.date || '').slice(0, 7) === month)
          .sort((a, b) => b.date.localeCompare(a.date))
      );
    });
  },

  async createDailyRevenue(data: Omit<DailyRevenue, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, actor: User): Promise<DailyRevenue> {
    const safeActor = assertSuperAdminActor(actor);
    const amount = roundCurrency(Number(data.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('يجب أن يكون مبلغ الإيراد أكبر من صفر.');
    const state = readState();
    const now = new Date().toISOString();
    const row: DailyRevenue = {
      id: makeId('rev'),
      ...data,
      companyId: resolveFinanceCompanyId(data.companyId, safeActor),
      amount,
      currency: 'EGP',
      date: (data.date || formatLocalDate(new Date())).slice(0, 10),
      createdBy: safeActor.id,
      createdAt: now,
      updatedAt: now,
    };
    state.financeDailyRevenues.unshift(row);
    persistState(['financeDailyRevenues']);
    await this.logActivity({
      companyId: row.companyId,
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Finance Entry Created',
      target: 'أضاف إيرادًا يوميًا',
      targetId: row.id,
      timestamp: now,
      metadata: 'إيراد يومي مقيد للمدير الأعلى',
    });
    return row;
  },

  async updateDailyRevenue(id: string, partial: Partial<Pick<DailyRevenue, 'amount' | 'date' | 'note'>>, actor: User): Promise<DailyRevenue> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const existing = state.financeDailyRevenues.find(row => row.id === id);
    if (!existing) throw new Error('الإيراد اليومي غير موجود.');
    const nextAmount = partial.amount !== undefined ? roundCurrency(Number(partial.amount)) : existing.amount;
    if (!Number.isFinite(nextAmount) || nextAmount <= 0) throw new Error('يجب أن يكون مبلغ الإيراد أكبر من صفر.');
    const now = new Date().toISOString();
    const updated: DailyRevenue = {
      ...existing,
      ...partial,
      amount: nextAmount,
      currency: 'EGP',
      date: (partial.date || existing.date).slice(0, 10),
      companyId: existing.companyId,
      updatedAt: now,
    };
    state.financeDailyRevenues = state.financeDailyRevenues.map(row => row.id === id ? updated : row);
    persistState(['financeDailyRevenues']);
    await this.logActivity({
      companyId: resolveFinanceCompanyId(existing.companyId, safeActor),
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Finance Entry Updated',
      target: 'تحديث إيراد يومي',
      targetId: id,
      timestamp: now,
      metadata: 'إيراد يومي مقيد للمدير الأعلى',
    });
    return updated;
  },

  async deleteDailyRevenue(id: string, actor: User, companyId?: string): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const existing = state.financeDailyRevenues.find(row => row.id === id);
    state.financeDailyRevenues = state.financeDailyRevenues.filter(row => row.id !== id);
    persistState(['financeDailyRevenues']);
    if (existing) {
      await this.logActivity({
        companyId: resolveFinanceCompanyId(existing.companyId || companyId, safeActor),
        actorId: safeActor.id,
        actorName: safeActor.displayName,
        actorRole: normalizeRole(safeActor.role, safeActor.email),
        action: 'Finance Entry Deleted',
        target: 'حذف إيراد يومي',
        targetId: id,
        timestamp: new Date().toISOString(),
        metadata: 'حذف إيراد مقيد للمدير الأعلى',
      });
    }
  },

  async getOperatingExpenses(companyId?: string | null, actor?: User | null): Promise<OperatingExpense[]> {
    assertSuperAdminActor(actor);
    return filterByCompany(readState().financeOperatingExpenses, companyId);
  },

  subscribeOperatingExpenses(callback: (rows: OperatingExpense[]) => void, companyId?: string | null, actor?: User | null): Unsubscribe {
    if (!isSuperAdmin(actor)) return () => { callback([]); };
    return subscribeKey('financeOperatingExpenses', () => callback(filterByCompany(readState().financeOperatingExpenses, companyId)));
  },

  async createOperatingExpense(data: Omit<OperatingExpense, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, actor: User): Promise<OperatingExpense> {
    const safeActor = assertSuperAdminActor(actor);
    const amount = roundCurrency(Number(data.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('يجب أن يكون مبلغ مصروف التشغيل أكبر من صفر.');
    const state = readState();
    const now = new Date().toISOString();
    const row: OperatingExpense = {
      id: makeId('opex'),
      ...data,
      companyId: resolveFinanceCompanyId(data.companyId, safeActor),
      amount,
      cadence: 'monthly',
      createdBy: safeActor.id,
      createdAt: now,
      updatedAt: now,
    };
    state.financeOperatingExpenses.unshift(row);
    persistState(['financeOperatingExpenses']);
    return row;
  },

  async updateOperatingExpense(id: string, partial: Partial<OperatingExpense>, actor: User): Promise<OperatingExpense> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const existing = state.financeOperatingExpenses.find(row => row.id === id);
    if (!existing) throw new Error('مصروف التشغيل غير موجود.');
    const updated: OperatingExpense = {
      ...existing,
      ...stripUndefined(partial),
      companyId: existing.companyId,
      updatedAt: new Date().toISOString(),
    };
    state.financeOperatingExpenses = state.financeOperatingExpenses.map(row => row.id === id ? updated : row);
    persistState(['financeOperatingExpenses']);
    return updated;
  },

  async deleteOperatingExpense(id: string, actor: User): Promise<void> {
    assertSuperAdminActor(actor);
    const state = readState();
    state.financeOperatingExpenses = state.financeOperatingExpenses.filter(row => row.id !== id);
    persistState(['financeOperatingExpenses']);
  },

  async getFinanceExpenses(companyId?: string | null, month?: string, actor?: User | null): Promise<FinanceExpense[]> {
    assertSuperAdminActor(actor);
    return filterByCompany(readState().financeExpenses, companyId)
      .filter(row => !month || (row.date || '').slice(0, 7) === month);
  },

  subscribeFinanceExpenses(callback: (rows: FinanceExpense[]) => void, companyId?: string | null, month?: string, actor?: User | null): Unsubscribe {
    if (!isSuperAdmin(actor)) return () => { callback([]); };
    return subscribeKey('financeExpenses', () => {
      callback(filterByCompany(readState().financeExpenses, companyId).filter(row => !month || (row.date || '').slice(0, 7) === month));
    });
  },

  async createFinanceExpense(data: Omit<FinanceExpense, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, actor: User): Promise<FinanceExpense> {
    const safeActor = assertSuperAdminActor(actor);
    const amount = roundCurrency(Number(data.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('يجب أن يكون مبلغ المصروف أكبر من صفر.');
    const state = readState();
    const now = new Date().toISOString();
    const row: FinanceExpense = {
      id: makeId('expense'),
      ...data,
      companyId: resolveFinanceCompanyId(data.companyId, safeActor),
      amount,
      date: data.date || now,
      createdBy: safeActor.id,
      createdAt: now,
      updatedAt: now,
    };
    state.financeExpenses.unshift(row);
    persistState(['financeExpenses']);
    await this.logActivity({
      companyId: row.companyId,
      actorId: safeActor.id,
      actorName: safeActor.displayName,
      actorRole: normalizeRole(safeActor.role, safeActor.email),
      action: 'Finance Entry Created',
      target: 'سجّل مصروفًا',
      targetId: row.id,
      timestamp: now,
      metadata: 'مصروف مقيد للمدير الأعلى',
    });
    return row;
  },

  async updateFinanceExpense(id: string, partial: Partial<FinanceExpense>, actor: User): Promise<FinanceExpense> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const existing = state.financeExpenses.find(row => row.id === id);
    if (!existing) throw new Error('المصروف غير موجود.');
    const updated = { ...existing, ...stripUndefined(partial), companyId: existing.companyId, updatedAt: new Date().toISOString() };
    state.financeExpenses = state.financeExpenses.map(row => row.id === id ? updated : row);
    persistState(['financeExpenses']);
    return updated;
  },

  async deleteFinanceExpense(id: string, actor: User): Promise<void> {
    assertSuperAdminActor(actor);
    const state = readState();
    state.financeExpenses = state.financeExpenses.filter(row => row.id !== id);
    persistState(['financeExpenses']);
  },

  async getInvoiceRecords(companyId?: string | null, actor?: User | null): Promise<InvoiceRecord[]> {
    assertSuperAdminActor(actor);
    return filterByCompany(readState().financeInvoiceRecords, companyId);
  },

  subscribeInvoiceRecords(callback: (rows: InvoiceRecord[]) => void, companyId?: string | null, actor?: User | null): Unsubscribe {
    if (!isSuperAdmin(actor)) return () => { callback([]); };
    return subscribeKey('financeInvoiceRecords', () => callback(filterByCompany(readState().financeInvoiceRecords, companyId)));
  },

  async createInvoiceRecord(data: Omit<InvoiceRecord, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, actor: User): Promise<InvoiceRecord> {
    const safeActor = assertSuperAdminActor(actor);
    const amount = roundCurrency(Number(data.amount));
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('يجب أن يكون مبلغ الفاتورة أكبر من صفر.');
    const state = readState();
    const now = new Date().toISOString();
    const row: InvoiceRecord = {
      id: makeId('inv'),
      ...data,
      companyId: resolveFinanceCompanyId(data.companyId, safeActor),
      amount,
      currency: 'EGP',
      createdBy: safeActor.id,
      createdAt: now,
      updatedAt: now,
    };
    state.financeInvoiceRecords.unshift(row);
    persistState(['financeInvoiceRecords']);
    return row;
  },

  async updateInvoiceRecord(id: string, partial: Partial<InvoiceRecord>, actor: User): Promise<InvoiceRecord> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const existing = state.financeInvoiceRecords.find(row => row.id === id);
    if (!existing) throw new Error('الفاتورة غير موجودة.');
    const updated = { ...existing, ...stripUndefined(partial), companyId: existing.companyId, updatedAt: new Date().toISOString() };
    state.financeInvoiceRecords = state.financeInvoiceRecords.map(row => row.id === id ? updated : row);
    persistState(['financeInvoiceRecords']);
    return updated;
  },

  async deleteInvoiceRecord(id: string, actor: User): Promise<void> {
    assertSuperAdminActor(actor);
    const state = readState();
    state.financeInvoiceRecords = state.financeInvoiceRecords.filter(row => row.id !== id);
    persistState(['financeInvoiceRecords']);
  },

  async setInvoiceState(id: string, stateValue: 'paid' | 'unpaid', actor: User): Promise<InvoiceRecord> {
    const safeActor = assertSuperAdminActor(actor);
    const state = readState();
    const existing = state.financeInvoiceRecords.find(row => row.id === id);
    if (!existing) throw new Error('الفاتورة غير موجودة.');
    const updated: InvoiceRecord = stateValue === 'paid'
      ? {
          ...existing,
          state: stateValue,
          paidAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
      : stripUndefined({
          ...existing,
          state: stateValue,
          updatedAt: new Date().toISOString(),
        }) as unknown as InvoiceRecord;
    if (stateValue === 'unpaid') delete updated.paidAt;
    state.financeInvoiceRecords = state.financeInvoiceRecords.map(row => row.id === id ? updated : row);
    persistState(['financeInvoiceRecords']);
    return updated;
  },
};
