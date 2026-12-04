import React from 'react';
import {
  Bell,
  Calendar as CalendarIcon,
  CheckSquare,
  FolderKanban,
  LayoutGrid,
  MoreHorizontal,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCompany } from '../../context/CompanyContext';
import { canAccessTab } from '../../utils/rbac';
import { buildRouteUrl, isModifiedClick } from '../../utils/navigation';
import type { TabType } from '../../types';

interface MobileBottomNavProps {
  currentTab: TabType;
  isMoreOpen: boolean;
  unreadNotificationsCount: number;
  onSelectTab: (tab: TabType) => void;
  onOpenMore: () => void;
}

export function MobileBottomNav({
  currentTab,
  isMoreOpen,
  unreadNotificationsCount,
  onSelectTab,
  onOpenMore,
}: MobileBottomNavProps) {
  const { currentUser, isSuperAdmin } = useAuth();
  const { activeCompanyId, isGroupView } = useCompany();

  if (!currentUser) return null;

  const homeTab: TabType =
    isGroupView && canAccessTab(currentUser, 'group_dashboard')
      ? 'group_dashboard'
      : 'dashboard';
  const showProjectsTab = canAccessTab(currentUser, 'projects');
  const middleTab: TabType = showProjectsTab ? 'projects' : 'notifications';

  const items: Array<{
    id: TabType;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: homeTab, label: 'الرئيسية', icon: LayoutGrid },
    { id: 'tasks', label: 'المهام', icon: CheckSquare },
    {
      id: middleTab,
      label: showProjectsTab ? 'المشاريع' : 'التنبيهات',
      icon: showProjectsTab ? FolderKanban : Bell,
      badge: !showProjectsTab && unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined,
    },
    { id: 'calendar', label: 'التقويم', icon: CalendarIcon },
  ];

  const isHomeActive = currentTab === 'dashboard' || currentTab === 'group_dashboard';
  const primaryTabIds = new Set<TabType>([homeTab, 'dashboard', 'group_dashboard', 'tasks', middleTab, 'calendar']);
  const isMoreActive = isMoreOpen || !primaryTabIds.has(currentTab);

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, tab: TabType) => {
    if (isModifiedClick(e)) return;
    e.preventDefault();
    onSelectTab(tab);
  };

  return (
    <nav
      aria-label="التنقل السفلي للموبايل"
      dir="rtl"
      className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200/80 pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <div className="grid grid-cols-5 h-16 items-center px-1">
        {items.map(item => {
          const Icon = item.icon;
          const active =
            !isMoreOpen &&
            (item.id === homeTab ? isHomeActive : currentTab === item.id);
          const href = buildRouteUrl({
            tab: item.id,
            companyId: activeCompanyId,
            includeCompanyParam: isSuperAdmin,
          });

          return (
            <a
              key={item.id}
              href={href}
              onClick={e => handleLinkClick(e, item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl transition-colors ${
                active ? 'text-[#16A34A]' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <Icon className="w-5 h-5" />
                {item.badge !== undefined && (
                  <span className="absolute -top-1.5 -left-2 min-w-4 h-4 px-1 rounded-full bg-[#EF4444] text-[9px] font-bold text-white flex items-center justify-center ring-2 ring-white tabular-nums">
                    {item.badge > 9 ? '+9' : item.badge}
                  </span>
                )}
              </span>
              <span className={`text-[10px] leading-none ${active ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </a>
          );
        })}

        <button
          type="button"
          id="mobile-bottom-nav-more"
          onClick={onOpenMore}
          aria-expanded={isMoreOpen}
          className={`flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl transition-colors cursor-pointer ${
            isMoreActive ? 'text-[#16A34A]' : 'text-slate-400 hover:text-slate-700'
          }`}
        >
          <MoreHorizontal className="w-5 h-5" />
          <span className={`text-[10px] leading-none ${isMoreActive ? 'font-bold' : 'font-medium'}`}>
            المزيد
          </span>
        </button>
      </div>
    </nav>
  );
}
