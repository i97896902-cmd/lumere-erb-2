import { Task, TaskPriority, TaskStatus, User } from '../types';
import { TAB_ROUTE_PATHS } from './navigation';

export interface NormalizedPhoneResult {
  ok: boolean;
  e164Digits?: string;
  display?: string;
}

export interface TaskWhatsAppMessageContext {
  assignerName: string;
  projectName?: string;
  taskUrl?: string;
}

export const TASK_PRIORITY_ARABIC: Record<TaskPriority, string> = {
  Low: 'منخفضة',
  Medium: 'متوسطة',
  High: 'عالية',
  Urgent: 'عاجلة',
};

export const TASK_STATUS_ARABIC: Record<TaskStatus, string> = {
  Pending: 'قيد الانتظار',
  'In Progress': 'قيد التنفيذ',
  Review: 'بانتظار الاعتماد',
  Completed: 'مكتملة',
  Rejected: 'مرفوضة',
  Cancelled: 'ملغاة',
};

const MAX_WHATSAPP_URL_LENGTH = 2000;
const MAX_DESCRIPTION_CODE_POINTS = 300;
const DESCRIPTION_LINE_PREFIX = '📝 التفاصيل: ';
const LINK_LINE_PREFIX = '🔗 الرابط: ';

/**
 * Converts Arabic-Indic (٠-٩) and Eastern Arabic-Indic (۰-۹) digits to ASCII 0-9.
 */
function convertArabicDigitsToAscii(value: string): string {
  return value
    .replace(/[٠-٩]/g, ch => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, ch => String(ch.charCodeAt(0) - 0x06f0));
}

/**
 * Truncates text by Unicode code points so emojis / surrogate pairs are never split.
 */
function truncateByCodePoints(text: string, maxCodePoints: number, ellipsis = '…'): string {
  const codePoints = Array.from(text);
  if (codePoints.length <= maxCodePoints) {
    return text;
  }
  const sliced = codePoints.slice(0, Math.max(0, maxCodePoints)).join('').trimEnd();
  return `${sliced}${ellipsis}`;
}

/**
 * Normalizes a raw phone number into E.164 digits suitable for `https://wa.me/{digits}`
 * and a clean `+` prefixed international display string.
 */
export function normalizePhone(
  raw: string,
  defaultCountryCode = '20'
): NormalizedPhoneResult {
  if (!raw || typeof raw !== 'string') {
    return { ok: false };
  }

  const ascii = convertArabicDigitsToAscii(raw);
  // Strip spaces, dashes, parentheses, dots
  let cleaned = ascii.replace(/[\s\-().\u200E\u200F\u202A-\u202E]/g, '').trim();
  if (!cleaned) {
    return { ok: false };
  }

  const cleanDefaultCountry = convertArabicDigitsToAscii(defaultCountryCode).replace(/\D/g, '') || '20';

  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  const hasPlus = cleaned.startsWith('+');
  const rawDigits = hasPlus ? cleaned.slice(1) : cleaned;

  if (!/^\d+$/.test(rawDigits)) {
    return { ok: false };
  }

  let digits = rawDigits;

  if (hasPlus) {
    // Strip stray 0 after country code (e.g. +200101... -> 20101...)
    if (digits.startsWith(`${cleanDefaultCountry}0`)) {
      digits = cleanDefaultCountry + digits.slice(cleanDefaultCountry.length + 1);
    } else if (cleanDefaultCountry !== '20' && digits.startsWith('200')) {
      digits = `20${digits.slice(3)}`;
    }
  } else if (digits.startsWith('0')) {
    // Local format e.g. 01012345678 (11 digits) -> 201012345678
    digits = `${cleanDefaultCountry}${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith('1') && cleanDefaultCountry === '20') {
    // Egypt mobile missing leading 0: 1012345678 -> 201012345678
    digits = `20${digits}`;
  } else if (digits.startsWith(`${cleanDefaultCountry}0`)) {
    digits = cleanDefaultCountry + digits.slice(cleanDefaultCountry.length + 1);
  }

  // E.164 requires 8-15 digits and no leading zero
  if (digits.length < 8 || digits.length > 15 || digits.startsWith('0')) {
    return { ok: false };
  }

  // Egyptian numbers must be valid Egyptian mobile numbers: ^201[0125]\d{8}$
  if (digits.startsWith('20') && !/^201[0125]\d{8}$/.test(digits)) {
    return { ok: false };
  }

  return {
    ok: true,
    e164Digits: digits,
    display: `+${digits}`,
  };
}

/**
 * Formats YYYY-MM-DD (or ISO date) as DD/MM/YYYY using Arabic locale.
 */
function formatTaskDeadlineArabic(deadline?: string): string {
  const raw = (deadline || '').trim();
  if (!raw) return '';

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  const parsed = isoMatch
    ? new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
    : new Date(raw);

  if (Number.isNaN(parsed.getTime())) {
    return raw;
  }

  try {
    return new Intl.DateTimeFormat('ar-EG', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(parsed);
  } catch {
    const dd = String(parsed.getDate()).padStart(2, '0');
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const yyyy = parsed.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
}

/**
 * Builds the pre-filled Arabic WhatsApp message for an assigned task.
 * Pure function: omits empty fields and never outputs "undefined".
 */
export function buildTaskWhatsAppMessage(
  task: Pick<
    Task,
    'title' | 'description' | 'deadline' | 'priority' | 'assignedToName' | 'assignedToEmail' | 'projectName' | 'createdByName'
  >,
  ctx: TaskWhatsAppMessageContext
): string {
  const employeeName = (task.assignedToName || '').trim() || 'زميلنا العزيز';
  const assignerName = (ctx.assignerName || task.createdByName || '').trim() || 'الإدارة';

  const lines: string[] = [];

  const cleanTitle = (task.title || '').trim();
  if (cleanTitle) {
    lines.push(`📌 المهمة: ${cleanTitle}`);
  }

  const cleanDesc = (task.description || '').trim();
  if (cleanDesc) {
    const trimmedDesc = truncateByCodePoints(cleanDesc, MAX_DESCRIPTION_CODE_POINTS, '…');
    lines.push(`${DESCRIPTION_LINE_PREFIX}${trimmedDesc}`);
  }

  const formattedDeadline = formatTaskDeadlineArabic(task.deadline);
  if (formattedDeadline) {
    lines.push(`📅 الموعد النهائي: ${formattedDeadline}`);
  }

  const priorityLabel = TASK_PRIORITY_ARABIC[task.priority];
  if (priorityLabel) {
    lines.push(`⚡ الأولوية: ${priorityLabel}`);
  }

  const projectName = (ctx.projectName ?? task.projectName ?? '').trim();
  if (projectName) {
    lines.push(`📁 المشروع: ${projectName}`);
  }

  const taskUrl = (ctx.taskUrl || '').trim();
  if (taskUrl) {
    lines.push(`${LINK_LINE_PREFIX}${taskUrl}`);
  }

  const header = `السلام عليكم ${employeeName}،\nعندك مهمة جديدة من ${assignerName}:`;
  const footer = 'لو في أي استفسار كلمني. بالتوفيق 🙏';

  if (lines.length === 0) {
    return `${header}\n\n${footer}`;
  }

  return `${header}\n\n${lines.join('\n')}\n\n${footer}`;
}

/**
 * Builds the `https://wa.me/{digits}?text={encoded}` URL while ensuring total URL length stays
 * under ~2000 characters by shortening description first, then dropping link, never splitting emojis.
 */
export function buildWhatsAppUrl(e164Digits: string, message: string): string {
  const digits = convertArabicDigitsToAscii(e164Digits || '').replace(/\D/g, '');
  const baseUrl = `https://wa.me/${digits}?text=`;

  const makeUrl = (msg: string): string => `${baseUrl}${encodeURIComponent(msg)}`;

  let candidate = message || '';
  if (makeUrl(candidate).length <= MAX_WHATSAPP_URL_LENGTH) {
    return makeUrl(candidate);
  }

  // Step 1: Shorten description line first using binary search over code points
  const lines = candidate.split('\n');
  const descIdx = lines.findIndex(line => line.startsWith(DESCRIPTION_LINE_PREFIX));
  if (descIdx !== -1) {
    const originalDesc = lines[descIdx].slice(DESCRIPTION_LINE_PREFIX.length);
    const descCodePoints = Array.from(originalDesc);
    let low = 0;
    let high = descCodePoints.length;
    let bestLine: string | null = null;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const nextLine =
        mid === 0
          ? null
          : `${DESCRIPTION_LINE_PREFIX}${descCodePoints.slice(0, mid).join('').trimEnd()}…`;
      const trialLines =
        nextLine === null
          ? lines.filter((_, i) => i !== descIdx)
          : lines.map((l, i) => (i === descIdx ? nextLine : l));
      const trialMsg = trialLines.join('\n');
      if (makeUrl(trialMsg).length <= MAX_WHATSAPP_URL_LENGTH) {
        bestLine = nextLine;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    if (bestLine !== null) {
      candidate = lines.map((l, i) => (i === descIdx ? bestLine! : l)).join('\n');
      if (makeUrl(candidate).length <= MAX_WHATSAPP_URL_LENGTH) {
        return makeUrl(candidate);
      }
    } else {
      // Remove description completely if even 1 char exceeded budget, or keep short fallback after dropping link
      const withoutLink = lines.filter(l => !l.startsWith(LINK_LINE_PREFIX));
      const linkWasPresent = withoutLink.length !== lines.length;
      if (linkWasPresent) {
        const descIdx2 = withoutLink.findIndex(l => l.startsWith(DESCRIPTION_LINE_PREFIX));
        if (descIdx2 !== -1) {
          let l2 = 0;
          let h2 = descCodePoints.length;
          let best2: string | null = null;
          while (l2 <= h2) {
            const m2 = Math.floor((l2 + h2) / 2);
            const nextL =
              m2 === 0
                ? null
                : `${DESCRIPTION_LINE_PREFIX}${descCodePoints.slice(0, m2).join('').trimEnd()}…`;
            const trial =
              nextL === null
                ? withoutLink.filter((_, i) => i !== descIdx2)
                : withoutLink.map((l, i) => (i === descIdx2 ? nextL : l));
            if (makeUrl(trial.join('\n')).length <= MAX_WHATSAPP_URL_LENGTH) {
              best2 = nextL;
              l2 = m2 + 1;
            } else {
              h2 = m2 - 1;
            }
          }
          candidate =
            best2 === null
              ? withoutLink.filter((_, i) => i !== descIdx2).join('\n')
              : withoutLink.map((l, i) => (i === descIdx2 ? best2! : l)).join('\n');
          if (makeUrl(candidate).length <= MAX_WHATSAPP_URL_LENGTH) {
            return makeUrl(candidate);
          }
        }
      } else {
        candidate = lines.filter((_, i) => i !== descIdx).join('\n');
      }
    }
  }

  // Step 2: Drop the link line if still over budget
  const withoutLinkMsg = candidate
    .split('\n')
    .filter(line => !line.startsWith(LINK_LINE_PREFIX))
    .join('\n');
  if (makeUrl(withoutLinkMsg).length <= MAX_WHATSAPP_URL_LENGTH) {
    return makeUrl(withoutLinkMsg);
  }
  candidate = withoutLinkMsg;

  // Step 3: Final code-point safe truncation so URL never exceeds MAX_WHATSAPP_URL_LENGTH
  const msgCodePoints = Array.from(candidate);
  let low = 0;
  let high = msgCodePoints.length;
  let bestMsg = '';

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const slice = msgCodePoints.slice(0, mid).join('').trimEnd();
    const trial = mid < msgCodePoints.length && slice ? `${slice}…` : slice;
    if (makeUrl(trial).length <= MAX_WHATSAPP_URL_LENGTH) {
      bestMsg = trial;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return makeUrl(bestMsg);
}

/**
 * Builds the task route URL using the existing `TAB_ROUTE_PATHS.tasks` route.
 */
export function buildTaskShareUrl(taskId?: string, origin?: string): string | undefined {
  const resolvedOrigin =
    origin ?? (typeof window !== 'undefined' && window.location ? window.location.origin : '');
  if (!resolvedOrigin) return undefined;
  const cleanOrigin = resolvedOrigin.replace(/\/+$/, '');
  const tasksRoute = TAB_ROUTE_PATHS.tasks;
  if (taskId && taskId.trim()) {
    return `${cleanOrigin}${tasksRoute}?task=${encodeURIComponent(taskId.trim())}`;
  }
  return `${cleanOrigin}${tasksRoute}`;
}

/**
 * Builds an O(1) lookup map of employees by id, uid, and normalized email.
 */
export function buildEmployeeLookupMap(employees: User[]): Map<string, User> {
  const map = new Map<string, User>();
  for (const emp of employees) {
    if (emp.id) map.set(emp.id, emp);
    if (emp.uid) map.set(emp.uid, emp);
    if (emp.email) map.set(emp.email.trim().toLowerCase(), emp);
  }
  return map;
}

/**
 * Looks up the primary assignee from a pre-built employee map:
 * matches `task.assignedTo` against employee id/uid, then falls back to `task.assignedToEmail`.
 */
export function findTaskAssigneeEmployee(
  task: Pick<Task, 'assignedTo' | 'assignedToEmail'>,
  lookup: Map<string, User>
): User | undefined {
  if (task.assignedTo) {
    const byId = lookup.get(task.assignedTo);
    if (byId) return byId;
  }
  if (task.assignedToEmail) {
    const byEmail = lookup.get(task.assignedToEmail.trim().toLowerCase());
    if (byEmail) return byEmail;
  }
  return undefined;
}
