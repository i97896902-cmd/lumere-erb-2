export type CanonicalRole = 'SUPER_ADMIN' | 'COMPANY_ADMIN' | 'MANAGER' | 'EMPLOYEE';

// Preserve legacy 'ADMIN' value in existing Firestore records; normalized via rbac.normalizeRole()
export type Role = CanonicalRole | 'ADMIN';

export type TabType =
  | 'group_dashboard'
  | 'companies'
  | 'dashboard'
  | 'tasks'
  | 'projects'
  | 'clients'
  | 'equipment'
  | 'finance'
  | 'employee_finance'
  | 'join_requests'
  | 'calendar'
  | 'employees'
  | 'departments'
  | 'reports'
  | 'activity'
  | 'notifications'
  | 'settings'
  | 'profile';

export type CompanyType = 'parent' | 'subsidiary';
export type CompanyStatus = 'active' | 'inactive';

export interface CompanyTheme {
  primary: string;
  accent: string;
  surface: string;
  badgeText: string;
}

export interface Company {
  id: string;
  name: string;
  arabicName?: string;
  slug: string;
  type: CompanyType;
  parentCompanyId: string | null;
  logo: string;
  description: string;
  businessSector?: string;
  status: CompanyStatus;
  theme?: CompanyTheme;
  adminIds?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CompanyPerformanceMetrics {
  companyId: string;
  companyName: string;
  companyArabicName: string;
  slug: string;
  type: CompanyType;
  status: CompanyStatus;
  businessSector: string;
  employeesCount: number;
  activeEmployeesCount: number;
  pendingEmployeesCount: number;
  departmentsCount: number;
  clientsCount: number;
  projectsCount: number;
  activeProjectsCount: number;
  completedProjectsCount: number;
  totalTasksCount: number;
  activeTasksCount: number;
  completedTasksCount: number;
  overdueTasksCount: number;
  completionRate: number;
}

export interface GroupOverviewStats {
  totalCompanies: number;
  activeSubsidiariesCount: number;
  totalEmployees: number;
  activeEmployees: number;
  totalProjects: number;
  activeProjects: number;
  totalTasks: number;
  activeTasks: number;
  completedTasks: number;
  overdueTasks: number;
  overallCompletionRate: number;
  byCompany: CompanyPerformanceMetrics[];
}

export type UserStatus =
  | 'pending'
  | 'active'
  | 'rejected'
  | 'suspended'
  | 'Active'
  | 'Inactive'
  | 'Suspended';

export interface User {
  id: string;
  uid?: string;
  companyId?: string;
  companyName?: string;
  email: string;
  displayName: string;
  fullName?: string;
  photoURL?: string;
  role: Role;
  department: string;
  position: string;
  jobTitle?: string;
  managerId?: string;
  managerName?: string;
  phone?: string;
  status: UserStatus;
  joinedDate: string;
  approvedBy?: string;
  approvedByName?: string;
  approvedAt?: string;
  rejectionReason?: string;
  assignedTasksCount?: number;
  completedTasksCount?: number;
  overdueTasksCount?: number;
  completionRate?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type ClientType =
  | 'company'
  | 'restaurant'
  | 'cafe'
  | 'store'
  | 'individual'
  | 'other'
  | 'corporate'
  | 'enterprise'
  | 'government';

export type ClientStatus = 'active' | 'inactive';

export interface Client {
  id: string;
  companyId?: string;
  name: string; // اسم العميل
  phone: string; // رقم الهاتف
  email: string; // البريد الإلكتروني
  company?: string; // اسم الشركة
  companyName?: string; // اسم الشركة إن وجد
  clientType: ClientType; // نوع العميل: شركة، مطعم، كافيه، متجر، فرد، أخرى
  address: string; // العنوان
  notes?: string; // ملاحظات
  assignedEmployeeId?: string; // الموظف المسؤول
  assignedEmployeeName?: string;
  assignedEmployeeIds?: string[]; // الموظفون المسؤولون
  createdAt: string; // تاريخ الإضافة
  updatedAt?: string;
  status?: ClientStatus;
  projectsCount?: number;
  tasksCount?: number;
  activeTasksCount?: number;
}

export type ProjectStatus =
  | 'not_started'
  | 'in_progress'
  | 'in_review'
  | 'review'
  | 'planning'
  | 'completed'
  | 'on_hold'
  | 'cancelled';

export interface Project {
  id: string;
  companyId?: string;
  name: string; // اسم المشروع
  clientId: string; // العميل (مطلوب)
  clientName: string; // اسم العميل
  description: string; // وصف المشروع
  projectType?: string; // نوع المشروع
  department?: string; // القسم المسؤول
  priority?: TaskPriority | string; // الأولوية
  status: ProjectStatus; // حالة المشروع
  startDate: string; // تاريخ البداية
  deliveryDate: string; // موعد/تاريخ التسليم
  deadline?: string; // موعد التسليم
  projectManagerId?: string; // مدير المشروع
  projectManagerName?: string;
  managerId?: string;
  managerName?: string;
  teamMemberIds?: string[]; // الموظفون المشاركون (أعضاء المشروع)
  completionPercentage?: number; // نسبة الإنجاز
  progress?: number; // نسبة التقدم
  budget?: number; // الميزانية إن وجدت
  files?: TaskAttachment[];
  notes?: string;
  tasksCount?: number;
  completedTasksCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type EquipmentType =
  | 'laptop'
  | 'camera'
  | 'screen'
  | 'drone'
  | 'audio'
  | 'lighting'
  | 'accessory'
  | 'other';

export type EquipmentStatus =
  | 'available'
  | 'assigned'
  | 'in_maintenance'
  | 'damaged'
  | 'lost'
  | 'inactive';

export interface Equipment {
  id: string;
  companyId?: string;
  name: string; // اسم المعدة
  type: EquipmentType | string; // النوع
  serialNumber: string; // الرقم التسلسلي
  assetId?: string; // رقم الأصل
  description?: string; // الوصف
  status: EquipmentStatus; // الحالة
  assignedTo?: string; // الموظف المسند إليه (User ID)
  assignedToName?: string; // اسم الموظف المسند إليه
  assignedToEmail?: string;
  projectId?: string; // المشروع المرتبطة به
  projectName?: string; // اسم المشروع المرتبط
  purchaseDate?: string; // تاريخ الشراء
  receivedDate?: string; // تاريخ الاستلام
  value?: number; // القيمة
  notes?: string; // الملاحظات
  photoURL?: string; // صورة المعدة
  createdAt: string;
  updatedAt: string;
}

export type EquipmentHistoryAction =
  | 'created'
  | 'assigned'
  | 'returned'
  | 'maintenance_in'
  | 'maintenance_out'
  | 'status_change'
  | 'updated';

export interface EquipmentHistory {
  id: string;
  companyId?: string;
  equipmentId: string;
  equipmentName: string;
  action: EquipmentHistoryAction;
  assignedToId?: string;
  assignedToName?: string;
  returnedById?: string;
  returnedByName?: string;
  projectId?: string;
  projectName?: string;
  previousStatus?: EquipmentStatus;
  newStatus?: EquipmentStatus;
  notes?: string;
  actorId: string;
  actorName: string;
  actorRole: Role;
  timestamp: string;
}

export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export type TaskStatus = 'Pending' | 'In Progress' | 'Review' | 'Completed' | 'Rejected' | 'Cancelled';

export type TaskReviewStatus = 'none' | 'pending_review' | 'approved' | 'rejected';

export interface TaskAttachment {
  id: string;
  name: string;
  size: number;
  type: string;
  url: string;
  uploaderName: string;
  uploaderId?: string;
  uploadedAt: string;
}

export interface Task {
  id: string;
  companyId?: string;
  taskId: string;
  title: string;
  description: string;
  createdBy: string;
  createdByName: string;
  assignedTo: string; // primary assignee UID
  assignedToName: string;
  assignedToEmail: string;
  assignedToPhoto?: string;
  coAssignees?: string[]; // optional additional employee IDs
  department: string;
  priority: TaskPriority;
  status: TaskStatus;
  startDate: string; // YYYY-MM-DD
  deadline: string; // YYYY-MM-DD
  completedAt?: string;
  completionPercentage: number; // 0 - 100
  reviewStatus: TaskReviewStatus;
  clientId?: string; // العميل المرتبط
  clientName?: string;
  projectId?: string; // المشروع المرتبط
  projectName?: string;
  attachments?: TaskAttachment[];
  commentsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskComment {
  id: string;
  companyId?: string;
  taskId: string;
  userId: string;
  userName: string;
  userRole: Role;
  userAvatar?: string;
  message: string;
  attachmentName?: string;
  attachmentUrl?: string;
  createdAt: string;
}

export interface Department {
  id: string;
  companyId?: string;
  name: string;
  description: string;
  headName?: string;
  managerId?: string;
  managerName?: string;
  color?: string;
  employeesCount?: number;
  totalTasks?: number;
  completedTasks?: number;
  pendingTasks?: number;
  overdueTasks?: number;
  completionRate?: number;
  createdAt?: string;
}

export type NotificationType =
  | 'task_assigned'
  | 'deadline_approaching'
  | 'task_rejected'
  | 'task_approved'
  | 'comment_added'
  | 'task_reassigned'
  | 'join_approved'
  | 'join_rejected'
  | 'client_created'
  | 'project_created'
  | 'company_updated'
  | 'system';

export interface Notification {
  id: string;
  companyId?: string;
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  relatedTaskId?: string;
  relatedProjectId?: string;
  relatedClientId?: string;
  read: boolean;
  createdAt: string;
}

export type ActivityAction =
  | 'Company Created'
  | 'Company Updated'
  | 'Company Status Changed'
  | 'Company Admin Assigned'
  | 'Task Created'
  | 'Task Updated'
  | 'Task Assigned'
  | 'Task Status Changed'
  | 'Task Completed'
  | 'Task Rejected'
  | 'Employee Created'
  | 'Employee Updated'
  | 'Employee Deleted'
  | 'Client Created'
  | 'Client Updated'
  | 'Client Deleted'
  | 'Project Created'
  | 'Project Updated'
  | 'Project Deleted'
  | 'User Approved'
  | 'User Rejected'
  | 'Department Created'
  | 'Department Updated'
  | 'Comment Added'
  | 'File Uploaded'
  | 'Finance Entry Created'
  | 'Finance Entry Updated'
  | 'Finance Entry Reviewed'
  | 'Finance Entry Deleted'
  | 'Salary Created'
  | 'Salary Updated'
  | 'Salary Paid'
  | 'Salary Deleted'
  | 'Salary Profile Updated'
  | 'Invoice Created'
  | 'Invoice Updated'
  | 'Invoice Deleted'
  | 'Fixed Expense Created'
  | 'Fixed Expense Updated'
  | 'Fixed Expense Deleted'
  | 'User Login'
  | 'User Logout';

export interface ActivityLog {
  id: string;
  companyId?: string;
  actorId: string;
  actorName: string;
  actorRole: Role;
  action: ActivityAction;
  target: string;
  targetId: string;
  timestamp: string;
  metadata?: string;
}

export interface TaskFilterOptions {
  searchQuery: string;
  status: TaskStatus | 'All';
  priority: TaskPriority | 'All';
  department: string | 'All';
  assignedTo: string | 'All';
  clientId?: string | 'All';
  projectId?: string | 'All';
  dateFilter: 'all' | 'today' | 'this_week' | 'overdue';
}

export type FinanceEntryType = 'income' | 'expense' | 'operating_expense' | 'withdrawal';
export type FinanceEntryStatus = 'paid' | 'pending' | 'overdue' | 'cancelled';
export type FinanceSourceType = 'salary' | 'invoice' | 'fixed_expense';
export type FinanceFixedExpenseEntryType = 'operating_expense' | 'expense';

export interface FinanceFixedExpense {
  id: string;
  companyId: string; // lumere | nex-aura | ordark (never 'lumere-group' for a stored doc)
  title: string; // e.g., إيجار المقر، اشتراك الإنترنت
  category: string; // e.g., إيجار، تشغيل ومرافق، اشتراكات وبرامج، صيانة، أخرى
  entryType: FinanceFixedExpenseEntryType;
  amount: number; // > 0
  currency: string; // default 'EGP'
  dueDay: number; // 1..31 monthly due day
  paymentMethod?: string;
  isActive: boolean;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceEntry {
  id: string;
  companyId: string; // lumere | nex-aura | ordark (never 'lumere-group' for a stored doc)
  type: FinanceEntryType;
  category: string; // free text + suggested list: رواتب، إيجار، معدات، تسويق، عملاء، مشاريع، أخرى
  title: string;
  amount: number; // > 0
  currency: string; // default 'EGP'
  date: string; // ISO date of the transaction
  status: FinanceEntryStatus;
  clientId?: string;
  projectId?: string;
  paymentMethod?: string;
  notes?: string;
  reason?: string; // withdrawal / transaction reason
  employeeId?: string; // optional employee link for withdrawals/advances
  responsiblePerson?: string; // person responsible for withdrawal or disbursement
  disbursedAt?: string; // actual disbursement date when status becomes paid
  reviewedBy?: string; // uid of SUPER_ADMIN who audited/reviewed the entry
  reviewedByName?: string;
  reviewedAt?: string;
  sourceType?: FinanceSourceType;
  sourceId?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type FinanceSalaryStatus = 'pending' | 'paid';

export interface FinanceSalary {
  id: string;
  companyId: string;
  employeeId: string; // users doc id, must belong to the same companyId
  employeeName: string; // denormalized for export
  month: string; // 'YYYY-MM'
  baseSalary: number;
  bonus: number;
  deductions: number;
  netSalary: number; // = baseSalary + bonus - deductions, computed, never negative
  currency: string;
  status: FinanceSalaryStatus;
  paidAt?: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceSalaryProfile {
  id: string; // matches employeeId
  companyId: string;
  employeeId: string;
  employeeName: string;
  baseSalary: number;
  currency: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceInvoiceItem {
  description: string;
  quantity: number;
  unitPrice: number;
}

export type FinanceInvoiceDirection = 'outgoing' | 'incoming';

export type FinanceInvoiceStatus =
  | 'draft'
  | 'sent'
  | 'partial'
  | 'paid'
  | 'overdue'
  | 'cancelled';

export interface FinanceInvoice {
  id: string;
  companyId: string;
  direction?: FinanceInvoiceDirection; // default 'outgoing' (صادرة) | 'incoming' (واردة)
  invoiceNumber: string; // unique per company, auto-suggest next number
  clientId?: string; // required for outgoing client invoices; optional for incoming vendor bills
  clientName: string; // client or vendor/counterparty name
  description?: string;
  projectId?: string;
  issueDate: string;
  dueDate: string;
  paidAt?: string;
  items: FinanceInvoiceItem[];
  subtotal: number;
  taxPercent: number;
  total: number; // computed
  amountPaid: number;
  currency: string;
  status: FinanceInvoiceStatus;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}
