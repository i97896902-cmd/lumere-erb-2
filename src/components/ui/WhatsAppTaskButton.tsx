import React, { useMemo } from 'react';
import { Task, User } from '../../types';
import {
  buildTaskShareUrl,
  buildTaskWhatsAppMessage,
  buildWhatsAppUrl,
  normalizePhone,
} from '../../utils/whatsapp';

export interface WhatsAppTaskButtonProps {
  task: Task;
  employee?: User;
  assignerName: string;
  variant: 'icon' | 'full';
  size?: 'sm' | 'md';
  label?: string;
  className?: string;
}

const HIDDEN_STATUSES = new Set(['Completed', 'Cancelled', 'Rejected']);
const INVALID_PHONE_TOOLTIP = 'لا يوجد رقم هاتف صالح للموظف. أضفه من صفحة الموظفين';

function WhatsAppBrandIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5l-1.406 5.156 5.281-1.375c1.469.797 3.109 1.219 4.75 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.516.078-1.172.109-1.891-.125-.438-.141-1-.328-1.719-.641-3.016-1.297-4.984-4.344-5.141-4.547-.141-.203-1.219-1.625-1.219-3.094 0-1.469.766-2.188 1.047-2.484.266-.297.594-.375.797-.375.203 0 .391.016.563.016.188 0 .438-.078.688.516.25.609.859 2.094.938 2.25.078.141.125.313.031.516-.094.203-.141.328-.297.5-.156.172-.313.391-.453.516-.156.156-.313.328-.141.625.172.313.781 1.281 1.672 2.078 1.156 1.031 2.125 1.344 2.422 1.5.297.141.484.125.656-.078.172-.203.75-.875.953-1.172.203-.297.406-.25.672-.156.281.109 1.75.828 2.047.984.297.141.5.219.578.344.078.125.078.734-.172 1.438z" />
    </svg>
  );
}

export function WhatsAppTaskButton({
  task,
  employee,
  assignerName,
  variant,
  size = 'sm',
  label = 'إرسال عبر واتساب',
  className = '',
}: WhatsAppTaskButtonProps) {
  const normalized = useMemo(
    () => (employee?.phone ? normalizePhone(employee.phone) : { ok: false }),
    [employee?.phone]
  );

  const whatsAppHref = useMemo(() => {
    if (!normalized.ok || !normalized.e164Digits) return null;
    const taskUrl = buildTaskShareUrl(task.id);
    const message = buildTaskWhatsAppMessage(task, {
      assignerName,
      projectName: task.projectName,
      taskUrl,
    });
    return buildWhatsAppUrl(normalized.e164Digits, message);
  }, [normalized.ok, normalized.e164Digits, task, assignerName]);

  if (HIDDEN_STATUSES.has(task.status)) {
    return null;
  }

  // State C: no assignee or assignee record not found
  if (!task.assignedTo || !employee) {
    return null;
  }

  const assigneeName = (employee.displayName || task.assignedToName || 'الموظف').trim();

  const stopRowInteraction = (e: React.MouseEvent) => {
    e.stopPropagation();
  };

  // State B: Missing or invalid phone number -> visible disabled gray button with tooltip reason
  if (!normalized.ok || !whatsAppHref) {
    const disabledClasses =
      variant === 'icon'
        ? `inline-flex items-center justify-center min-w-[40px] min-h-[40px] w-10 h-10 rounded-full bg-slate-100 text-slate-400 border border-slate-200/80 cursor-not-allowed shrink-0 ${className}`
        : `inline-flex items-center justify-center gap-2 min-h-[40px] rounded-full bg-slate-100 text-slate-400 border border-slate-200/80 font-semibold cursor-not-allowed shrink-0 whitespace-nowrap ${
            size === 'md' ? 'text-xs sm:text-sm px-5 py-2.5' : 'text-xs px-4 py-2'
          } ${className}`;

    return (
      <button
        type="button"
        aria-disabled="true"
        aria-label={INVALID_PHONE_TOOLTIP}
        title={INVALID_PHONE_TOOLTIP}
        onClick={e => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onMouseDown={stopRowInteraction}
        className={disabledClasses}
      >
        <WhatsAppBrandIcon className={variant === 'icon' ? 'w-4 h-4' : 'w-4 h-4 shrink-0'} />
        {variant === 'full' && <span>{label}</span>}
      </button>
    );
  }

  // State A: Valid phone -> WhatsApp-green <a> link opening wa.me synchronously
  const validTooltip = `إرسال المهمة عبر واتساب إلى ${assigneeName}`;
  const activeClasses =
    variant === 'icon'
      ? `inline-flex items-center justify-center min-w-[40px] min-h-[40px] w-10 h-10 rounded-full bg-[#25D366]/12 hover:bg-[#25D366] text-[#128C7E] hover:text-white border border-[#25D366]/35 transition-colors shrink-0 cursor-pointer ${className}`
      : `inline-flex items-center justify-center gap-2 min-h-[40px] rounded-full bg-[#25D366] hover:bg-[#1EBE5D] active:bg-[#128C7E] text-white font-semibold shadow-[0_1px_2px_rgba(37,211,102,0.25)] transition-colors shrink-0 whitespace-nowrap cursor-pointer ${
          size === 'md' ? 'text-xs sm:text-sm px-5 py-2.5' : 'text-xs px-4 py-2'
        } ${className}`;

  return (
    <a
      href={whatsAppHref}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={validTooltip}
      title={validTooltip}
      onClick={stopRowInteraction}
      onMouseDown={stopRowInteraction}
      className={activeClasses}
    >
      <WhatsAppBrandIcon className={variant === 'icon' ? 'w-[18px] h-[18px]' : 'w-4 h-4 shrink-0'} />
      {variant === 'full' && <span>{label}</span>}
    </a>
  );
}
