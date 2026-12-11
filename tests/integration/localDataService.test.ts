import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalDataService, DEFAULT_DIRECT_ACCESS_USER } from '../../src/services/data/localDataService';
import { PARENT_COMPANY_ID } from '../../src/config/companies';
import type { User } from '../../src/types';

test('Full CRUD, Workflow, Multi-Company Isolation & RBAC Integration Suite', async () => {
  const superAdmin = DEFAULT_DIRECT_ACCESS_USER;

  // =========================================================================
  // 1. COMPANY MANAGEMENT (Create, Edit, Deactivate, Reactivate)
  // =========================================================================
  const initialCompanies = await LocalDataService.getCompanies(null);
  const initialIds = initialCompanies.map(c => c.id);
  assert.ok(initialIds.includes('lumere-group'));
  assert.ok(initialIds.includes('lumere'));
  assert.ok(initialIds.includes('nex-aura'));
  assert.ok(initialIds.includes('ordark'));

  const newCompany = await LocalDataService.createCompany(
    {
      name: 'LUMERE STUDIO',
      arabicName: 'لومير ستوديو للإنتاج',
      slug: 'lumere-studio',
      type: 'subsidiary',
      parentCompanyId: PARENT_COMPANY_ID,
      logo: '',
      description: 'استوديو تصوير ومونتاج',
      businessSector: 'الإنتاج الفني',
      status: 'active',
    },
    superAdmin,
    true
  );
  assert.equal(newCompany.id, 'lumere-studio');

  // Edit & toggle status (deactivate -> reactivate)
  await LocalDataService.updateCompany('lumere-studio', { description: 'وصف محدث', status: 'inactive' }, superAdmin, 'Company Status Changed');
  let fetchedStudio = (await LocalDataService.getCompanies('lumere-studio'))[0];
  assert.equal(fetchedStudio.status, 'inactive');
  assert.equal(fetchedStudio.description, 'وصف محدث');

  await LocalDataService.updateCompany('lumere-studio', { status: 'active' }, superAdmin, 'Company Status Changed');
  fetchedStudio = (await LocalDataService.getCompanies('lumere-studio'))[0];
  assert.equal(fetchedStudio.status, 'active');

  // =========================================================================
  // 2. DEPARTMENTS CRUD (Create, Edit, Delete)
  // =========================================================================
  const studioDepts = await LocalDataService.getDepartments('lumere-studio');
  assert.ok(studioDepts.length >= 1);
  assert.ok(studioDepts.every(d => d.companyId === 'lumere-studio'));

  const createdDept = await LocalDataService.createDepartment(
    {
      companyId: 'nex-aura',
      name: 'أمن المعلومات',
      description: 'تدقيق وحماية الأنظمة السحابية',
      color: 'bg-emerald-700',
    },
    superAdmin
  );
  await LocalDataService.updateDepartment(createdDept.id, { companyId: 'nex-aura', description: 'وصف محدث للأمن السيبراني' }, superAdmin);
  assert.ok((await LocalDataService.getDepartments('nex-aura')).some(d => d.id === createdDept.id && d.description.includes('السيبراني')));
  await LocalDataService.deleteDepartment(createdDept.id, createdDept.name, superAdmin, 'nex-aura');
  assert.equal((await LocalDataService.getDepartments('nex-aura')).some(d => d.id === createdDept.id), false);

  // =========================================================================
  // 3. EMPLOYEE MANAGEMENT (Create, Assign Manager, Edit, Suspend, Join Approval)
  // =========================================================================
  const nexManager = await LocalDataService.createUser(
    {
      uid: 'uid-nex-mgr',
      companyId: 'nex-aura',
      companyName: 'NEX AURA',
      email: 'mgr@nexaura.io',
      displayName: 'خالد السبيعي',
      role: 'MANAGER',
      department: 'تطوير البرمجيات',
      position: 'مدير الهندسة',
      phone: '0550001111',
      status: 'active',
      joinedDate: '2026-01-01',
    },
    superAdmin
  );

  const nexEmp = await LocalDataService.createUser(
    {
      uid: 'uid-nex-1',
      companyId: 'nex-aura',
      companyName: 'NEX AURA',
      email: 'dev@nexaura.io',
      displayName: 'طارق المطيري',
      role: 'EMPLOYEE',
      department: 'تطوير البرمجيات',
      position: 'مهندس برمجيات',
      managerId: nexManager.id,
      managerName: nexManager.displayName,
      phone: '0551112233',
      status: 'active',
      joinedDate: '2026-01-01',
    },
    superAdmin
  );

  // Suspend & reactivate employee
  await LocalDataService.updateUser(nexEmp.id, { companyId: 'nex-aura', status: 'suspended', position: 'مهندس برمجيات أول' }, superAdmin);
  let loadedEmp = await LocalDataService.getUserById(nexEmp.id);
  assert.equal(loadedEmp?.status, 'suspended');
  assert.equal(loadedEmp?.position, 'مهندس برمجيات أول');
  assert.equal(loadedEmp?.managerId, nexManager.id);

  await LocalDataService.updateUser(nexEmp.id, { companyId: 'nex-aura', status: 'active' }, superAdmin);
  loadedEmp = await LocalDataService.getUserById(nexEmp.id);
  assert.equal(loadedEmp?.status, 'active');

  // Pending join request -> approve & reject
  const pendingUser = await LocalDataService.createUser(
    {
      uid: 'uid-pending-1',
      companyId: 'ordark',
      email: 'driver@ordark.io',
      displayName: 'سائق جديد',
      role: 'EMPLOYEE',
      department: 'السائقون والتوصيل',
      position: 'سائق',
      status: 'pending',
      joinedDate: '2026-01-10',
    },
    superAdmin
  );
  assert.ok((await LocalDataService.getPendingUsers('ordark')).some(u => u.id === pendingUser.id));
  await LocalDataService.approveUser(pendingUser.id, 'EMPLOYEE', superAdmin, 'ordark');
  assert.equal((await LocalDataService.getUserById(pendingUser.id))?.status, 'active');

  // Anti-escalation check: COMPANY_ADMIN cannot create SUPER_ADMIN
  const companyAdminActor: User = {
    id: 'ca-ordark',
    uid: 'ca-ordark',
    companyId: 'ordark',
    email: 'admin@ordark.io',
    displayName: 'مدير أوردارك',
    role: 'COMPANY_ADMIN',
    department: 'العمليات اللوجستية',
    position: 'مدير الشركة',
    status: 'active',
    joinedDate: '2026-01-01',
  };
  const escalatedAttempt = await LocalDataService.createUser(
    {
      uid: 'uid-attempt',
      companyId: 'ordark',
      email: 'attempt@ordark.io',
      displayName: 'محاولة ترقية',
      role: 'SUPER_ADMIN',
      department: 'العمليات اللوجستية',
      position: 'موظف',
      status: 'active',
      joinedDate: '2026-01-01',
    },
    companyAdminActor
  );
  assert.equal(escalatedAttempt.role, 'EMPLOYEE');

  // =========================================================================
  // 4. CLIENTS, PROJECTS, TASKS, WORKFLOW, COMMENTS, ATTACHMENTS & ISOLATION
  // =========================================================================
  const nexClient = await LocalDataService.createClient(
    {
      companyId: 'nex-aura',
      name: 'شركة المدار التقنية',
      clientType: 'company',
      phone: '0509998877',
      email: 'info@madar.sa',
      address: 'الرياض',
      status: 'active',
    },
    superAdmin
  );
  await LocalDataService.updateClient(nexClient.id, { companyId: 'nex-aura', address: 'الرياض - العليا' }, superAdmin);
  assert.equal((await LocalDataService.getClientById(nexClient.id))?.address, 'الرياض - العليا');

  const nexProject = await LocalDataService.createProject(
    {
      companyId: 'nex-aura',
      name: 'منصة التجارة السحابية',
      description: 'تطوير منصة B2B متكاملة',
      clientId: nexClient.id,
      clientName: nexClient.name,
      department: 'تطوير البرمجيات',
      status: 'in_progress',
      startDate: '2026-02-01',
      deliveryDate: '2026-06-01',
    },
    superAdmin
  );
  await LocalDataService.updateProject(nexProject.id, { companyId: 'nex-aura', progress: 50 }, superAdmin);
  assert.equal((await LocalDataService.getProjectById(nexProject.id))?.progress, 50);

  const nexTask = await LocalDataService.createTask(
    {
      companyId: 'nex-aura',
      taskId: 'TSK-901',
      title: 'بناء واجهة API للطلبات',
      description: 'تنفيذ نقاط النهاية الآمنة',
      department: 'تطوير البرمجيات',
      priority: 'High',
      status: 'Pending',
      assignedTo: nexEmp.id,
      assignedToName: nexEmp.displayName,
      assignedToEmail: nexEmp.email,
      createdBy: superAdmin.id,
      createdByName: superAdmin.displayName,
      startDate: '2026-02-05',
      deadline: '2026-03-15',
      completionPercentage: 0,
      reviewStatus: 'none',
      projectId: nexProject.id,
      projectName: nexProject.name,
      clientId: nexClient.id,
      clientName: nexClient.name,
    },
    superAdmin
  );

  // Full workflow: Pending -> In Progress -> Review -> Rejected -> In Progress -> Review -> Completed
  await LocalDataService.updateTaskStatus(nexTask, 'In Progress', nexEmp);
  assert.equal((await LocalDataService.getTaskById(nexTask.id))?.status, 'In Progress');

  await LocalDataService.updateTaskStatus({ ...nexTask, status: 'In Progress' }, 'Review', nexEmp, 'pending_review');
  assert.equal((await LocalDataService.getTaskById(nexTask.id))?.status, 'Review');

  await LocalDataService.updateTaskStatus({ ...nexTask, status: 'Review' }, 'Rejected', nexManager, 'rejected');
  assert.equal((await LocalDataService.getTaskById(nexTask.id))?.status, 'Rejected');

  await LocalDataService.updateTaskStatus({ ...nexTask, status: 'Rejected' }, 'In Progress', nexEmp, 'none');
  await LocalDataService.updateTaskStatus({ ...nexTask, status: 'In Progress' }, 'Review', nexEmp, 'pending_review');
  await LocalDataService.updateTaskStatus({ ...nexTask, status: 'Review' }, 'Completed', nexManager, 'approved');
  const completedTask = await LocalDataService.getTaskById(nexTask.id);
  assert.equal(completedTask?.status, 'Completed');
  assert.equal(completedTask?.completionPercentage, 100);

  // Comments & Notifications
  const comment = await LocalDataService.addComment(
    nexTask.id,
    {
      companyId: 'nex-aura',
      taskId: nexTask.id,
      userId: nexEmp.id,
      userName: nexEmp.displayName,
      userRole: nexEmp.role,
      message: 'تم رفع التوثيق الكامل لواجهة API',
    },
    nexTask
  );
  assert.equal((await LocalDataService.getComments(nexTask.id)).length, 1);
  assert.equal(comment.companyId, 'nex-aura');

  const empNotifs = await LocalDataService.getNotifications(nexEmp.id);
  assert.ok(empNotifs.length >= 2);
  await LocalDataService.markAllNotificationsAsRead(nexEmp.id);
  assert.ok((await LocalDataService.getNotifications(nexEmp.id)).every(n => n.read === true));

  // =========================================================================
  // 5. EQUIPMENT, REPORTS, ACTIVITY LOGS & CROSS-COMPANY ISOLATION
  // =========================================================================
  const eq = await LocalDataService.createEquipment(
    {
      companyId: 'nex-aura',
      name: 'MacBook Pro M4',
      type: 'laptop',
      serialNumber: 'MBP-2026-01',
      status: 'assigned',
      assignedTo: nexEmp.id,
      assignedToName: nexEmp.displayName,
      projectId: nexProject.id,
      projectName: nexProject.name,
    },
    superAdmin
  );
  assert.ok((await LocalDataService.getEquipment('nex-aura')).some(e => e.id === eq.id));
  assert.equal((await LocalDataService.getEquipment('ordark')).some(e => e.id === eq.id), false);

  const report = await LocalDataService.saveReport(
    {
      companyId: 'nex-aura',
      title: 'تقرير الأداء الشهري - NEX AURA',
      period: 'monthly',
      generatedBy: superAdmin.id,
      generatedByName: superAdmin.displayName,
      metrics: { tasks: 1, completionRate: 100 },
    },
    superAdmin
  );
  assert.ok((await LocalDataService.getReports('nex-aura')).some(r => r.id === report.id));
  assert.equal((await LocalDataService.getReports('ordark')).some(r => r.id === report.id), false);

  // Zero cross-company leakage verified across all collections
  assert.equal((await LocalDataService.getUsers('ordark')).some(u => u.id === nexEmp.id), false);
  assert.equal((await LocalDataService.getClients('ordark')).some(c => c.id === nexClient.id), false);
  assert.equal((await LocalDataService.getProjects('ordark')).some(p => p.id === nexProject.id), false);
  assert.equal((await LocalDataService.getTasks('ordark')).some(t => t.id === nexTask.id), false);
  assert.equal((await LocalDataService.getTasks('lumere')).some(t => t.id === nexTask.id), false);

  // Consolidated LUMERE GROUP view sees NEX AURA records
  assert.equal((await LocalDataService.getTasks(null)).some(t => t.id === nexTask.id), true);

  // Cleanup delete tests (task, project, client)
  await LocalDataService.deleteTask(nexTask.id, nexTask.title, superAdmin, 'nex-aura');
  assert.equal(await LocalDataService.getTaskById(nexTask.id), null);
  await LocalDataService.deleteProject(nexProject.id, superAdmin, 'nex-aura');
  assert.equal(await LocalDataService.getProjectById(nexProject.id), null);
  await LocalDataService.deleteClient(nexClient.id, superAdmin, 'nex-aura');
  assert.equal(await LocalDataService.getClientById(nexClient.id), null);

  // Activity logs recorded cleanly under nex-aura
  const nexLogs = await LocalDataService.getActivityLogs('nex-aura');
  assert.ok(nexLogs.length >= 5);
  assert.ok(nexLogs.every(l => l.companyId === 'nex-aura'));

  // =========================================================================
  // 6. FINANCE (SUPER_ADMIN ONLY, CRUD, PAYROLL/INVOICE SYNC, ZERO LEAKAGE)
  // =========================================================================
  const ordarkManagerActor: User = {
    ...nexManager,
    id: 'mgr-ordark',
    companyId: 'ordark',
    role: 'MANAGER',
  };
  const ordarkEmployeeActor: User = {
    ...nexEmp,
    id: 'emp-ordark',
    companyId: 'ordark',
    role: 'EMPLOYEE',
  };

  // Non-super-admins are rejected on every finance operation
  for (const unauthorized of [companyAdminActor, ordarkManagerActor, ordarkEmployeeActor]) {
    await assert.rejects(() => LocalDataService.getFinanceEntries(null, unauthorized), /صلاحية مرفوضة/);
    await assert.rejects(
      () =>
        LocalDataService.createFinanceEntry(
          {
            companyId: 'ordark',
            type: 'expense',
            category: 'أخرى',
            title: 'محاولة غير مصرح بها',
            amount: 100,
            currency: 'EGP',
            date: '2026-03-01',
            status: 'paid',
          },
          unauthorized
        ),
      /صلاحية مرفوضة/
    );
    await assert.rejects(() => LocalDataService.getFinanceSalaries(null, unauthorized), /صلاحية مرفوضة/);
    await assert.rejects(() => LocalDataService.getFinanceInvoices(null, unauthorized), /صلاحية مرفوضة/);
  }

  // Create finance entries (income, operating_expense, withdrawal) as SUPER_ADMIN
  const manualEntry = await LocalDataService.createFinanceEntry(
    {
      companyId: 'nex-aura',
      type: 'income',
      category: 'مشاريع',
      title: 'دفعة أولى مشروع تقني',
      amount: 15000,
      currency: 'EGP',
      date: '2026-03-05',
      status: 'paid',
    },
    superAdmin
  );
  const operatingEntry = await LocalDataService.createFinanceEntry(
    {
      companyId: 'nex-aura',
      type: 'operating_expense',
      category: 'تشغيل ومرافق',
      title: 'اشتراك خوادم سحابية',
      amount: 2000,
      currency: 'EGP',
      date: '2026-03-06',
      status: 'paid',
    },
    superAdmin
  );
  const withdrawalEntry = await LocalDataService.createFinanceEntry(
    {
      companyId: 'nex-aura',
      type: 'withdrawal',
      category: 'مسحوبات شخصية',
      title: 'مسحوبات الإدارة',
      reason: 'توزيع أرباح',
      employeeId: nexEmp.id,
      responsiblePerson: 'يوسف المدير',
      amount: 1500,
      currency: 'EGP',
      date: '2026-03-07',
      status: 'pending',
    },
    superAdmin
  );
  assert.equal(manualEntry.companyId, 'nex-aura');
  assert.equal(operatingEntry.type, 'operating_expense');
  assert.equal(withdrawalEntry.type, 'withdrawal');
  assert.equal(withdrawalEntry.employeeId, nexEmp.id);
  assert.equal(withdrawalEntry.disbursedAt, undefined);

  await LocalDataService.updateFinanceEntry(withdrawalEntry.id, { employeeId: '' }, superAdmin);
  const unlinkedWithdrawal = (await LocalDataService.getFinanceEntries('nex-aura', superAdmin)).find(
    e => e.id === withdrawalEntry.id
  );
  assert.equal(unlinkedWithdrawal?.employeeId, undefined);

  await LocalDataService.updateFinanceEntry(
    withdrawalEntry.id,
    { status: 'paid', employeeId: nexEmp.id },
    superAdmin
  );
  const disbursedWithdrawal = (await LocalDataService.getFinanceEntries('nex-aura', superAdmin)).find(
    e => e.id === withdrawalEntry.id
  );
  assert.ok(disbursedWithdrawal?.disbursedAt);
  assert.equal(disbursedWithdrawal?.employeeId, nexEmp.id);

  await LocalDataService.reviewFinanceEntry(operatingEntry.id, superAdmin, 'nex-aura');
  const reviewedOp = (await LocalDataService.getFinanceEntries('nex-aura', superAdmin)).find(
    e => e.id === operatingEntry.id
  );
  assert.equal(reviewedOp?.reviewedBy, superAdmin.id);
  assert.ok(reviewedOp?.reviewedAt);

  await LocalDataService.updateFinanceEntry(manualEntry.id, { amount: 18000 }, superAdmin);
  const loadedEntriesAfterEdit = await LocalDataService.getFinanceEntries('nex-aura', superAdmin);
  assert.equal(loadedEntriesAfterEdit.find(e => e.id === manualEntry.id)?.amount, 18000);

  // Fixed employee salary profiles (SUPER_ADMIN only) + optional sync of pending salaries
  await assert.rejects(
    () =>
      LocalDataService.upsertFinanceSalaryProfile(
        {
          companyId: 'ordark',
          employeeId: ordarkEmployeeActor.id,
          employeeName: ordarkEmployeeActor.displayName,
          baseSalary: 5000,
          currency: 'EGP',
        },
        companyAdminActor
      ),
    /صلاحية مرفوضة/
  );
  const initialSalaryProfile = await LocalDataService.upsertFinanceSalaryProfile(
    {
      companyId: 'nex-aura',
      employeeId: nexEmp.id,
      employeeName: nexEmp.displayName,
      baseSalary: 10000,
      currency: 'EGP',
      notes: 'الراتب الشهري الثابت المعتمد',
    },
    superAdmin
  );
  assert.equal(initialSalaryProfile.baseSalary, 10000);

  // Create salary and mark paid with sync -> creates 1 linked expense entry (no double counting on re-update)
  const salaryRecord = await LocalDataService.createFinanceSalary(
    {
      companyId: 'nex-aura',
      employeeId: nexEmp.id,
      employeeName: nexEmp.displayName,
      month: '2026-03',
      baseSalary: initialSalaryProfile.baseSalary,
      bonus: 2000,
      deductions: 500,
      currency: initialSalaryProfile.currency,
      status: 'pending',
    },
    superAdmin
  );
  assert.equal(salaryRecord.netSalary, 11500);

  // Editing fixed salary profile with syncPendingSalaries updates pending monthly salary record automatically
  await LocalDataService.upsertFinanceSalaryProfile(
    {
      companyId: 'nex-aura',
      employeeId: nexEmp.id,
      employeeName: nexEmp.displayName,
      baseSalary: 11000,
      currency: 'EGP',
    },
    superAdmin,
    { syncPendingSalaries: true }
  );
  const syncedPendingSalary = (await LocalDataService.getFinanceSalaries('nex-aura', superAdmin)).find(
    s => s.id === salaryRecord.id
  );
  assert.equal(syncedPendingSalary?.baseSalary, 11000);
  assert.equal(syncedPendingSalary?.netSalary, 12500);

  await LocalDataService.updateFinanceSalary(
    salaryRecord.id,
    { status: 'paid', paidAt: '2026-03-28' },
    superAdmin,
    { syncFinanceEntry: true }
  );
  await LocalDataService.updateFinanceSalary(
    salaryRecord.id,
    { bonus: 3000, status: 'paid' },
    superAdmin,
    { syncFinanceEntry: true }
  );
  const salarySyncedEntries = (await LocalDataService.getFinanceEntries('nex-aura', superAdmin)).filter(
    e => e.sourceType === 'salary' && e.sourceId === salaryRecord.id
  );
  assert.equal(salarySyncedEntries.length, 1);
  assert.equal(salarySyncedEntries[0].amount, 13500);

  // Create outgoing invoice and record partial + full payments -> updates 1 linked income entry (no double counting)
  const financeClient = await LocalDataService.createClient(
    {
      companyId: 'nex-aura',
      name: 'عميل الفواتير',
      clientType: 'company',
      phone: '0501234567',
      email: 'billing@client.sa',
      address: 'الرياض',
      status: 'active',
    },
    superAdmin
  );
  const invoiceRecord = await LocalDataService.createFinanceInvoice(
    {
      companyId: 'nex-aura',
      direction: 'outgoing',
      invoiceNumber: 'INV-2026-001',
      clientId: financeClient.id,
      clientName: financeClient.name,
      description: 'تطوير بوابة الدفع',
      issueDate: '2026-03-01',
      dueDate: '2026-03-15',
      items: [{ description: 'تطوير بوابة الدفع', quantity: 1, unitPrice: 20000 }],
      taxPercent: 10,
      amountPaid: 5000,
      currency: 'EGP',
      status: 'partial',
    },
    superAdmin,
    { syncFinanceEntry: true }
  );
  assert.equal(invoiceRecord.subtotal, 20000);
  assert.equal(invoiceRecord.total, 22000);

  await LocalDataService.updateFinanceInvoice(
    invoiceRecord.id,
    { amountPaid: 22000, status: 'paid' },
    superAdmin,
    { syncFinanceEntry: true }
  );
  const invoiceSyncedEntries = (await LocalDataService.getFinanceEntries('nex-aura', superAdmin)).filter(
    e => e.sourceType === 'invoice' && e.sourceId === invoiceRecord.id
  );
  assert.equal(invoiceSyncedEntries.length, 1);
  assert.equal(invoiceSyncedEntries[0].amount, 22000);

  // Incoming invoice without clientId syncs as operating_expense under 'فواتير واردة'
  const incomingBill = await LocalDataService.createFinanceInvoice(
    {
      companyId: 'nex-aura',
      direction: 'incoming',
      invoiceNumber: 'BILL-2026-001',
      clientName: 'مورد الخوادم',
      description: 'اشتراك البنية التحتية',
      issueDate: '2026-03-10',
      dueDate: '2026-03-20',
      items: [{ description: 'خوادم', quantity: 1, unitPrice: 4000 }],
      taxPercent: 0,
      amountPaid: 4000,
      paidAt: '2026-03-10',
      currency: 'EGP',
      status: 'paid',
    },
    superAdmin,
    { syncFinanceEntry: true }
  );
  const incomingSyncedEntries = (await LocalDataService.getFinanceEntries('nex-aura', superAdmin)).filter(
    e => e.sourceType === 'invoice' && e.sourceId === incomingBill.id
  );
  assert.equal(incomingSyncedEntries.length, 1);
  assert.equal(incomingSyncedEntries[0].type, 'operating_expense');
  assert.equal(incomingSyncedEntries[0].category, 'فواتير واردة');
  assert.equal(incomingSyncedEntries[0].amount, 4000);

  // Activity logs from finance actions never leak monetary amounts or salary/client numbers
  const postFinanceLogs = (await LocalDataService.getActivityLogs('nex-aura')).filter(l =>
    l.action.includes('Finance') || l.action.includes('Salary') || l.action.includes('Invoice')
  );
  assert.ok(postFinanceLogs.length >= 4);
  for (const log of postFinanceLogs) {
    assert.equal(/\d{3,}/.test(`${log.target} ${log.metadata || ''}`), false);
  }

  // Deleting salary & invoices cleans up linked finance entries
  await LocalDataService.deleteFinanceSalary(salaryRecord.id, superAdmin, 'nex-aura');
  await LocalDataService.deleteFinanceInvoice(invoiceRecord.id, superAdmin, 'nex-aura');
  await LocalDataService.deleteFinanceInvoice(incomingBill.id, superAdmin, 'nex-aura');
  await LocalDataService.deleteFinanceEntry(manualEntry.id, superAdmin, 'nex-aura');
  await LocalDataService.deleteFinanceEntry(operatingEntry.id, superAdmin, 'nex-aura');
  await LocalDataService.deleteFinanceEntry(withdrawalEntry.id, superAdmin, 'nex-aura');
  const remainingNexEntries = await LocalDataService.getFinanceEntries('nex-aura', superAdmin);
  assert.equal(remainingNexEntries.length, 0);

  // Fixed Recurring Monthly Expenses (إيجار، مرافق...) — SUPER_ADMIN only, duplicate-free monthly generation
  await assert.rejects(
    () =>
      LocalDataService.createFinanceFixedExpense(
        {
          companyId: 'nex-aura',
          title: 'إيجار غير مصرح',
          category: 'إيجار',
          entryType: 'operating_expense',
          amount: 10000,
          currency: 'EGP',
          dueDay: 1,
          isActive: true,
        },
        companyAdminActor
      ),
    /صلاحية مرفوضة/
  );

  const fixedRent = await LocalDataService.createFinanceFixedExpense(
    {
      companyId: 'nex-aura',
      title: 'إيجار المقر الإداري',
      category: 'إيجار',
      entryType: 'operating_expense',
      amount: 12000,
      currency: 'EGP',
      dueDay: 31,
      paymentMethod: 'تحويل بنكي',
      isActive: true,
    },
    superAdmin
  );
  const fixedPaused = await LocalDataService.createFinanceFixedExpense(
    {
      companyId: 'nex-aura',
      title: 'خدمة متوقفة',
      category: 'اشتراكات وبرامج',
      entryType: 'operating_expense',
      amount: 2000,
      currency: 'EGP',
      dueDay: 5,
      isActive: false,
    },
    superAdmin
  );

  // First generation for Feb 2026 creates 1 pending operating_expense clamped to 2026-02-28
  const gen1 = await LocalDataService.generateMonthlyFixedExpenses('2026-02', 'nex-aura', superAdmin);
  assert.equal(gen1.createdCount, 1);
  assert.equal(gen1.createdEntries[0].date, '2026-02-28');
  assert.equal(gen1.createdEntries[0].status, 'pending');
  assert.equal(gen1.createdEntries[0].sourceType, 'fixed_expense');
  assert.equal(gen1.createdEntries[0].sourceId, fixedRent.id);

  // Repeating generation for the same month does NOT duplicate entries
  const gen2 = await LocalDataService.generateMonthlyFixedExpenses('2026-02', 'nex-aura', superAdmin);
  assert.equal(gen2.createdCount, 0);
  assert.equal(gen2.skippedCount, 1);

  // Verify zero numeric leakage in activity logs including Fixed Expense actions
  const fixedLogs = (await LocalDataService.getActivityLogs('nex-aura')).filter(l =>
    l.action.includes('Fixed Expense')
  );
  assert.ok(fixedLogs.length >= 2);
  for (const log of fixedLogs) {
    assert.equal(/\d{3,}/.test(`${log.target} ${log.metadata || ''}`), false);
  }

  await LocalDataService.deleteFinanceEntry(gen1.createdEntries[0].id, superAdmin, 'nex-aura');
  await LocalDataService.deleteFinanceFixedExpense(fixedRent.id, superAdmin, 'nex-aura');
  await LocalDataService.deleteFinanceFixedExpense(fixedPaused.id, superAdmin, 'nex-aura');

  // Employee deletion (SUPER_ADMIN only) + cleanup of salary profile + self/primary admin guards
  await assert.rejects(() => LocalDataService.deleteUser(nexEmp.id, companyAdminActor), /صلاحية مرفوضة/);
  await assert.rejects(() => LocalDataService.deleteUser(superAdmin.id, superAdmin, superAdmin), /لا يمكن حذف/);
  await LocalDataService.deleteUser(nexEmp.id, superAdmin, nexEmp);
  assert.equal(await LocalDataService.getUserById(nexEmp.id), null);
  const remainingProfiles = await LocalDataService.getFinanceSalaryProfiles('nex-aura', superAdmin);
  assert.equal(remainingProfiles.some(p => p.employeeId === nexEmp.id), false);
});
