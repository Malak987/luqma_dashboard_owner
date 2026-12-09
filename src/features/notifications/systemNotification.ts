import type { DashboardNotification } from './context';

/**
 * System-level alert for a **backgrounded** dashboard tab, without Firebase
 * or any push service.
 *
 * A page can call the Notification API directly as long as it is still open
 * (even in another tab, minimised, or behind other windows). This raises an
 * OS notification so the Owner notices a new order when the dashboard is not
 * the visible tab. It cannot run after the tab is closed — that requires a
 * server-sent push, which is out of scope here.
 *
 * Returns false when notifications are unavailable or not permitted, so the
 * caller can fall back to sound only.
 */
export function canUseSystemNotifications(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    'Notification' in globalThis &&
    typeof window !== 'undefined' &&
    window.isSecureContext === true
  );
}

export function systemNotificationPermission(): NotificationPermission | 'unsupported' {
  return canUseSystemNotifications() ? Notification.permission : 'unsupported';
}

/**
 * Asks for permission. Must be called from a user gesture (e.g. turning the
 * alert sound on) — never automatically, so the dashboard does not nag.
 */
export async function requestSystemNotificationPermission(): Promise<boolean> {
  if (!canUseSystemNotifications()) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

export interface SystemAlertContent {
  title: string;
  body: string;
  /** Replaces a previous alert for the same order instead of stacking. */
  tag: string;
  lang: 'ar' | 'en';
}

export function notifyOrderInBackground(content: SystemAlertContent): boolean {
  if (!canUseSystemNotifications() || Notification.permission !== 'granted') return false;
  try {
    const options: NotificationOptions & { renotify?: boolean } = {
      body: content.body,
      tag: content.tag,
      // Replaces a previous alert for the same order instead of stacking.
      renotify: true,
      requireInteraction: true,
      icon: '/favicon.png',
      badge: '/favicon.png',
      lang: content.lang,
      dir: content.lang === 'ar' ? 'rtl' : 'ltr',
      data: { url: '/orders' },
    };
    const notification = new Notification(content.title, options);
    notification.onclick = () => {
      try {
        window.focus();
        if (window.location.pathname !== '/orders') window.location.assign('/orders');
      } catch {
        // Ignore — the notification is only a convenience.
      }
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}

/** Convenience for the two alert kinds the dashboard raises. */
export function backgroundAlertFor(
  notification: DashboardNotification,
  text: { title: string; body: string; lang: 'ar' | 'en' },
): boolean {
  return notifyOrderInBackground({
    title: text.title,
    body: `${text.body} · ${notification.orderRef}`,
    tag: notification.id,
    lang: text.lang,
  });
}
