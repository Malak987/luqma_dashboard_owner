import { useEffect } from 'react';
import { useToast } from '../../components/feedback/ToastContext';
import { useI18n } from '../../i18n/context';
import { getMenuCategories, setMenuCategoryActive } from '../menuCategories/api/menuCategory.api';
import { getMenuItemsByCategory, setMenuItemActive } from '../menuItems/api/menuItem.api';
import { useStore } from '../store/session/context';

type Schedule = { time: string; lastRunDate: string };

/** Checks browser-local daily category schedules anywhere in the dashboard. */
export function CategoryScheduleWatcher() {
  const { scope } = useStore();
  const { t } = useI18n();
  const { toast } = useToast();

  useEffect(() => {
    if (!scope) return;
    const scopeKey = `${scope.ownerId}:${scope.storeId}`;
    const storageKey = `luqma-category-schedules:${scopeKey}`;
    let running = false;
    let cancelled = false;

    const check = async () => {
      if (running || cancelled || document.visibilityState !== 'visible') return;
      let schedules: Record<string, Schedule>;
      try {
        schedules = JSON.parse(localStorage.getItem(storageKey) || '{}') as Record<string, Schedule>;
      } catch {
        return;
      }
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const dueIds = Object.entries(schedules)
        .filter(([, schedule]) => schedule.time <= time && schedule.lastRunDate !== today)
        .map(([id]) => id);
      if (!dueIds.length) return;

      running = true;
      const next = { ...schedules };
      dueIds.forEach((id) => { next[id] = { ...next[id], lastRunDate: today }; });
      localStorage.setItem(storageKey, JSON.stringify(next));
      try {
        const categories = await getMenuCategories(scope);
        for (const id of dueIds) {
          if (cancelled) return;
          const category = categories.find((item) => item.id === id);
          if (!category) continue;
          const items = await getMenuItemsByCategory(scope, category);
          for (const item of items) {
            if (!item.isActive) await setMenuItemActive(scope, category, item.id, true);
          }
          if (!category.isActive) await setMenuCategoryActive(scope, category.id, true);
        }
      } catch {
        if (!cancelled) toast(t('categories.scheduleError'), 'error');
      } finally {
        running = false;
      }
    };

    void check();
    const timer = window.setInterval(() => void check(), 15_000);
    const onVisibility = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [scope, t, toast]);

  return null;
}
