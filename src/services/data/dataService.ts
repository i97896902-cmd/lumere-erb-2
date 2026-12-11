import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  arrayUnion,
  query,
  where,
  limit,
  onSnapshot,
  Unsubscribe,
  deleteField,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { auth, db, storage, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  User,
  Task,
  Department,
  Notification,
  ActivityLog,
  ActivityAction,
  TaskComment,
  TaskStatus,
  Role,
  CanonicalRole,
  Client,
  Project,
  Equipment,
  EquipmentHistory,
  Company,
  FinanceEntry,
  FinanceEntryStatus,
  FinanceEntryType,
  FinanceFixedExpense,
  FinanceSalary,
  FinanceSalaryProfile,
  FinanceInvoice,
  FinanceInvoiceDirection,
  FinanceSourceType,
} from '../../types';
import {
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
import {
  buildFixedExpenseDueDate,
  computeInvoiceTotals,
  computeSalaryNet,
  findExistingGeneratedFixedExpenseEntry,
  getCurrentMonthYM,
  roundCurrency,
} from '../../utils/finance';
import { formatLocalDate, stripUndefined } from '../../utils/sanitize';
import { LocalDataService } from './localDataService';
import { N8nService } from '../integrations/n8nService';

const COMPANIES_COLLECTION = 'companies';
const USERS_COLLECTION = 'users';
const TASKS_COLLECTION = 'tasks';
const DEPARTMENTS_COLLECTION = 'departments';
const NOTIFICATIONS_COLLECTION = 'notifications';
const ACTIVITY_COLLECTION = 'activity_logs';
const CLIENTS_COLLECTION = 'clients';
const PROJECTS_COLLECTION = 'projects';
const EQUIPMENT_COLLECTION = 'equipment';
const EQUIPMENT_HISTORY_COLLECTION = 'equipmentHistory';
const REPORTS_COLLECTION = 'reports';
const FINANCE_ENTRIES_COLLECTION = 'finance_entries';
const FINANCE_SALARIES_COLLECTION = 'finance_salaries';
const FINANCE_SALARY_PROFILES_COLLECTION = 'finance_salary_profiles';
const FINANCE_INVOICES_COLLECTION = 'finance_invoices';
const FINANCE_FIXED_EXPENSES_COLLECTION = 'finance_fixed_expenses';

export interface StoredReport {
  id: string;
  companyId: string;
  title: string;
  period: string;
  generatedBy: string;
  generatedByName: string;
  metrics: Record<string, number | string>;
  createdAt: string;
}

function buildCompanyScopedQuery(collectionName: string, companyId?: string | null, maxDocs?: number) {
  const colRef = collection(db, collectionName);
  const constraints = [];
  if (companyId && companyId !== PARENT_COMPANY_ID) {
    constraints.push(where('companyId', '==', companyId));
  }
  if (maxDocs) {
    constraints.push(limit(maxDocs));
  }
  return constraints.length > 0 ? query(colRef, ...constraints) : colRef;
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

export const FirestoreDataService = {
  // ==========================================
  // COMPANIES
  // ==========================================
  async getCompanies(companyId?: string | null): Promise<Company[]> {
    try {
      if (companyId && companyId !== PARENT_COMPANY_ID) {
        const snap = await getDoc(doc(db, COMPANIES_COLLECTION, companyId));
        return snap.exists() ? [{ id: snap.id, ...snap.data() } as Company] : [];
      }
      const snap = await getDocs(collection(db, COMPANIES_COLLECTION));
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as Company));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, COMPANIES_COLLECTION);
    }
  },

  subscribeCompanies(
    companyId: string | null | undefined,
    callback: (companies: Company[]) => void
  ): Unsubscribe {
    if (!auth.currentUser) return () => {};
    if (companyId && companyId !== PARENT_COMPANY_ID) {
      const refDoc = doc(db, COMPANIES_COLLECTION, companyId);
      return onSnapshot(
        refDoc,
        snap => {
          callback(snap.exists() ? [{ id: snap.id, ...snap.data() } as Company] : []);
        },
        err => {
          if (!auth.currentUser) return;
          console.warn('Company doc listener warning:', err);
          callback([]);
        }
      );
    }

    return onSnapshot(
      collection(db, COMPANIES_COLLECTION),
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Company));
        callback(list);
      },
      err => {
        if (!auth.currentUser) return;
        console.warn('Companies collection listener warning:', err);
        callback([]);
      }
    );
  },

  async createCompany(
    companyData: Omit<Company, 'id' | 'createdAt' | 'updatedAt'>,
    actor: User,
    seedSuggestedDepartments = false
  ): Promise<Company> {
    try {
      const now = new Date().toISOString();
      const companyId = companyData.slug.trim().toLowerCase();
      const payload = stripUndefined({
        ...companyData,
        slug: companyId,
        type: companyData.type || 'subsidiary',
        parentCompanyId: companyData.type === 'parent' ? null : PARENT_COMPANY_ID,
        status: companyData.status || 'active',
        adminIds: companyData.adminIds || [],
        createdAt: now,
        updatedAt: now,
      }) as Omit<Company, 'id'>;

      await setDoc(doc(db, COMPANIES_COLLECTION, companyId), payload);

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
          await setDoc(
            doc(db, DEPARTMENTS_COLLECTION, seed.id),
            {
              companyId,
              name: seed.name,
              description: seed.description,
              color: seed.color,
              createdAt: now,
            },
            { merge: true }
          );
        }
      }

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

      return { id: companyId, ...payload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, COMPANIES_COLLECTION);
    }
  },

  async updateCompany(
    companyId: string,
    partial: Partial<Company>,
    actor: User,
    action: ActivityAction = 'Company Updated'
  ): Promise<void> {
    try {
      const now = new Date().toISOString();
      await setDoc(
        doc(db, COMPANIES_COLLECTION, companyId),
        stripUndefined({
          ...partial,
          updatedAt: now,
        }),
        { merge: true }
      );

      await this.logActivity({
        companyId,
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: normalizeRole(actor.role, actor.email),
        action,
        target: partial.name || companyId,
        targetId: companyId,
        timestamp: now,
        metadata: partial.status ? `حالة الشركة: ${partial.status}` : 'تم تحديث بيانات الشركة',
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${COMPANIES_COLLECTION}/${companyId}`);
    }
  },

  async assignCompanyAdmin(
    userId: string,
    companyId: string,
    companyName: string | undefined,
    actor: User
  ): Promise<void> {
    try {
      const now = new Date().toISOString();
      await updateDoc(doc(db, USERS_COLLECTION, userId), {
        role: 'COMPANY_ADMIN',
        companyId,
        ...(companyName ? { companyName } : {}),
        status: 'active',
        updatedAt: now,
      });

      await setDoc(
        doc(db, COMPANIES_COLLECTION, companyId),
        {
          adminIds: arrayUnion(userId),
          updatedAt: now,
        },
        { merge: true }
      );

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
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${COMPANIES_COLLECTION}/${companyId}`);
    }
  },

  async uploadCompanyLogo(companyId: string, file: File): Promise<string> {
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('حجم الشعار يتجاوز الحد الأقصى المسموح (5 ميجابايت).');
    }
    if (!file.type.startsWith('image/')) {
      throw new Error('يرجى رفع ملف صورة صالح (PNG, JPG, WebP, SVG).');
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageRef = ref(storage, `companies/${companyId}/logos/${Date.now()}-${safeName}`);
    await uploadBytes(storageRef, file, { contentType: file.type });
    return getDownloadURL(storageRef);
  },

  async uploadTaskAttachment(companyId: string, taskId: string, file: File): Promise<string> {
    if (file.size > 15 * 1024 * 1024) {
      throw new Error(`حجم الملف ${file.name} يتجاوز الحد المسموح (15 ميجابايت).`);
    }
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storageRef = ref(
      storage,
      `companies/${companyId}/tasks/${taskId}/${Date.now()}-${safeName}`
    );
    await uploadBytes(storageRef, file, {
      contentType: file.type || 'application/octet-stream',
    });
    return getDownloadURL(storageRef);
  },

  // ==========================================
  // USERS / EMPLOYEES
  // ==========================================
  async getUsers(companyId?: string | null): Promise<User[]> {
    try {
      const q = buildCompanyScopedQuery(USERS_COLLECTION, companyId);
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as User));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, USERS_COLLECTION);
    }
  },

  async getEmployees(companyId?: string | null): Promise<User[]> {
    return this.getUsers(companyId);
  },

  subscribeEmployees(
    callback: (users: User[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    if (!auth.currentUser) return () => {};
    const q = buildCompanyScopedQuery(USERS_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as User));
        callback(list);
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          handleFirestoreError(err, OperationType.LIST, USERS_COLLECTION);
        }
        console.warn('Realtime employees listener fallback:', err);
        this.getEmployees(companyId).then(callback).catch(console.error);
      }
    );
  },

  async getUserById(id: string): Promise<User | null> {
    try {
      const snap = await getDoc(doc(db, USERS_COLLECTION, id));
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as User;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `${USERS_COLLECTION}/${id}`);
    }
  },

  async createUser(userData: Omit<User, 'id'>, actor: User): Promise<User> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveDocCompanyId(userData.companyId, actor);
      const requestedRole = normalizeRole(userData.role);
      const safeRole: CanonicalRole = canAssignRole(actor, requestedRole)
        ? requestedRole
        : 'EMPLOYEE';

      const payload = stripUndefined({
        ...userData,
        companyId: targetCompanyId,
        role: safeRole,
        createdAt: now,
        updatedAt: now,
      }) as Omit<User, 'id'>;
      const docRef = await addDoc(collection(db, USERS_COLLECTION), payload);

      await this.logActivity({
        companyId: targetCompanyId,
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: normalizeRole(actor.role, actor.email),
        action: 'Employee Created',
        target: userData.displayName,
        targetId: docRef.id,
        timestamp: now,
        metadata: `${safeRole} في ${userData.department} (${targetCompanyId})`,
      });

      return { id: docRef.id, ...payload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, USERS_COLLECTION);
    }
  },

  async saveUser(user: User): Promise<void> {
    try {
      await setDoc(
        doc(db, USERS_COLLECTION, user.id),
        stripUndefined({
          ...user,
          companyId: user.companyId || DEFAULT_SUBSIDIARY_ID,
          updatedAt: new Date().toISOString(),
        }),
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${USERS_COLLECTION}/${user.id}`);
    }
  },

  async updateUser(userId: string, partial: Partial<User>, actor?: User): Promise<void> {
    try {
      const now = new Date().toISOString();
      await updateDoc(
        doc(db, USERS_COLLECTION, userId),
        stripUndefined({
          ...partial,
          updatedAt: now,
        })
      );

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
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${USERS_COLLECTION}/${userId}`);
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
    if (!canDeleteEmployee(actor, targetUser || { id: userId })) {
      throw new Error('لا يمكن حذف هذا الحساب.');
    }

    try {
      const now = new Date().toISOString();
      let resolvedTarget: Partial<Pick<User, 'id' | 'uid' | 'email' | 'displayName' | 'companyId'>> | undefined =
        targetUser;
      if (!resolvedTarget) {
        const existingSnap = await getDoc(doc(db, USERS_COLLECTION, userId));
        if (existingSnap.exists()) {
          resolvedTarget = { id: existingSnap.id, ...(existingSnap.data() as Partial<User>) };
          if (!canDeleteEmployee(actor, resolvedTarget)) {
            throw new Error('لا يمكن حذف هذا الحساب.');
          }
        }
      }

      await deleteDoc(doc(db, USERS_COLLECTION, userId));

      try {
        await deleteDoc(doc(db, FINANCE_SALARY_PROFILES_COLLECTION, userId));
      } catch {
        // Non-blocking cleanup if no salary profile exists
      }

      try {
        const companyId = resolveDocCompanyId(resolvedTarget?.companyId, actor);
        await this.logActivity({
          companyId,
          actorId: actor.id,
          actorName: actor.displayName,
          actorRole: normalizeRole(actor.role, actor.email),
          action: 'Employee Deleted',
          target: resolvedTarget?.displayName || `Employee #${userId.slice(-4)}`,
          targetId: userId,
          timestamp: now,
          metadata: 'تم حذف حساب الموظف من النظام',
        });
      } catch (logErr) {
        console.warn('Non-blocking employee delete activity log warning:', logErr);
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('لا يمكن')) throw err;
      handleFirestoreError(err, OperationType.DELETE, `${USERS_COLLECTION}/${userId}`);
    }
  },

  // ==========================================
  // TASKS
  // ==========================================
  async getTasks(companyId?: string | null): Promise<Task[]> {
    try {
      const q = buildCompanyScopedQuery(TASKS_COLLECTION, companyId);
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Task));
      return sortByIsoDesc(list, t => t.createdAt);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, TASKS_COLLECTION);
    }
  },

  subscribeTasks(
    callback: (tasks: Task[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    if (!auth.currentUser) return () => {};
    const q = buildCompanyScopedQuery(TASKS_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Task));
        callback(sortByIsoDesc(list, t => t.createdAt));
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          handleFirestoreError(err, OperationType.LIST, TASKS_COLLECTION);
        }
        console.warn('Realtime task listener fell back to manual fetch:', err);
        this.getTasks(companyId).then(callback).catch(console.error);
      }
    );
  },

  async getTaskById(taskId: string): Promise<Task | null> {
    try {
      const snap = await getDoc(doc(db, TASKS_COLLECTION, taskId));
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as Task;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `${TASKS_COLLECTION}/${taskId}`);
    }
  },

  async createTask(
    taskData: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>,
    actor: User
  ): Promise<Task> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveDocCompanyId(taskData.companyId, actor);
      const cleanPayload = stripUndefined({
        ...taskData,
        companyId: targetCompanyId,
        createdAt: now,
        updatedAt: now,
      });

      const docRef = await addDoc(collection(db, TASKS_COLLECTION), cleanPayload);

      const newTask: Task = {
        id: docRef.id,
        ...taskData,
        companyId: targetCompanyId,
        createdAt: now,
        updatedAt: now,
      };

      try {
        await this.createNotification({
          companyId: targetCompanyId,
          userId: taskData.assignedTo,
          title: 'مهمة جديدة مسندة إليك',
          message: `تم إسناد المهمة "${taskData.title}" في قسم ${taskData.department}.`,
          type: 'task_assigned',
          relatedTaskId: docRef.id,
          read: false,
          createdAt: now,
        });
      } catch (notifErr) {
        console.warn('Non-blocking task assignment notification warning:', notifErr);
      }

      await this.logActivity({
        companyId: targetCompanyId,
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: normalizeRole(actor.role, actor.email),
        action: 'Task Created',
        target: taskData.title,
        targetId: docRef.id,
        timestamp: now,
        metadata: `مسندة إلى ${taskData.assignedToName} (${taskData.priority})`,
      });

      void N8nService.notifyTaskCreated(newTask);

      return newTask;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, TASKS_COLLECTION);
    }
  },

  async updateTask(taskId: string, partial: Partial<Task>, actor: User): Promise<void> {
    try {
      const now = new Date().toISOString();
      await updateDoc(
        doc(db, TASKS_COLLECTION, taskId),
        stripUndefined({
          ...partial,
          updatedAt: now,
        })
      );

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

      if (partial.status !== undefined || partial.completionPercentage !== undefined) {
        void this.getTaskById(taskId)
          .then(latestTask => {
            if (latestTask) {
              return N8nService.notifyTaskStatusUpdated(latestTask);
            }
            return undefined;
          })
          .catch(err => console.warn('Non-blocking n8n updateTask sync warning:', err));
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${TASKS_COLLECTION}/${taskId}`);
    }
  },

  async updateTaskStatus(
    task: Task,
    newStatus: TaskStatus,
    actor: User,
    reviewStatus?: 'none' | 'pending_review' | 'approved' | 'rejected'
  ): Promise<void> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveDocCompanyId(task.companyId, actor);
      const updates: Partial<Task> = {
        status: newStatus,
        updatedAt: now,
      };

      if (reviewStatus) {
        updates.reviewStatus = reviewStatus;
      }

      if (newStatus === 'Completed') {
        updates.completedAt = now;
        updates.completionPercentage = 100;
      }

      await updateDoc(doc(db, TASKS_COLLECTION, task.id), stripUndefined(updates));

      try {
        if (newStatus === 'Review' && task.createdBy) {
          await this.createNotification({
            companyId: targetCompanyId,
            userId: task.createdBy,
            title: 'مهمة جاهزة للمراجعة',
            message: `قام ${actor.displayName} بتسليم "${task.title}" للمراجعة.`,
            type: 'system',
            relatedTaskId: task.id,
            read: false,
            createdAt: now,
          });
        } else if (newStatus === 'Completed' && task.assignedTo) {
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
        } else if (newStatus === 'Rejected' && task.assignedTo) {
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
      } catch (notifErr) {
        console.warn('Non-blocking task status notification warning:', notifErr);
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

      const updatedTask: Task = { ...task, ...updates };
      void N8nService.notifyTaskStatusUpdated(updatedTask);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${TASKS_COLLECTION}/${task.id}`);
    }
  },

  async deleteTask(
    taskId: string,
    taskTitle: string,
    actor: User,
    companyId?: string
  ): Promise<void> {
    try {
      await deleteDoc(doc(db, TASKS_COLLECTION, taskId));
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
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${TASKS_COLLECTION}/${taskId}`);
    }
  },

  // ==========================================
  // COMMENTS
  // ==========================================
  async getComments(taskId: string): Promise<TaskComment[]> {
    try {
      const snap = await getDocs(collection(db, TASKS_COLLECTION, taskId, 'comments'));
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as TaskComment));
      return list.sort(
        (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `${TASKS_COLLECTION}/${taskId}/comments`);
    }
  },

  async addComment(
    taskId: string,
    commentData: Omit<TaskComment, 'id' | 'createdAt'>,
    task: Task
  ): Promise<TaskComment> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = task.companyId || commentData.companyId || DEFAULT_SUBSIDIARY_ID;
      const payload = stripUndefined({
        ...commentData,
        companyId: targetCompanyId,
        createdAt: now,
      });
      const docRef = await addDoc(collection(db, TASKS_COLLECTION, taskId, 'comments'), payload);

      const recipientId = commentData.userId === task.assignedTo ? task.createdBy : task.assignedTo;
      if (recipientId && recipientId !== commentData.userId) {
        try {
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
        } catch (notifErr) {
          console.warn('Non-blocking comment notification warning:', notifErr);
        }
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

      return {
        id: docRef.id,
        ...payload,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `${TASKS_COLLECTION}/${taskId}/comments`);
    }
  },

  // ==========================================
  // DEPARTMENTS
  // ==========================================
  async getDepartments(companyId?: string | null, excludeParent = false): Promise<Department[]> {
    try {
      const q =
        !companyId && excludeParent
          ? query(collection(db, DEPARTMENTS_COLLECTION), where('companyId', '!=', PARENT_COMPANY_ID))
          : buildCompanyScopedQuery(DEPARTMENTS_COLLECTION, companyId);
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as Department));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, DEPARTMENTS_COLLECTION);
    }
  },

  subscribeDepartments(
    callback: (departments: Department[]) => void,
    companyId?: string | null,
    excludeParent = false
  ): Unsubscribe {
    if (!auth.currentUser) return () => {};
    const q =
      !companyId && excludeParent
        ? query(collection(db, DEPARTMENTS_COLLECTION), where('companyId', '!=', PARENT_COMPANY_ID))
        : buildCompanyScopedQuery(DEPARTMENTS_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Department));
        callback(list);
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          handleFirestoreError(err, OperationType.LIST, DEPARTMENTS_COLLECTION);
        }
        console.warn('Realtime departments listener fallback:', err);
        this.getDepartments(companyId, excludeParent).then(callback).catch(console.error);
      }
    );
  },

  async createDepartment(deptData: Omit<Department, 'id'>, actor: User): Promise<Department> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveDocCompanyId(deptData.companyId, actor);
      const payload = stripUndefined({
        ...deptData,
        companyId: targetCompanyId,
        createdAt: now,
      });
      const docRef = await addDoc(collection(db, DEPARTMENTS_COLLECTION), payload);

      await this.logActivity({
        companyId: targetCompanyId,
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: normalizeRole(actor.role, actor.email),
        action: 'Department Created',
        target: deptData.name,
        targetId: docRef.id,
        timestamp: now,
      });

      return { id: docRef.id, ...payload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, DEPARTMENTS_COLLECTION);
    }
  },

  async updateDepartment(deptId: string, partial: Partial<Department>, actor: User): Promise<void> {
    try {
      await updateDoc(doc(db, DEPARTMENTS_COLLECTION, deptId), stripUndefined(partial));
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
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${DEPARTMENTS_COLLECTION}/${deptId}`);
    }
  },

  async saveDepartment(dept: Department, actor: User): Promise<void> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveDocCompanyId(dept.companyId, actor);
      await setDoc(
        doc(db, DEPARTMENTS_COLLECTION, dept.id),
        stripUndefined({
          ...dept,
          companyId: targetCompanyId,
          createdAt: dept.createdAt || now,
        }),
        { merge: true }
      );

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
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${DEPARTMENTS_COLLECTION}/${dept.id}`);
    }
  },

  async deleteDepartment(
    deptId: string,
    deptName: string,
    actor: User,
    companyId?: string
  ): Promise<void> {
    try {
      await deleteDoc(doc(db, DEPARTMENTS_COLLECTION, deptId));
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
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${DEPARTMENTS_COLLECTION}/${deptId}`);
    }
  },

  // ==========================================
  // NOTIFICATIONS
  // ==========================================
  async getNotifications(userId: string): Promise<Notification[]> {
    try {
      const snap = await getDocs(
        query(collection(db, NOTIFICATIONS_COLLECTION), where('userId', '==', userId), limit(30))
      );
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Notification));
      return sortByIsoDesc(list, n => n.createdAt);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, NOTIFICATIONS_COLLECTION);
    }
  },

  subscribeNotifications(
    userId: string,
    _role: Role,
    callback: (notifs: Notification[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    if (!auth.currentUser) return () => {};
    const q = query(
      collection(db, NOTIFICATIONS_COLLECTION),
      where('userId', '==', userId),
      limit(40)
    );
    return onSnapshot(
      q,
      snap => {
        let list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Notification));
        if (companyId && companyId !== PARENT_COMPANY_ID) {
          list = list.filter(n => !n.companyId || n.companyId === companyId);
        }
        callback(sortByIsoDesc(list, n => n.createdAt));
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          handleFirestoreError(err, OperationType.LIST, NOTIFICATIONS_COLLECTION);
        }
        console.warn('Realtime notifications listener fallback:', err);
        this.getNotifications(userId).then(callback).catch(console.error);
      }
    );
  },

  async createNotification(
    notif: Omit<Notification, 'id' | 'createdAt'> & { createdAt?: string }
  ): Promise<void> {
    try {
      await addDoc(
        collection(db, NOTIFICATIONS_COLLECTION),
        stripUndefined({
          ...notif,
          companyId: notif.companyId || DEFAULT_SUBSIDIARY_ID,
          createdAt: notif.createdAt || new Date().toISOString(),
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, NOTIFICATIONS_COLLECTION);
    }
  },

  async markNotificationAsRead(id: string): Promise<void> {
    try {
      await updateDoc(doc(db, NOTIFICATIONS_COLLECTION, id), { read: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${NOTIFICATIONS_COLLECTION}/${id}`);
    }
  },

  async markAllNotificationsAsRead(userId: string): Promise<void> {
    try {
      const snap = await getDocs(
        query(collection(db, NOTIFICATIONS_COLLECTION), where('userId', '==', userId))
      );
      const unreadDocs = snap.docs.filter(d => d.data().read === false);
      for (const d of unreadDocs) {
        await updateDoc(doc(db, NOTIFICATIONS_COLLECTION, d.id), { read: true });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, NOTIFICATIONS_COLLECTION);
    }
  },

  // ==========================================
  // ACTIVITY LOGS
  // ==========================================
  async getActivityLogs(companyId?: string | null): Promise<ActivityLog[]> {
    try {
      const q = buildCompanyScopedQuery(ACTIVITY_COLLECTION, companyId, 60);
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as ActivityLog));
      return sortByIsoDesc(list, l => l.timestamp);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, ACTIVITY_COLLECTION);
    }
  },

  subscribeActivityLogs(
    callback: (logs: ActivityLog[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    if (!auth.currentUser) return () => {};
    const q = buildCompanyScopedQuery(ACTIVITY_COLLECTION, companyId, 60);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as ActivityLog));
        callback(sortByIsoDesc(list, l => l.timestamp));
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          handleFirestoreError(err, OperationType.LIST, ACTIVITY_COLLECTION);
        }
        console.warn('Realtime activity logs listener fallback:', err);
        this.getActivityLogs(companyId).then(callback).catch(console.error);
      }
    );
  },

  async logActivity(log: Omit<ActivityLog, 'id'>): Promise<void> {
    try {
      await addDoc(
        collection(db, ACTIVITY_COLLECTION),
        stripUndefined({
          ...log,
          companyId: log.companyId || DEFAULT_SUBSIDIARY_ID,
        })
      );
    } catch (err) {
      console.warn('Non-blocking activity log write failed:', err);
    }
  },

  // ==========================================
  // CLIENTS
  // ==========================================
  async getClients(companyId?: string | null): Promise<Client[]> {
    try {
      const q = buildCompanyScopedQuery(CLIENTS_COLLECTION, companyId);
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Client));
      return sortByIsoDesc(list, c => c.createdAt);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, CLIENTS_COLLECTION);
    }
  },

  subscribeClients(
    callback: (clients: Client[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    if (!auth.currentUser) return () => {};
    const q = buildCompanyScopedQuery(CLIENTS_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Client));
        callback(sortByIsoDesc(list, c => c.createdAt));
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          handleFirestoreError(err, OperationType.LIST, CLIENTS_COLLECTION);
        }
        console.warn('Realtime clients listener fallback:', err);
        this.getClients(companyId).then(callback).catch(console.error);
      }
    );
  },

  async getClientById(id: string): Promise<Client | null> {
    try {
      const snap = await getDoc(doc(db, CLIENTS_COLLECTION, id));
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as Client;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `${CLIENTS_COLLECTION}/${id}`);
    }
  },

  async createClient(
    clientData: Omit<Client, 'id' | 'createdAt' | 'updatedAt'>,
    actor: User
  ): Promise<Client> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveDocCompanyId(clientData.companyId, actor);
      const payload = stripUndefined({
        ...clientData,
        companyId: targetCompanyId,
        status: clientData.status || 'active',
        createdAt: now,
        updatedAt: now,
      });
      const docRef = await addDoc(collection(db, CLIENTS_COLLECTION), payload);

      await this.logActivity({
        companyId: targetCompanyId,
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: normalizeRole(actor.role, actor.email),
        action: 'Client Created',
        target: clientData.name,
        targetId: docRef.id,
        timestamp: now,
        metadata: `نوع العميل: ${clientData.clientType}`,
      });

      return { id: docRef.id, ...payload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, CLIENTS_COLLECTION);
    }
  },

  async updateClient(clientId: string, partial: Partial<Client>, actor?: User): Promise<void> {
    try {
      const now = new Date().toISOString();
      await updateDoc(
        doc(db, CLIENTS_COLLECTION, clientId),
        stripUndefined({
          ...partial,
          updatedAt: now,
        })
      );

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
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${CLIENTS_COLLECTION}/${clientId}`);
    }
  },

  async deleteClient(clientId: string, actor?: User, companyId?: string): Promise<void> {
    try {
      await deleteDoc(doc(db, CLIENTS_COLLECTION, clientId));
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
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${CLIENTS_COLLECTION}/${clientId}`);
    }
  },

  // ==========================================
  // PROJECTS
  // ==========================================
  async getProjects(companyId?: string | null): Promise<Project[]> {
    try {
      const q = buildCompanyScopedQuery(PROJECTS_COLLECTION, companyId);
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Project));
      return sortByIsoDesc(list, p => p.createdAt);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, PROJECTS_COLLECTION);
    }
  },

  subscribeProjects(
    callback: (projects: Project[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    if (!auth.currentUser) return () => {};
    const q = buildCompanyScopedQuery(PROJECTS_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Project));
        callback(sortByIsoDesc(list, p => p.createdAt));
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          handleFirestoreError(err, OperationType.LIST, PROJECTS_COLLECTION);
        }
        console.warn('Realtime projects listener fallback:', err);
        this.getProjects(companyId).then(callback).catch(console.error);
      }
    );
  },

  async getProjectById(id: string): Promise<Project | null> {
    try {
      const snap = await getDoc(doc(db, PROJECTS_COLLECTION, id));
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() } as Project;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `${PROJECTS_COLLECTION}/${id}`);
    }
  },

  async createProject(
    projectData: Omit<Project, 'id' | 'createdAt' | 'updatedAt'>,
    actor: User
  ): Promise<Project> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveDocCompanyId(projectData.companyId, actor);
      const payload = stripUndefined({
        ...projectData,
        companyId: targetCompanyId,
        createdAt: now,
        updatedAt: now,
      });
      const docRef = await addDoc(collection(db, PROJECTS_COLLECTION), payload);

      await this.logActivity({
        companyId: targetCompanyId,
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: normalizeRole(actor.role, actor.email),
        action: 'Project Created',
        target: projectData.name,
        targetId: docRef.id,
        timestamp: now,
        metadata: `العميل: ${projectData.clientName}`,
      });

      return { id: docRef.id, ...payload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, PROJECTS_COLLECTION);
    }
  },

  async updateProject(projectId: string, partial: Partial<Project>, actor?: User): Promise<void> {
    try {
      const now = new Date().toISOString();
      await updateDoc(
        doc(db, PROJECTS_COLLECTION, projectId),
        stripUndefined({
          ...partial,
          updatedAt: now,
        })
      );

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
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${PROJECTS_COLLECTION}/${projectId}`);
    }
  },

  async deleteProject(projectId: string, actor?: User, companyId?: string): Promise<void> {
    try {
      await deleteDoc(doc(db, PROJECTS_COLLECTION, projectId));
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
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${PROJECTS_COLLECTION}/${projectId}`);
    }
  },

  // ==========================================
  // EQUIPMENT & EQUIPMENT HISTORY (Company-Scoped)
  // ==========================================
  async getEquipment(companyId?: string | null): Promise<Equipment[]> {
    try {
      const q = buildCompanyScopedQuery(EQUIPMENT_COLLECTION, companyId);
      const snap = await getDocs(q);
      return snap.docs.map(d => ({ id: d.id, ...d.data() } as Equipment));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, EQUIPMENT_COLLECTION);
    }
  },

  subscribeEquipment(
    callback: (items: Equipment[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    if (!auth.currentUser) return () => {};
    const q = buildCompanyScopedQuery(EQUIPMENT_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as Equipment));
        callback(sortByIsoDesc(list, e => e.createdAt));
      },
      err => {
        if (!auth.currentUser) return;
        console.warn('Equipment listener warning:', err);
        callback([]);
      }
    );
  },

  async createEquipment(
    equipmentData: Omit<Equipment, 'id' | 'createdAt' | 'updatedAt'>,
    actor: User
  ): Promise<Equipment> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveDocCompanyId(equipmentData.companyId, actor);
      const payload = stripUndefined({
        ...equipmentData,
        companyId: targetCompanyId,
        createdAt: now,
        updatedAt: now,
      });
      const docRef = await addDoc(collection(db, EQUIPMENT_COLLECTION), payload);

      try {
        await addDoc(
          collection(db, EQUIPMENT_HISTORY_COLLECTION),
          stripUndefined({
            companyId: targetCompanyId,
            equipmentId: docRef.id,
            equipmentName: equipmentData.name,
            action: 'created',
            newStatus: equipmentData.status,
            actorId: actor.id,
            actorName: actor.displayName,
            actorRole: normalizeRole(actor.role, actor.email),
            timestamp: now,
          } satisfies Omit<EquipmentHistory, 'id'>)
        );
      } catch (historyErr) {
        console.warn('Non-blocking equipment history write failed:', historyErr);
      }

      return { id: docRef.id, ...payload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, EQUIPMENT_COLLECTION);
    }
  },

  // ==========================================
  // STORED REPORTS (Company-Scoped)
  // ==========================================
  async saveReport(
    report: Omit<StoredReport, 'id' | 'createdAt'>,
    actor: User
  ): Promise<StoredReport> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveDocCompanyId(report.companyId, actor);
      const payload = stripUndefined({
        ...report,
        companyId: targetCompanyId,
        createdAt: now,
      });
      const docRef = await addDoc(collection(db, REPORTS_COLLECTION), payload);
      return { id: docRef.id, ...payload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, REPORTS_COLLECTION);
    }
  },

  async getReports(companyId?: string | null): Promise<StoredReport[]> {
    try {
      const q = buildCompanyScopedQuery(REPORTS_COLLECTION, companyId, 50);
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as StoredReport));
      return sortByIsoDesc(list, r => r.createdAt);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, REPORTS_COLLECTION);
    }
  },

  // ==========================================
  // JOIN REQUESTS / PENDING APPROVALS
  // ==========================================
  async getPendingUsers(companyId?: string | null): Promise<User[]> {
    try {
      const allUsers = await this.getUsers(companyId);
      return allUsers.filter(u => isPendingStatus(u.status));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, USERS_COLLECTION);
    }
  },

  subscribePendingUsers(
    callback: (users: User[]) => void,
    companyId?: string | null
  ): Unsubscribe {
    if (!auth.currentUser) return () => {};
    const q = buildCompanyScopedQuery(USERS_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as User));
        callback(list.filter(u => isPendingStatus(u.status)));
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          handleFirestoreError(err, OperationType.LIST, USERS_COLLECTION);
        }
        console.warn('Pending users listener error:', err);
        this.getPendingUsers(companyId).then(callback).catch(console.error);
      }
    );
  },

  async approveUser(
    userId: string,
    assignedRole: Role,
    actor: User,
    companyId?: string
  ): Promise<void> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveDocCompanyId(companyId, actor);
      const requestedRole = normalizeRole(assignedRole);
      const safeRole: CanonicalRole = canAssignRole(actor, requestedRole)
        ? requestedRole
        : 'EMPLOYEE';

      await updateDoc(doc(db, USERS_COLLECTION, userId), {
        status: 'active',
        role: safeRole,
        companyId: targetCompanyId,
        approvedBy: actor.id,
        approvedByName: actor.displayName,
        approvedAt: now,
        updatedAt: now,
      });

      try {
        await this.createNotification({
          companyId: targetCompanyId,
          userId,
          title: 'تمت الموافقة على انضمامك إلى المنظومة',
          message: `مرحباً بك في الفريق! تمت الموافقة على حسابك وتم تفعيل صلاحياتك.`,
          type: 'join_approved',
          read: false,
        });
      } catch (notifErr) {
        console.warn('Non-blocking approval notification warning:', notifErr);
      }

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
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${USERS_COLLECTION}/${userId}`);
    }
  },

  async rejectUser(
    userId: string,
    reason: string,
    actor: User,
    companyId?: string
  ): Promise<void> {
    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveDocCompanyId(companyId, actor);
      await updateDoc(doc(db, USERS_COLLECTION, userId), {
        status: 'rejected',
        rejectionReason: reason,
        updatedAt: now,
      });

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
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${USERS_COLLECTION}/${userId}`);
    }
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
    const existingSnap = await getDocs(
      query(collection(db, FINANCE_ENTRIES_COLLECTION), where('sourceId', '==', params.sourceId))
    );
    const matchingDoc = existingSnap.docs.find(
      d => (d.data() as FinanceEntry).sourceType === params.sourceType
    );
    const now = new Date().toISOString();

    if (matchingDoc) {
      await updateDoc(
        doc(db, FINANCE_ENTRIES_COLLECTION, matchingDoc.id),
        stripUndefined({
          companyId: params.companyId,
          type: params.type,
          category: params.category,
          title: params.title,
          amount: roundCurrency(params.amount),
          currency: params.currency || 'EGP',
          date: params.date,
          status: 'paid',
          clientId: params.clientId || deleteField(),
          projectId: params.projectId || deleteField(),
          paymentMethod: params.paymentMethod,
          notes: params.notes,
          updatedAt: now,
        })
      );
      return;
    }

    const payload = stripUndefined({
      companyId: params.companyId,
      type: params.type,
      category: params.category,
      title: params.title,
      amount: roundCurrency(params.amount),
      currency: params.currency || 'EGP',
      date: params.date,
      status: 'paid',
      clientId: params.clientId,
      projectId: params.projectId,
      paymentMethod: params.paymentMethod,
      notes: params.notes,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    } satisfies Omit<FinanceEntry, 'id'>);

    await addDoc(collection(db, FINANCE_ENTRIES_COLLECTION), payload);
  },

  async _deleteLinkedFinanceEntries(sourceType: FinanceSourceType, sourceId: string): Promise<void> {
    const existingSnap = await getDocs(
      query(collection(db, FINANCE_ENTRIES_COLLECTION), where('sourceId', '==', sourceId))
    );
    const targets = existingSnap.docs.filter(
      d => (d.data() as FinanceEntry).sourceType === sourceType
    );
    for (const targetDoc of targets) {
      await deleteDoc(doc(db, FINANCE_ENTRIES_COLLECTION, targetDoc.id));
    }
  },

  async getFinanceEntries(companyId?: string | null, actor?: User | null): Promise<FinanceEntry[]> {
    assertSuperAdminActor(actor);
    try {
      const q = buildCompanyScopedQuery(FINANCE_ENTRIES_COLLECTION, companyId);
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceEntry));
      return sortByIsoDesc(list, e => e.date || e.createdAt);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, FINANCE_ENTRIES_COLLECTION);
    }
  },

  subscribeFinanceEntries(
    callback: (entries: FinanceEntry[]) => void,
    companyId?: string | null,
    actor?: User | null
  ): Unsubscribe {
    if (!auth.currentUser || !isSuperAdmin(actor)) {
      callback([]);
      return () => {};
    }
    const q = buildCompanyScopedQuery(FINANCE_ENTRIES_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceEntry));
        callback(sortByIsoDesc(list, e => e.date || e.createdAt));
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          callback([]);
          return;
        }
        console.warn('Finance entries listener warning:', err);
        callback([]);
      }
    );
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

    try {
      const now = new Date().toISOString();
      const targetCompanyId = resolveFinanceCompanyId(entryData.companyId, safeActor);
      const cleanDate = (entryData.date || formatLocalDate(new Date())).slice(0, 10);
      const isPaidWithdrawal = entryData.type === 'withdrawal' && entryData.status === 'paid';
      const disbursedAt =
        entryData.status === 'paid'
          ? entryData.disbursedAt
            ? entryData.disbursedAt.slice(0, 10)
            : isPaidWithdrawal
              ? cleanDate
              : undefined
          : undefined;

      const payload = stripUndefined({
        ...entryData,
        companyId: targetCompanyId,
        title: entryData.title.trim(),
        category: (entryData.category || 'أخرى').trim(),
        amount,
        currency: (entryData.currency || 'EGP').trim() || 'EGP',
        date: cleanDate,
        reason: entryData.reason?.trim() || undefined,
        employeeId: entryData.employeeId?.trim() || undefined,
        responsiblePerson: entryData.responsiblePerson?.trim() || undefined,
        disbursedAt,
        createdBy: safeActor.id,
        createdAt: now,
        updatedAt: now,
      });
      const docRef = await addDoc(collection(db, FINANCE_ENTRIES_COLLECTION), payload);

      try {
        await this.logActivity({
          companyId: targetCompanyId,
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: 'Finance Entry Created',
          target: 'سجل مالي (مقيد للمدير الأعلى)',
          targetId: docRef.id,
          timestamp: now,
          metadata: 'عملية مالية مقيدة الصلاحية',
        });
      } catch (logErr) {
        console.warn('Non-blocking finance activity log warning:', logErr);
      }

      return { id: docRef.id, ...payload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, FINANCE_ENTRIES_COLLECTION);
    }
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

    try {
      const now = new Date().toISOString();
      const entryRef = doc(db, FINANCE_ENTRIES_COLLECTION, entryId);
      const existingSnap = await getDoc(entryRef);
      const existing = (existingSnap.exists() ? existingSnap.data() : {}) as Partial<FinanceEntry>;

      const nextType = partial.type ?? existing.type;
      const nextStatus = partial.status ?? existing.status;
      const nextDate = (partial.date ?? existing.date ?? formatLocalDate(new Date())).slice(0, 10);

      let nextDisbursedAt: string | ReturnType<typeof deleteField> | undefined = undefined;
      if (nextStatus === 'paid') {
        if (partial.disbursedAt) {
          nextDisbursedAt = partial.disbursedAt.slice(0, 10);
        } else if (nextType === 'withdrawal') {
          nextDisbursedAt = (existing.disbursedAt || nextDate || formatLocalDate(new Date())).slice(0, 10);
        }
      } else if (partial.status !== undefined) {
        nextDisbursedAt = deleteField();
      }

      const { companyId: _ignoredCompanyId, ...safePartial } = partial;
      await updateDoc(
        entryRef,
        stripUndefined({
          ...safePartial,
          ...(partial.title !== undefined ? { title: partial.title.trim() } : {}),
          ...(partial.category !== undefined ? { category: partial.category.trim() || 'أخرى' } : {}),
          ...(partial.reason !== undefined
            ? { reason: partial.reason.trim() || deleteField() }
            : {}),
          ...('employeeId' in partial
            ? { employeeId: partial.employeeId?.trim() || deleteField() }
            : {}),
          ...(partial.responsiblePerson !== undefined
            ? { responsiblePerson: partial.responsiblePerson.trim() || deleteField() }
            : {}),
          ...(partial.clientId === undefined && 'clientId' in partial ? { clientId: deleteField() } : {}),
          ...(partial.projectId === undefined && 'projectId' in partial ? { projectId: deleteField() } : {}),
          ...(nextDisbursedAt !== undefined ? { disbursedAt: nextDisbursedAt } : {}),
          updatedAt: now,
        })
      );

      try {
        await this.logActivity({
          companyId: resolveFinanceCompanyId(existing.companyId || partial.companyId, safeActor),
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: 'Finance Entry Updated',
          target: 'سجل مالي (مقيد للمدير الأعلى)',
          targetId: entryId,
          timestamp: now,
          metadata: 'تحديث عملية مالية مقيدة الصلاحية',
        });
      } catch (logErr) {
        console.warn('Non-blocking finance activity log warning:', logErr);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${FINANCE_ENTRIES_COLLECTION}/${entryId}`);
    }
  },

  async reviewFinanceEntry(
    entryId: string,
    actor: User,
    companyId?: string
  ): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    try {
      const now = new Date().toISOString();
      const entryRef = doc(db, FINANCE_ENTRIES_COLLECTION, entryId);
      const existingSnap = await getDoc(entryRef);
      const existing = (existingSnap.exists() ? existingSnap.data() : {}) as Partial<FinanceEntry>;

      await updateDoc(
        entryRef,
        stripUndefined({
          reviewedBy: safeActor.id,
          reviewedByName: safeActor.displayName || safeActor.fullName || safeActor.email,
          reviewedAt: now,
          updatedAt: now,
        })
      );

      try {
        await this.logActivity({
          companyId: resolveFinanceCompanyId(existing.companyId || companyId, safeActor),
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: 'Finance Entry Reviewed',
          target: 'مراجعة واعتماد حركة مالية (مقيد للمدير الأعلى)',
          targetId: entryId,
          timestamp: now,
          metadata: 'تمت مراجعة وتدقيق تفاصيل الحركة المالية',
        });
      } catch (logErr) {
        console.warn('Non-blocking finance review activity log warning:', logErr);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${FINANCE_ENTRIES_COLLECTION}/${entryId}`);
    }
  },

  async deleteFinanceEntry(entryId: string, actor: User, companyId?: string): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    try {
      const now = new Date().toISOString();
      await deleteDoc(doc(db, FINANCE_ENTRIES_COLLECTION, entryId));

      try {
        await this.logActivity({
          companyId: resolveFinanceCompanyId(companyId, safeActor),
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: 'Finance Entry Deleted',
          target: 'سجل مالي (مقيد للمدير الأعلى)',
          targetId: entryId,
          timestamp: now,
          metadata: 'حذف عملية مالية مقيدة الصلاحية',
        });
      } catch (logErr) {
        console.warn('Non-blocking finance activity log warning:', logErr);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${FINANCE_ENTRIES_COLLECTION}/${entryId}`);
    }
  },

  async getFinanceSalaries(companyId?: string | null, actor?: User | null): Promise<FinanceSalary[]> {
    assertSuperAdminActor(actor);
    try {
      const q = buildCompanyScopedQuery(FINANCE_SALARIES_COLLECTION, companyId);
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceSalary));
      return sortByIsoDesc(list, s => s.month || s.createdAt);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, FINANCE_SALARIES_COLLECTION);
    }
  },

  subscribeFinanceSalaries(
    callback: (salaries: FinanceSalary[]) => void,
    companyId?: string | null,
    actor?: User | null
  ): Unsubscribe {
    if (!auth.currentUser || !isSuperAdmin(actor)) {
      callback([]);
      return () => {};
    }
    const q = buildCompanyScopedQuery(FINANCE_SALARIES_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceSalary));
        callback(sortByIsoDesc(list, s => s.month || s.createdAt));
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          callback([]);
          return;
        }
        console.warn('Finance salaries listener warning:', err);
        callback([]);
      }
    );
  },

  async createFinanceSalary(
    salaryData: Omit<FinanceSalary, 'id' | 'netSalary' | 'createdBy' | 'createdAt' | 'updatedAt'> & {
      netSalary?: number;
    },
    actor: User,
    options?: { syncFinanceEntry?: boolean }
  ): Promise<FinanceSalary> {
    const safeActor = assertSuperAdminActor(actor);
    const now = new Date().toISOString();
    const targetCompanyId = resolveFinanceCompanyId(salaryData.companyId, safeActor);
    const baseSalary = roundCurrency(Math.max(0, Number(salaryData.baseSalary) || 0));
    const bonus = roundCurrency(Math.max(0, Number(salaryData.bonus) || 0));
    const deductions = roundCurrency(Math.max(0, Number(salaryData.deductions) || 0));
    const netSalary = computeSalaryNet(baseSalary, bonus, deductions);

    try {
      const payload = stripUndefined({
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
      } satisfies Omit<FinanceSalary, 'id'>);

      const docRef = await addDoc(collection(db, FINANCE_SALARIES_COLLECTION), payload);

      if (options?.syncFinanceEntry && payload.status === 'paid' && netSalary > 0) {
        await this._syncLinkedFinanceEntry(
          {
            sourceType: 'salary',
            sourceId: docRef.id,
            companyId: targetCompanyId,
            type: 'expense',
            category: 'رواتب',
            title: `راتب ${payload.employeeName} (${payload.month})`,
            amount: netSalary,
            currency: payload.currency,
            date: (payload.paidAt || formatLocalDate(new Date())).slice(0, 10),
            paymentMethod: 'تحويل بنكي',
            notes: payload.notes,
          },
          safeActor
        );
      }

      try {
        await this.logActivity({
          companyId: targetCompanyId,
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: payload.status === 'paid' ? 'Salary Paid' : 'Salary Created',
          target: 'سجل رواتب (مقيد للمدير الأعلى)',
          targetId: docRef.id,
          timestamp: now,
          metadata: 'عملية رواتب مقيدة الصلاحية',
        });
      } catch (logErr) {
        console.warn('Non-blocking salary activity log warning:', logErr);
      }

      return { id: docRef.id, ...payload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, FINANCE_SALARIES_COLLECTION);
    }
  },

  async updateFinanceSalary(
    salaryId: string,
    partial: Partial<Omit<FinanceSalary, 'id' | 'createdBy' | 'createdAt'>>,
    actor: User,
    options?: { syncFinanceEntry?: boolean }
  ): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    const now = new Date().toISOString();

    try {
      const salaryRef = doc(db, FINANCE_SALARIES_COLLECTION, salaryId);
      const existingSnap = await getDoc(salaryRef);
      const existingData = (existingSnap.exists() ? existingSnap.data() : {}) as Partial<FinanceSalary>;

      const baseSalary = roundCurrency(
        Math.max(0, Number(partial.baseSalary ?? existingData.baseSalary ?? 0))
      );
      const bonus = roundCurrency(Math.max(0, Number(partial.bonus ?? existingData.bonus ?? 0)));
      const deductions = roundCurrency(
        Math.max(0, Number(partial.deductions ?? existingData.deductions ?? 0))
      );
      const netSalary = computeSalaryNet(baseSalary, bonus, deductions);
      const nextStatus = partial.status ?? existingData.status ?? 'pending';
      const nextPaidAt =
        nextStatus === 'paid'
          ? partial.paidAt || existingData.paidAt || formatLocalDate(new Date())
          : undefined;

      const { companyId: _ignoredCompanyId, ...safePartial } = partial;
      await updateDoc(
        salaryRef,
        stripUndefined({
          ...safePartial,
          baseSalary,
          bonus,
          deductions,
          netSalary,
          status: nextStatus,
          paidAt: nextPaidAt,
          updatedAt: now,
        })
      );

      const targetCompanyId = resolveFinanceCompanyId(
        existingData.companyId || partial.companyId,
        safeActor
      );

      if (options?.syncFinanceEntry) {
        if (nextStatus === 'paid' && netSalary > 0) {
          await this._syncLinkedFinanceEntry(
            {
              sourceType: 'salary',
              sourceId: salaryId,
              companyId: targetCompanyId,
              type: 'expense',
              category: 'رواتب',
              title: `راتب ${partial.employeeName || existingData.employeeName || ''} (${partial.month || existingData.month || ''})`,
              amount: netSalary,
              currency: partial.currency || existingData.currency || 'EGP',
              date: (nextPaidAt || formatLocalDate(new Date())).slice(0, 10),
              paymentMethod: 'تحويل بنكي',
              notes: partial.notes ?? existingData.notes,
            },
            safeActor
          );
        } else if (nextStatus === 'pending') {
          await this._deleteLinkedFinanceEntries('salary', salaryId);
        }
      }

      try {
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
      } catch (logErr) {
        console.warn('Non-blocking salary activity log warning:', logErr);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${FINANCE_SALARIES_COLLECTION}/${salaryId}`);
    }
  },

  async deleteFinanceSalary(salaryId: string, actor: User, companyId?: string): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    try {
      const now = new Date().toISOString();
      await deleteDoc(doc(db, FINANCE_SALARIES_COLLECTION, salaryId));
      await this._deleteLinkedFinanceEntries('salary', salaryId);

      try {
        await this.logActivity({
          companyId: resolveFinanceCompanyId(companyId, safeActor),
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: 'Salary Deleted',
          target: 'سجل رواتب (مقيد للمدير الأعلى)',
          targetId: salaryId,
          timestamp: now,
          metadata: 'حذف سجل رواتب مقيد الصلاحية',
        });
      } catch (logErr) {
        console.warn('Non-blocking salary activity log warning:', logErr);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${FINANCE_SALARIES_COLLECTION}/${salaryId}`);
    }
  },

  async getFinanceSalaryProfiles(
    companyId?: string | null,
    actor?: User | null
  ): Promise<FinanceSalaryProfile[]> {
    assertSuperAdminActor(actor);
    try {
      const q = buildCompanyScopedQuery(FINANCE_SALARY_PROFILES_COLLECTION, companyId);
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceSalaryProfile));
      return sortByIsoDesc(list, p => p.updatedAt || p.createdAt);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, FINANCE_SALARY_PROFILES_COLLECTION);
    }
  },

  subscribeFinanceSalaryProfiles(
    callback: (profiles: FinanceSalaryProfile[]) => void,
    companyId?: string | null,
    actor?: User | null
  ): Unsubscribe {
    if (!auth.currentUser || !isSuperAdmin(actor)) {
      callback([]);
      return () => {};
    }
    const q = buildCompanyScopedQuery(FINANCE_SALARY_PROFILES_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceSalaryProfile));
        callback(sortByIsoDesc(list, p => p.updatedAt || p.createdAt));
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          callback([]);
          return;
        }
        console.warn('Finance salary profiles listener warning:', err);
        callback([]);
      }
    );
  },

  async upsertFinanceSalaryProfile(
    profileData: Omit<FinanceSalaryProfile, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
    actor: User,
    options?: { syncPendingSalaries?: boolean }
  ): Promise<FinanceSalaryProfile> {
    const safeActor = assertSuperAdminActor(actor);
    const now = new Date().toISOString();
    const targetCompanyId = resolveFinanceCompanyId(profileData.companyId, safeActor);
    const baseSalary = roundCurrency(Math.max(0, Number(profileData.baseSalary) || 0));
    const currency = (profileData.currency || 'EGP').trim() || 'EGP';

    try {
      const profileRef = doc(db, FINANCE_SALARY_PROFILES_COLLECTION, profileData.employeeId);
      const existingSnap = await getDoc(profileRef);
      let result: FinanceSalaryProfile;

      if (existingSnap.exists()) {
        const existingData = existingSnap.data() as Partial<FinanceSalaryProfile>;
        const updatePayload = stripUndefined({
          companyId: targetCompanyId,
          employeeId: profileData.employeeId,
          employeeName: profileData.employeeName,
          baseSalary,
          currency,
          notes: profileData.notes,
          updatedAt: now,
        });
        await updateDoc(profileRef, updatePayload);
        result = {
          id: existingSnap.id,
          companyId: targetCompanyId,
          employeeId: profileData.employeeId,
          employeeName: profileData.employeeName,
          baseSalary,
          currency,
          notes: profileData.notes,
          createdBy: existingData.createdBy || safeActor.id,
          createdAt: existingData.createdAt || now,
          updatedAt: now,
        };
      } else {
        const createPayload = stripUndefined({
          companyId: targetCompanyId,
          employeeId: profileData.employeeId,
          employeeName: profileData.employeeName,
          baseSalary,
          currency,
          notes: profileData.notes,
          createdBy: safeActor.id,
          createdAt: now,
          updatedAt: now,
        } satisfies Omit<FinanceSalaryProfile, 'id'>);
        await setDoc(profileRef, createPayload);
        result = { id: profileData.employeeId, ...createPayload };
      }

      if (options?.syncPendingSalaries) {
        const salSnap = await getDocs(
          query(
            collection(db, FINANCE_SALARIES_COLLECTION),
            where('employeeId', '==', profileData.employeeId)
          )
        );
        for (const salDoc of salSnap.docs) {
          const salData = salDoc.data() as Partial<FinanceSalary>;
          if (salData.status !== 'pending') continue;
          const nextNet = computeSalaryNet(
            baseSalary,
            Number(salData.bonus) || 0,
            Number(salData.deductions) || 0
          );
          await updateDoc(salDoc.ref, {
            baseSalary,
            currency,
            netSalary: nextNet,
            updatedAt: now,
          });
        }
      }

      try {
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
      } catch (logErr) {
        console.warn('Non-blocking salary profile activity log warning:', logErr);
      }

      return result;
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `${FINANCE_SALARY_PROFILES_COLLECTION}/${profileData.employeeId}`
      );
    }
  },

  async deleteFinanceSalaryProfile(
    profileId: string,
    actor: User,
    companyId?: string
  ): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    try {
      const now = new Date().toISOString();
      await deleteDoc(doc(db, FINANCE_SALARY_PROFILES_COLLECTION, profileId));
      try {
        await this.logActivity({
          companyId: resolveFinanceCompanyId(companyId, safeActor),
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: 'Salary Profile Updated',
          target: 'راتب ثابت لموظف (مقيد للمدير الأعلى)',
          targetId: profileId,
          timestamp: now,
          metadata: 'حذف إعداد الراتب الثابت لموظف',
        });
      } catch (logErr) {
        console.warn('Non-blocking salary profile delete log warning:', logErr);
      }
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.DELETE,
        `${FINANCE_SALARY_PROFILES_COLLECTION}/${profileId}`
      );
    }
  },

  async getFinanceInvoices(companyId?: string | null, actor?: User | null): Promise<FinanceInvoice[]> {
    assertSuperAdminActor(actor);
    try {
      const q = buildCompanyScopedQuery(FINANCE_INVOICES_COLLECTION, companyId);
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceInvoice));
      return sortByIsoDesc(list, inv => inv.issueDate || inv.createdAt);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, FINANCE_INVOICES_COLLECTION);
    }
  },

  subscribeFinanceInvoices(
    callback: (invoices: FinanceInvoice[]) => void,
    companyId?: string | null,
    actor?: User | null
  ): Unsubscribe {
    if (!auth.currentUser || !isSuperAdmin(actor)) {
      callback([]);
      return () => {};
    }
    const q = buildCompanyScopedQuery(FINANCE_INVOICES_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceInvoice));
        callback(sortByIsoDesc(list, inv => inv.issueDate || inv.createdAt));
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          callback([]);
          return;
        }
        console.warn('Finance invoices listener warning:', err);
        callback([]);
      }
    );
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

    const direction: FinanceInvoiceDirection =
      invoiceData.direction === 'incoming' ? 'incoming' : 'outgoing';
    const cleanClientId = invoiceData.clientId?.trim() || undefined;
    const cleanClientName = (invoiceData.clientName || '').trim();
    if (direction === 'outgoing' && !cleanClientId) {
      throw new Error('يرجى اختيار العميل للفاتورة الصادرة.');
    }
    if (!cleanClientName) {
      throw new Error('اسم الجهة أو العميل مطلوب.');
    }

    const now = new Date().toISOString();
    const targetCompanyId = resolveFinanceCompanyId(invoiceData.companyId, safeActor);
    const taxPercent = Math.min(100, Math.max(0, Number(invoiceData.taxPercent) || 0));
    const { subtotal, total } = computeInvoiceTotals(invoiceData.items, taxPercent);
    const amountPaid = roundCurrency(Math.min(total, Math.max(0, Number(invoiceData.amountPaid) || 0)));
    const nextStatus =
      invoiceData.status === 'cancelled'
        ? 'cancelled'
        : total > 0 && amountPaid >= total
          ? 'paid'
          : amountPaid > 0 && invoiceData.status !== 'draft'
            ? 'partial'
            : invoiceData.status;
    const paidAt =
      amountPaid > 0 && nextStatus !== 'cancelled'
        ? (invoiceData.paidAt || formatLocalDate(new Date())).slice(0, 10)
        : undefined;

    try {
      const payload = stripUndefined({
        companyId: targetCompanyId,
        direction,
        invoiceNumber: invoiceData.invoiceNumber.trim(),
        clientId: cleanClientId,
        clientName: cleanClientName,
        projectId: invoiceData.projectId?.trim() || undefined,
        description: invoiceData.description?.trim() || undefined,
        issueDate: (invoiceData.issueDate || formatLocalDate(new Date())).slice(0, 10),
        dueDate: (invoiceData.dueDate || formatLocalDate(new Date())).slice(0, 10),
        paidAt,
        items: invoiceData.items,
        subtotal,
        taxPercent,
        total,
        amountPaid,
        currency: (invoiceData.currency || 'EGP').trim() || 'EGP',
        status: nextStatus,
        notes: invoiceData.notes?.trim() || undefined,
        createdBy: safeActor.id,
        createdAt: now,
        updatedAt: now,
      } satisfies Omit<FinanceInvoice, 'id'>);

      const docRef = await addDoc(collection(db, FINANCE_INVOICES_COLLECTION), payload);

      if (options?.syncFinanceEntry && amountPaid > 0 && nextStatus !== 'cancelled') {
        const isIncoming = direction === 'incoming';
        await this._syncLinkedFinanceEntry(
          {
            sourceType: 'invoice',
            sourceId: docRef.id,
            companyId: targetCompanyId,
            type: isIncoming ? 'operating_expense' : 'income',
            category: isIncoming ? 'فواتير واردة' : 'عملاء',
            title: isIncoming
              ? `سداد فاتورة واردة ${payload.invoiceNumber} — ${payload.clientName}`
              : `تحصيل فاتورة ${payload.invoiceNumber} — ${payload.clientName}`,
            amount: amountPaid,
            currency: payload.currency,
            date: paidAt || formatLocalDate(new Date()),
            clientId: payload.clientId,
            projectId: payload.projectId,
            paymentMethod: 'تحويل بنكي',
            notes: payload.description || payload.notes,
          },
          safeActor
        );
      }

      try {
        await this.logActivity({
          companyId: targetCompanyId,
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: 'Invoice Created',
          target: 'فاتورة مالية (مقيدة للمدير الأعلى)',
          targetId: docRef.id,
          timestamp: now,
          metadata: 'إنشاء فاتورة مقيدة الصلاحية',
        });
      } catch (logErr) {
        console.warn('Non-blocking invoice activity log warning:', logErr);
      }

      return { id: docRef.id, ...payload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, FINANCE_INVOICES_COLLECTION);
    }
  },

  async updateFinanceInvoice(
    invoiceId: string,
    partial: Partial<Omit<FinanceInvoice, 'id' | 'createdBy' | 'createdAt'>>,
    actor: User,
    options?: { syncFinanceEntry?: boolean }
  ): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    const now = new Date().toISOString();

    try {
      const invRef = doc(db, FINANCE_INVOICES_COLLECTION, invoiceId);
      const existingSnap = await getDoc(invRef);
      const existingData = (existingSnap.exists() ? existingSnap.data() : {}) as Partial<FinanceInvoice>;

      const direction: FinanceInvoiceDirection =
        (partial.direction ?? existingData.direction) === 'incoming' ? 'incoming' : 'outgoing';
      const items = partial.items ?? existingData.items ?? [];
      const taxPercent = Math.min(100, Math.max(0, Number(partial.taxPercent ?? existingData.taxPercent ?? 0)));
      const { subtotal, total } = computeInvoiceTotals(items, taxPercent);
      const amountPaid = roundCurrency(
        Math.min(total, Math.max(0, Number(partial.amountPaid ?? existingData.amountPaid ?? 0)))
      );
      const rawStatus = partial.status ?? existingData.status ?? 'sent';
      const nextStatus =
        rawStatus === 'cancelled'
          ? 'cancelled'
          : total > 0 && amountPaid >= total
            ? 'paid'
            : amountPaid > 0 && rawStatus !== 'draft'
              ? 'partial'
              : rawStatus;

      const nextPaidAt =
        amountPaid > 0 && nextStatus !== 'cancelled'
          ? (partial.paidAt || existingData.paidAt || formatLocalDate(new Date())).slice(0, 10)
          : deleteField();

      const nextClientId =
        'clientId' in partial
          ? partial.clientId?.trim() || deleteField()
          : existingData.clientId;
      const nextProjectId =
        'projectId' in partial
          ? partial.projectId?.trim() || deleteField()
          : existingData.projectId;
      const nextDescription =
        'description' in partial
          ? partial.description?.trim() || deleteField()
          : existingData.description;

      const { companyId: _ignoredCompanyId, ...safePartial } = partial;
      await updateDoc(
        invRef,
        stripUndefined({
          ...safePartial,
          direction,
          ...(nextClientId !== undefined ? { clientId: nextClientId } : {}),
          ...(nextProjectId !== undefined ? { projectId: nextProjectId } : {}),
          ...(nextDescription !== undefined ? { description: nextDescription } : {}),
          items,
          taxPercent,
          subtotal,
          total,
          amountPaid,
          status: nextStatus,
          paidAt: nextPaidAt,
          updatedAt: now,
        })
      );

      const targetCompanyId = resolveFinanceCompanyId(
        existingData.companyId || partial.companyId,
        safeActor
      );

      if (options?.syncFinanceEntry) {
        if (amountPaid > 0 && nextStatus !== 'cancelled') {
          const isIncoming = direction === 'incoming';
          const effectiveClientId =
            typeof nextClientId === 'string' ? nextClientId : undefined;
          const effectiveProjectId =
            typeof nextProjectId === 'string' ? nextProjectId : undefined;
          const effectiveDesc =
            typeof nextDescription === 'string' ? nextDescription : undefined;
          const effectivePaidDate =
            typeof nextPaidAt === 'string' ? nextPaidAt : formatLocalDate(new Date());

          await this._syncLinkedFinanceEntry(
            {
              sourceType: 'invoice',
              sourceId: invoiceId,
              companyId: targetCompanyId,
              type: isIncoming ? 'operating_expense' : 'income',
              category: isIncoming ? 'فواتير واردة' : 'عملاء',
              title: isIncoming
                ? `سداد فاتورة واردة ${partial.invoiceNumber || existingData.invoiceNumber || ''} — ${partial.clientName || existingData.clientName || ''}`
                : `تحصيل فاتورة ${partial.invoiceNumber || existingData.invoiceNumber || ''} — ${partial.clientName || existingData.clientName || ''}`,
              amount: amountPaid,
              currency: partial.currency || existingData.currency || 'EGP',
              date: effectivePaidDate,
              clientId: effectiveClientId,
              projectId: effectiveProjectId,
              paymentMethod: 'تحويل بنكي',
              notes: effectiveDesc || (partial.notes ?? existingData.notes),
            },
            safeActor
          );
        } else if (nextStatus === 'cancelled' || amountPaid === 0) {
          await this._deleteLinkedFinanceEntries('invoice', invoiceId);
        }
      }

      try {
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
      } catch (logErr) {
        console.warn('Non-blocking invoice activity log warning:', logErr);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${FINANCE_INVOICES_COLLECTION}/${invoiceId}`);
    }
  },

  async deleteFinanceInvoice(invoiceId: string, actor: User, companyId?: string): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    try {
      const now = new Date().toISOString();
      await deleteDoc(doc(db, FINANCE_INVOICES_COLLECTION, invoiceId));
      await this._deleteLinkedFinanceEntries('invoice', invoiceId);

      try {
        await this.logActivity({
          companyId: resolveFinanceCompanyId(companyId, safeActor),
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: 'Invoice Deleted',
          target: 'فاتورة مالية (مقيد للمدير الأعلى)',
          targetId: invoiceId,
          timestamp: now,
          metadata: 'حذف فاتورة مقيدة الصلاحية',
        });
      } catch (logErr) {
        console.warn('Non-blocking invoice activity log warning:', logErr);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${FINANCE_INVOICES_COLLECTION}/${invoiceId}`);
    }
  },

  async getFinanceFixedExpenses(
    companyId?: string | null,
    actor?: User | null
  ): Promise<FinanceFixedExpense[]> {
    assertSuperAdminActor(actor);
    try {
      const q = buildCompanyScopedQuery(FINANCE_FIXED_EXPENSES_COLLECTION, companyId);
      const snap = await getDocs(q);
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceFixedExpense));
      return sortByIsoDesc(list, item => item.updatedAt || item.createdAt);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, FINANCE_FIXED_EXPENSES_COLLECTION);
    }
  },

  subscribeFinanceFixedExpenses(
    callback: (items: FinanceFixedExpense[]) => void,
    companyId?: string | null,
    actor?: User | null
  ): Unsubscribe {
    if (!auth.currentUser || !isSuperAdmin(actor)) {
      callback([]);
      return () => {};
    }
    const q = buildCompanyScopedQuery(FINANCE_FIXED_EXPENSES_COLLECTION, companyId);
    return onSnapshot(
      q,
      snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() } as FinanceFixedExpense));
        callback(sortByIsoDesc(list, item => item.updatedAt || item.createdAt));
      },
      err => {
        if (!auth.currentUser) return;
        if ((err as { code?: string })?.code === 'permission-denied') {
          callback([]);
          return;
        }
        console.warn('Finance fixed expenses listener warning:', err);
        callback([]);
      }
    );
  },

  async createFinanceFixedExpense(
    data: Omit<FinanceFixedExpense, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
    actor: User
  ): Promise<FinanceFixedExpense> {
    const safeActor = assertSuperAdminActor(actor);
    const amount = roundCurrency(Number(data.amount));
    if (!data.title?.trim()) {
      throw new Error('اسم المصروف الثابت مطلوب.');
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('يجب أن يكون مبلغ المصروف الثابت أكبر من صفر.');
    }

    const parsedDueDay = Math.trunc(Number(data.dueDay) || 1);
    const dueDay = Math.min(31, Math.max(1, parsedDueDay));
    const entryType = data.entryType === 'expense' ? 'expense' : 'operating_expense';
    const targetCompanyId = resolveFinanceCompanyId(data.companyId, safeActor);
    const now = new Date().toISOString();

    try {
      const payload = stripUndefined({
        companyId: targetCompanyId,
        title: data.title.trim(),
        category: (data.category || 'إيجار').trim() || 'إيجار',
        entryType,
        amount,
        currency: (data.currency || 'EGP').trim() || 'EGP',
        dueDay,
        paymentMethod: data.paymentMethod?.trim() || undefined,
        isActive: data.isActive !== false,
        notes: data.notes?.trim() || undefined,
        createdBy: safeActor.id,
        createdAt: now,
        updatedAt: now,
      } satisfies Omit<FinanceFixedExpense, 'id'>);

      const docRef = await addDoc(collection(db, FINANCE_FIXED_EXPENSES_COLLECTION), payload);

      try {
        await this.logActivity({
          companyId: targetCompanyId,
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: 'Fixed Expense Created',
          target: 'مصروف ثابت شهري (مقيد للمدير الأعلى)',
          targetId: docRef.id,
          timestamp: now,
          metadata: 'إضافة مصروف ثابت شهري مقيد الصلاحية',
        });
      } catch (logErr) {
        console.warn('Non-blocking fixed expense activity log warning:', logErr);
      }

      return { id: docRef.id, ...payload };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, FINANCE_FIXED_EXPENSES_COLLECTION);
    }
  },

  async updateFinanceFixedExpense(
    fixedExpenseId: string,
    partial: Partial<Omit<FinanceFixedExpense, 'id' | 'createdBy' | 'createdAt'>>,
    actor: User
  ): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    if (partial.amount !== undefined) {
      const nextAmount = roundCurrency(Number(partial.amount));
      if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
        throw new Error('يجب أن يكون مبلغ المصروف الثابت أكبر من صفر.');
      }
      partial = { ...partial, amount: nextAmount };
    }

    try {
      const now = new Date().toISOString();
      const refDoc = doc(db, FINANCE_FIXED_EXPENSES_COLLECTION, fixedExpenseId);
      const existingSnap = await getDoc(refDoc);
      const existing = (existingSnap.exists() ? existingSnap.data() : {}) as Partial<FinanceFixedExpense>;

      const { companyId: _ignoredCompanyId, ...safePartial } = partial;
      const clampedDueDay =
        partial.dueDay !== undefined
          ? Math.min(31, Math.max(1, Math.trunc(Number(partial.dueDay) || 1)))
          : undefined;

      await updateDoc(
        refDoc,
        stripUndefined({
          ...safePartial,
          ...(partial.title !== undefined ? { title: partial.title.trim() } : {}),
          ...(partial.category !== undefined
            ? { category: partial.category.trim() || 'أخرى' }
            : {}),
          ...(clampedDueDay !== undefined ? { dueDay: clampedDueDay } : {}),
          ...(partial.paymentMethod !== undefined
            ? { paymentMethod: partial.paymentMethod.trim() || deleteField() }
            : {}),
          ...(partial.notes !== undefined
            ? { notes: partial.notes.trim() || deleteField() }
            : {}),
          updatedAt: now,
        })
      );

      try {
        await this.logActivity({
          companyId: resolveFinanceCompanyId(existing.companyId || partial.companyId, safeActor),
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: 'Fixed Expense Updated',
          target: 'مصروف ثابت شهري (مقيد للمدير الأعلى)',
          targetId: fixedExpenseId,
          timestamp: now,
          metadata: 'تحديث مصروف ثابت شهري مقيد الصلاحية',
        });
      } catch (logErr) {
        console.warn('Non-blocking fixed expense activity log warning:', logErr);
      }
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `${FINANCE_FIXED_EXPENSES_COLLECTION}/${fixedExpenseId}`
      );
    }
  },

  async deleteFinanceFixedExpense(
    fixedExpenseId: string,
    actor: User,
    companyId?: string
  ): Promise<void> {
    const safeActor = assertSuperAdminActor(actor);
    try {
      const now = new Date().toISOString();
      const refDoc = doc(db, FINANCE_FIXED_EXPENSES_COLLECTION, fixedExpenseId);
      const existingSnap = await getDoc(refDoc);
      const existing = (existingSnap.exists() ? existingSnap.data() : {}) as Partial<FinanceFixedExpense>;
      await deleteDoc(refDoc);

      try {
        await this.logActivity({
          companyId: resolveFinanceCompanyId(existing.companyId || companyId, safeActor),
          actorId: safeActor.id,
          actorName: safeActor.displayName,
          actorRole: normalizeRole(safeActor.role, safeActor.email),
          action: 'Fixed Expense Deleted',
          target: 'مصروف ثابت شهري (مقيد للمدير الأعلى)',
          targetId: fixedExpenseId,
          timestamp: now,
          metadata: 'حذف مصروف ثابت شهري مقيد الصلاحية',
        });
      } catch (logErr) {
        console.warn('Non-blocking fixed expense delete log warning:', logErr);
      }
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.DELETE,
        `${FINANCE_FIXED_EXPENSES_COLLECTION}/${fixedExpenseId}`
      );
    }
  },

  async generateMonthlyFixedExpenses(
    monthYM: string,
    companyId: string | null | undefined,
    actor: User,
    options?: { fixedExpenseIds?: string[]; defaultStatus?: FinanceEntryStatus }
  ): Promise<{ createdCount: number; skippedCount: number; createdEntries: FinanceEntry[] }> {
    const safeActor = assertSuperAdminActor(actor);
    const targetMonth = /^\d{4}-\d{2}$/.test((monthYM || '').trim())
      ? monthYM.trim()
      : getCurrentMonthYM();
    const defaultStatus: FinanceEntryStatus = options?.defaultStatus || 'pending';

    const [fixedList, existingEntries] = await Promise.all([
      this.getFinanceFixedExpenses(companyId, safeActor),
      this.getFinanceEntries(companyId, safeActor),
    ]);

    const idFilter =
      options?.fixedExpenseIds && options.fixedExpenseIds.length > 0
        ? new Set(options.fixedExpenseIds)
        : null;

    const candidates = fixedList.filter(item => {
      if (!item.isActive) return false;
      if (idFilter && !idFilter.has(item.id)) return false;
      return true;
    });

    const createdEntries: FinanceEntry[] = [];
    let skippedCount = 0;

    for (const fixed of candidates) {
      const existing = findExistingGeneratedFixedExpenseEntry(existingEntries, fixed.id, targetMonth);
      if (existing) {
        skippedCount += 1;
        continue;
      }

      const dueDate = buildFixedExpenseDueDate(targetMonth, fixed.dueDay);
      const created = await this.createFinanceEntry(
        {
          companyId: fixed.companyId,
          type: fixed.entryType,
          category: fixed.category,
          title: `${fixed.title} — ${targetMonth}`,
          amount: fixed.amount,
          currency: fixed.currency || 'EGP',
          date: dueDate,
          status: defaultStatus,
          paymentMethod: fixed.paymentMethod || 'تحويل بنكي',
          notes: fixed.notes,
          sourceType: 'fixed_expense',
          sourceId: fixed.id,
        },
        safeActor
      );
      createdEntries.push(created);
    }

    return {
      createdCount: createdEntries.length,
      skippedCount,
      createdEntries,
    };
  },
};

type DataServiceContract = typeof FirestoreDataService;

/**
 * Runtime DataService router:
 * - Uses FirestoreDataService whenever a Firebase Auth session is active.
 * - Uses LocalDataService when login is disabled (direct access mode) so every
 *   multi-company operation works end-to-end without Firestore permission errors.
 */
export const DataService: DataServiceContract = new Proxy(FirestoreDataService, {
  get(_target, prop, _receiver) {
    const activeService = (auth.currentUser ? FirestoreDataService : LocalDataService) as unknown as Record<
      PropertyKey,
      unknown
    >;
    const value = activeService[prop];
    return typeof value === 'function' ? value.bind(activeService) : value;
  },
});
