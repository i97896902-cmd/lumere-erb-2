import React, { useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../../hooks/usePWAInstall';

interface IOSInstallGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  isNonSafariIOSBrowser: boolean;
}

export function IOSInstallGuideModal({
  isOpen,
  onClose,
  isNonSafariIOSBrowser,
}: IOSInstallGuideModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" dir="rtl">
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="تثبيت التطبيق على iPhone و iPad"
        className="relative z-10 w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-white border border-slate-200/80 shadow-2xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-6 space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto -mt-1 sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <img
              src="/apple-touch-icon.png"
              alt="Luméré"
              className="w-11 h-11 rounded-2xl border border-slate-200 object-cover shrink-0"
            />
            <div>
              <h3 className="text-base font-extrabold text-slate-900">تثبيت Luméré على آيفون</h3>
              <p className="text-xs text-slate-500">يعمل كتطبيق مستقل على الشاشة الرئيسية</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#F1F3F5] text-slate-500 hover:bg-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isNonSafariIOSBrowser && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200/80 text-xs text-amber-800 leading-relaxed">
            أنت تتصفح الآن من متصفح أو تطبيق آخر. لتثبيت التطبيق على آيفون، افتح هذا الرابط في متصفح{' '}
            <strong>Safari</strong> أولاً.
          </div>
        )}

        <ol className="space-y-3 text-xs text-slate-700">
          <li className="flex items-center gap-3 p-3 rounded-2xl bg-[#F8F9FA]">
            <span className="w-8 h-8 rounded-xl bg-[#E8F8EE] text-[#15803D] flex items-center justify-center shrink-0">
              <Share className="w-4 h-4" />
            </span>
            <span className="leading-relaxed">
              اضغط على زر <strong>المشاركة (Share)</strong> في شريط متصفح Safari.
            </span>
          </li>
          <li className="flex items-center gap-3 p-3 rounded-2xl bg-[#F8F9FA]">
            <span className="w-8 h-8 rounded-xl bg-[#E8F8EE] text-[#15803D] flex items-center justify-center shrink-0">
              <PlusSquare className="w-4 h-4" />
            </span>
            <span className="leading-relaxed">
              مرّر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
            </span>
          </li>
          <li className="flex items-center gap-3 p-3 rounded-2xl bg-[#F8F9FA]">
            <span className="w-8 h-8 rounded-xl bg-[#22C55E] text-white font-bold flex items-center justify-center shrink-0">
              ✓
            </span>
            <span className="leading-relaxed">
              اضغط <strong>إضافة (Add)</strong> ليظهر التطبيق بأيقونة Luméré على جهازك.
            </span>
          </li>
        </ol>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-full bg-[#18181B] hover:bg-neutral-800 text-white text-xs font-bold transition-colors cursor-pointer"
        >
          حسناً، فهمت
        </button>
      </div>
    </div>
  );
}

interface PWAInstallButtonProps {
  variant?: 'menu' | 'pill' | 'settings';
  onActionDone?: () => void;
}

export function PWAInstallButton({ variant = 'menu', onActionDone }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isNonSafariIOSBrowser, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!isInstallable && !isIOS)) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      onActionDone?.();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  if (variant === 'pill') {
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex items-center gap-2 rounded-full bg-white border border-slate-200/80 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-[#16A34A]" />
          <span>{isInstallable ? 'تثبيت تطبيق Luméré' : 'تثبيت على آيفون / iPad'}</span>
        </button>
        <IOSInstallGuideModal
          isOpen={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          isNonSafariIOSBrowser={isNonSafariIOSBrowser}
        />
      </>
    );
  }

  if (variant === 'settings') {
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex items-center gap-2 rounded-full bg-[#22C55E] hover:bg-[#16A34A] px-5 py-2.5 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer"
        >
          <Smartphone className="w-4 h-4" />
          <span>{isInstallable ? 'تثبيت التطبيق الآن (Android / Chrome)' : 'خطوات التثبيت على iPhone'}</span>
        </button>
        <IOSInstallGuideModal
          isOpen={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          isNonSafariIOSBrowser={isNonSafariIOSBrowser}
        />
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold text-[#14532D] bg-[#E8F8EE] hover:bg-[#DCFCE7] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-[#22C55E] text-white flex items-center justify-center shrink-0">
            <Download className="w-3.5 h-3.5" />
          </span>
          <span className="truncate">
            {isInstallable ? 'تثبيت التطبيق (Android)' : 'تثبيت التطبيق (iPhone)'}
          </span>
        </div>
      </button>
      <IOSInstallGuideModal
        isOpen={showIOSGuide}
        onClose={() => setShowIOSGuide(false)}
        isNonSafariIOSBrowser={isNonSafariIOSBrowser}
      />
    </>
  );
}

export function PWAInstallBanner() {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isNonSafariIOSBrowser,
    isBannerDismissed,
    dismissBanner,
    install,
  } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || isBannerDismissed || (!isInstallable && !isIOS)) {
    return null;
  }

  const handleAction = async () => {
    if (isInstallable) {
      await install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <div
        className="fixed bottom-[4.75rem] inset-x-3 z-30 lg:bottom-5 lg:inset-x-auto lg:left-5 lg:w-96 flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 backdrop-blur-md p-3 shadow-lg"
        role="region"
        aria-label="تثبيت تطبيق Luméré"
        dir="rtl"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/pwa-192x192.png"
            alt="Luméré"
            className="w-9 h-9 rounded-xl border border-slate-200/80 object-cover shrink-0"
          />
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 truncate">تثبيت تطبيق Luméré</p>
            <p className="text-[11px] text-slate-500 truncate">
              {isInstallable ? 'وصول سريع وتجربة تطبيق أصلية' : 'أضف التطبيق إلى شاشة آيفون'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleAction}
            className="rounded-full bg-[#22C55E] hover:bg-[#16A34A] px-3.5 py-2 text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            {isInstallable ? 'تثبيت' : 'الطريقة'}
          </button>
          <button
            type="button"
            onClick={dismissBanner}
            className="p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="إخفاء إشعار التثبيت"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <IOSInstallGuideModal
        isOpen={showIOSGuide}
        onClose={() => setShowIOSGuide(false)}
        isNonSafariIOSBrowser={isNonSafariIOSBrowser}
      />
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      className="fixed bottom-[4.75rem] left-3 right-3 sm:right-auto lg:bottom-5 lg:left-5 z-40 inline-flex items-center justify-center gap-2 rounded-full bg-amber-500 px-3.5 py-2 text-xs font-bold text-white shadow-lg"
      role="status"
      dir="rtl"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>أنت غير متصل بالإنترنت — يتم عرض البيانات المخزنة</span>
    </div>
  );
}
