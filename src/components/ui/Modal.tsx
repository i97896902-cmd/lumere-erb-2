import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl';
}

export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = '2xl',
}: ModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const maxWidthClass = {
    sm: 'sm:max-w-sm',
    md: 'sm:max-w-md',
    lg: 'sm:max-w-lg',
    xl: 'sm:max-w-xl',
    '2xl': 'sm:max-w-2xl',
    '3xl': 'sm:max-w-3xl',
    '4xl': 'sm:max-w-4xl',
  }[maxWidth];

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto" dir="rtl">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Bottom sheet on mobile (< sm), centered dialog on desktop */}
      <div className="relative z-10 flex min-h-full items-end sm:items-center justify-center p-0 sm:p-6 text-center pointer-events-none">
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className={`w-full ${maxWidthClass} pointer-events-auto rounded-t-3xl sm:rounded-3xl bg-white text-right align-middle shadow-2xl border border-slate-200/80 overflow-hidden max-h-[92dvh] sm:max-h-[90vh] flex flex-col`}
          onClick={e => e.stopPropagation()}
        >
          {/* Mobile grab handle */}
          <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto mt-2.5 mb-0.5 shrink-0 sm:hidden" />

          {/* Header */}
          <div className="flex items-start justify-between px-5 sm:px-6 pt-4 sm:pt-5 pb-3.5 sm:pb-4 bg-white border-b border-slate-100 shrink-0">
            <div>
              <h3 className="text-lg font-extrabold text-zinc-900">{title}</h3>
              {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full w-9 h-9 flex items-center justify-center bg-[#F1F3F5] text-slate-500 hover:bg-slate-200 hover:text-zinc-900 transition-colors cursor-pointer shrink-0"
              aria-label="إغلاق النافذة"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Content */}
          <div className="px-5 sm:px-6 py-4 sm:py-5 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-5 overflow-y-auto flex-1 text-zinc-900">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
