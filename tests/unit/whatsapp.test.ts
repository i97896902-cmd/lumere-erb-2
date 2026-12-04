import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TASK_PRIORITY_ARABIC,
  buildEmployeeLookupMap,
  buildTaskShareUrl,
  buildTaskWhatsAppMessage,
  buildWhatsAppUrl,
  findTaskAssigneeEmployee,
  normalizePhone,
} from '../../src/utils/whatsapp';
import type { TaskPriority, User } from '../../src/types';

function hasLoneSurrogate(str: string): boolean {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = str.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

test('normalizePhone normalizes Egyptian, Arabic-Indic, and international formats cleanly', () => {
  assert.deepEqual(normalizePhone('01012345678'), {
    ok: true,
    e164Digits: '201012345678',
    display: '+201012345678',
  });

  assert.deepEqual(normalizePhone('+201012345678'), {
    ok: true,
    e164Digits: '201012345678',
    display: '+201012345678',
  });

  assert.deepEqual(normalizePhone('00201012345678'), {
    ok: true,
    e164Digits: '201012345678',
    display: '+201012345678',
  });

  assert.deepEqual(normalizePhone('0020 101 234 5678'), {
    ok: true,
    e164Digits: '201012345678',
    display: '+201012345678',
  });

  // Arabic-Indic digits with formatting dashes
  assert.deepEqual(normalizePhone('٠١٠١٢٣٤٥٦٧٨'), {
    ok: true,
    e164Digits: '201012345678',
    display: '+201012345678',
  });
  assert.deepEqual(normalizePhone('٠١١-٢٣٤٥-٦٧٨٩'), {
    ok: true,
    e164Digits: '201123456789',
    display: '+201123456789',
  });

  // Stray zero after country code
  assert.deepEqual(normalizePhone('+2001012345678'), {
    ok: true,
    e164Digits: '201012345678',
    display: '+201012345678',
  });

  // Egyptian mobile missing leading 0
  assert.deepEqual(normalizePhone('1012345678'), {
    ok: true,
    e164Digits: '201012345678',
    display: '+201012345678',
  });

  // Valid foreign number (US)
  assert.deepEqual(normalizePhone('+14155552671'), {
    ok: true,
    e164Digits: '14155552671',
    display: '+14155552671',
  });

  // Invalid inputs
  assert.deepEqual(normalizePhone('12345'), { ok: false });
  assert.deepEqual(normalizePhone(''), { ok: false });
  assert.deepEqual(normalizePhone('   '), { ok: false });
  assert.deepEqual(normalizePhone('abc12345'), { ok: false });
  assert.deepEqual(normalizePhone('01912345678'), { ok: false });
});

test('buildTaskWhatsAppMessage formats all fields and omits missing optional lines without "undefined"', () => {
  const fullMessage = buildTaskWhatsAppMessage(
    {
      title: 'مراجعة الحملة الإعلانية',
      description: 'يرجى مراجعة التصميم النهائي قبل الإطلاق',
      deadline: '2026-05-09',
      priority: 'High',
      assignedToName: 'سارة علي',
      assignedToEmail: 'sara@lumere.com',
      projectName: 'حملة الصيف',
      createdByName: 'المدير القديم',
    },
    {
      assignerName: 'أحمد حسن',
      taskUrl: 'https://erp.lumere.com/tasks?task=TSK-42',
    }
  );

  assert.ok(fullMessage.includes('السلام عليكم سارة علي،'));
  assert.ok(fullMessage.includes('عندك مهمة جديدة من أحمد حسن:'));
  assert.ok(fullMessage.includes('📌 المهمة: مراجعة الحملة الإعلانية'));
  assert.ok(fullMessage.includes('📝 التفاصيل: يرجى مراجعة التصميم النهائي قبل الإطلاق'));
  assert.ok(fullMessage.includes('📅 الموعد النهائي: '));
  assert.ok(fullMessage.includes('⚡ الأولوية: عالية'));
  assert.ok(fullMessage.includes('📁 المشروع: حملة الصيف'));
  assert.ok(fullMessage.includes('🔗 الرابط: https://erp.lumere.com/tasks?task=TSK-42'));
  assert.ok(fullMessage.includes('لو في أي استفسار كلمني. بالتوفيق 🙏'));
  assert.equal(fullMessage.includes('undefined'), false);

  // Missing description, project, link
  const minimalMessage = buildTaskWhatsAppMessage(
    {
      title: 'تحديث التقرير الأسبوعي',
      description: '   ',
      deadline: '2026-06-15',
      priority: 'Urgent',
      assignedToName: 'كريم محمد',
      assignedToEmail: 'karim@lumere.com',
      projectName: undefined,
      createdByName: 'منى طارق',
    },
    {
      assignerName: '',
    }
  );

  assert.ok(minimalMessage.includes('عندك مهمة جديدة من منى طارق:'));
  assert.ok(minimalMessage.includes('📌 المهمة: تحديث التقرير الأسبوعي'));
  assert.ok(minimalMessage.includes('⚡ الأولوية: عاجلة'));
  assert.equal(minimalMessage.includes('📝 التفاصيل:'), false);
  assert.equal(minimalMessage.includes('📁 المشروع:'), false);
  assert.equal(minimalMessage.includes('🔗 الرابط:'), false);
  assert.equal(minimalMessage.includes('undefined'), false);
});

test('buildTaskWhatsAppMessage maps all priorities and truncates descriptions > 300 code points safely', () => {
  const priorities: TaskPriority[] = ['Low', 'Medium', 'High', 'Urgent'];
  for (const p of priorities) {
    const msg = buildTaskWhatsAppMessage(
      {
        title: 'مهمة',
        description: '',
        deadline: '2026-07-01',
        priority: p,
        assignedToName: 'أحمد',
        assignedToEmail: '',
        createdByName: 'مدير',
      },
      { assignerName: 'مدير' }
    );
    assert.ok(msg.includes(`⚡ الأولوية: ${TASK_PRIORITY_ARABIC[p]}`));
  }

  // 299 ASCII chars + surrogate pair emoji 🚀 + extra chars (emoji lands right on boundary 300)
  const desc = `${'a'.repeat(299)}🚀${'b'.repeat(40)}`;
  const msg = buildTaskWhatsAppMessage(
    {
      title: 'اختبار الإيموجي',
      description: desc,
      deadline: '2026-07-01',
      priority: 'Medium',
      assignedToName: 'أحمد',
      assignedToEmail: '',
      createdByName: 'مدير',
    },
    { assignerName: 'مدير' }
  );

  assert.equal(hasLoneSurrogate(msg), false);
  const descLine = msg.split('\n').find(l => l.startsWith('📝 التفاصيل: '));
  assert.ok(descLine);
  assert.ok(descLine!.endsWith('…'));
  assert.ok(descLine!.includes('🚀'));
});

test('buildWhatsAppUrl encodes cleanly and keeps URL <= 2000 chars even with huge message & emojis', () => {
  const shortMsg = buildTaskWhatsAppMessage(
    {
      title: 'مهمة قصيرة',
      description: 'مراجعة سريعة',
      deadline: '2026-08-01',
      priority: 'Low',
      assignedToName: 'يوسف',
      assignedToEmail: '',
      createdByName: 'علي',
    },
    { assignerName: 'علي', taskUrl: 'https://erp.lumere.com/tasks?task=12' }
  );

  const shortUrl = buildWhatsAppUrl('201012345678', shortMsg);
  assert.ok(shortUrl.startsWith('https://wa.me/201012345678?text='));
  assert.equal(/\s/.test(shortUrl), false);
  assert.equal(decodeURIComponent(shortUrl.split('?text=')[1]), shortMsg);
  assert.ok(shortUrl.length <= 2000);

  // Huge message with lots of Arabic + emojis + very long link
  const hugeMsg = buildTaskWhatsAppMessage(
    {
      title: 'مهمة طويلة جداً '.repeat(12),
      description: 'تفاصيل مطولة مع إيموجي 🚀🔥✨ '.repeat(25),
      deadline: '2026-09-10',
      priority: 'Urgent',
      assignedToName: 'مصطفى عبد الرحمن',
      assignedToEmail: '',
      projectName: 'مشروع إعادة بناء المنصة الكاملة للعملاء',
      createdByName: 'أحمد',
    },
    {
      assignerName: 'أحمد',
      taskUrl: `https://erp.lumere.com/tasks?task=${'very-long-id-'.repeat(30)}`,
    }
  );

  const cappedUrl = buildWhatsAppUrl('201012345678', hugeMsg);
  assert.ok(cappedUrl.startsWith('https://wa.me/201012345678?text='));
  assert.ok(cappedUrl.length <= 2000, `Expected <= 2000, got ${cappedUrl.length}`);
  const decoded = decodeURIComponent(cappedUrl.split('?text=')[1]);
  assert.equal(hasLoneSurrogate(decoded), false);
});

test('buildTaskShareUrl and employee lookup map resolve route URLs and assignees cleanly', () => {
  assert.equal(
    buildTaskShareUrl('TSK-99', 'https://erp.lumere.com/'),
    'https://erp.lumere.com/tasks?task=TSK-99'
  );
  assert.equal(buildTaskShareUrl(undefined, 'https://erp.lumere.com'), 'https://erp.lumere.com/tasks');

  const employees: User[] = [
    {
      id: 'doc-1',
      uid: 'auth-uid-1',
      email: 'Nour.Adel@Lumere.com',
      displayName: 'نور عادل',
      role: 'EMPLOYEE',
      companyId: 'lumere',
      department: 'التسويق',
      position: 'أخصائي',
      status: 'active',
      joinedDate: '2026-01-01',
      phone: '+201012345678',
    },
  ];

  const map = buildEmployeeLookupMap(employees);
  assert.equal(findTaskAssigneeEmployee({ assignedTo: 'doc-1', assignedToEmail: '' }, map)?.id, 'doc-1');
  assert.equal(findTaskAssigneeEmployee({ assignedTo: 'auth-uid-1', assignedToEmail: '' }, map)?.id, 'doc-1');
  assert.equal(
    findTaskAssigneeEmployee({ assignedTo: 'stale-id', assignedToEmail: '  nour.adel@lumere.com ' }, map)?.id,
    'doc-1'
  );
  assert.equal(findTaskAssigneeEmployee({ assignedTo: 'unknown', assignedToEmail: 'x@y.com' }, map), undefined);
});
