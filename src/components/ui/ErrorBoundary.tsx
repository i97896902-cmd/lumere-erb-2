import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { isFirestoreInternalAssertionError } from '../../utils/appGuards';

interface ErrorBoundaryState {
  hasError: boolean;
  error: unknown;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { hasError: true, error };
  }

  override componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('Application error boundary caught error:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isFirestoreStateErr = isFirestoreInternalAssertionError(this.state.error);

    return (
      <div
        className="min-h-screen bg-[#F5F7F8] flex items-center justify-center p-6 font-sans"
        dir="rtl"
      >
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">
            {isFirestoreStateErr
              ? 'حدث تعارض مؤقت في مزامنة البيانات'
              : 'حدث خطأ غير متوقع في التطبيق'}
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            {isFirestoreStateErr
              ? 'تم إيقاف الجلسة مؤقتاً لحماية سلامة البيانات. يرجى إعادة تحميل الصفحة لاستعادة الاتصال الفوري.'
              : 'يمكنك إعادة تحميل الصفحة لاستئناف العمل بشكل طبيعي.'}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#18181B] hover:bg-neutral-800 text-white text-xs font-bold px-5 py-2.5 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>إعادة تحميل الصفحة</span>
          </button>
        </div>
      </div>
    );
  }
}
