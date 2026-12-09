import { afterEach, expect, it, vi } from 'vitest';
import { startBackgroundTicker } from '../lib/backgroundHeartbeat';
import {
  canUseSystemNotifications,
  notifyOrderInBackground,
  systemNotificationPermission,
} from '../features/notifications/systemNotification';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('falls back to a timer and keeps ticking until stopped', () => {
  vi.useFakeTimers();
  const onTick = vi.fn();

  // No Worker in this environment → plain interval fallback.
  const ticker = startBackgroundTicker(onTick, 1000);
  vi.advanceTimersByTime(3000);
  expect(onTick).toHaveBeenCalledTimes(3);

  ticker.stop();
  vi.advanceTimersByTime(5000);
  expect(onTick).toHaveBeenCalledTimes(3);
});

it('does not tick after stop even if a tick was queued', () => {
  vi.useFakeTimers();
  const onTick = vi.fn();
  const ticker = startBackgroundTicker(onTick, 500);
  ticker.stop();
  vi.advanceTimersByTime(2000);
  expect(onTick).not.toHaveBeenCalled();
});

it('reports no system-notification support outside a secure browser context', () => {
  expect(canUseSystemNotifications()).toBe(false);
  expect(systemNotificationPermission()).toBe('unsupported');
  expect(notifyOrderInBackground({ title: 'x', body: 'y', tag: 't', lang: 'ar' })).toBe(false);
});

it('raises an OS notification only when permission is granted', () => {
  const instances: { title: string; options: NotificationOptions; close: () => void }[] = [];
  class FakeNotification {
    static permission: NotificationPermission = 'default';
    onclick: (() => void) | null = null;
    close = vi.fn();
    constructor(title: string, options: NotificationOptions) {
      instances.push({ title, options, close: this.close });
    }
  }
  vi.stubGlobal('window', { isSecureContext: true, focus: vi.fn(), location: { pathname: '/' } });
  vi.stubGlobal('Notification', FakeNotification);

  expect(canUseSystemNotifications()).toBe(true);
  // permission still 'default' → nothing is shown, no permission prompt spam
  expect(notifyOrderInBackground({ title: 'طلب جديد', body: 'x', tag: 'new', lang: 'ar' })).toBe(
    false,
  );
  expect(instances).toHaveLength(0);

  FakeNotification.permission = 'granted';
  expect(
    notifyOrderInBackground({ title: 'طلب جديد', body: 'سارة · 250', tag: 'new:o1', lang: 'ar' }),
  ).toBe(true);
  expect(instances).toHaveLength(1);
  expect(instances[0].title).toBe('طلب جديد');
  expect(instances[0].options.tag).toBe('new:o1');
  expect(instances[0].options.dir).toBe('rtl');
  expect(instances[0].options.requireInteraction).toBe(true);

  // A denied browser never shows anything.
  FakeNotification.permission = 'denied';
  expect(notifyOrderInBackground({ title: 'x', body: 'y', tag: 'z', lang: 'en' })).toBe(false);
  expect(instances).toHaveLength(1);
});
