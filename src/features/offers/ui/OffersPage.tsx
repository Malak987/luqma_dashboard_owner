import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSilentRefresh } from '../../../lib/hooks';
import { Plus, RefreshCw, TicketPercent, Trash2, Truck } from 'lucide-react';
import { useI18n } from '../../../i18n/context';
import { useToast } from '../../../components/feedback/ToastContext';
import { ApiError } from '../../../lib/api/errors';
import { formatNumber, formatPercent, formatShortDate } from '../../../lib/format';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { Input } from '../../../components/ui/Field';
import { EmptyState, PageHeader } from '../../../components/ui/Panel';
import { Switch } from '../../../components/ui/Primitives';
import { useStore } from '../../store/session/context';
import {
  createOffer,
  deleteOffer,
  getOfferById,
  getOffers,
  updateOffer,
  type OfferSaveInput,
} from '../api/offer.api';
import { offerTitle, offerWindowStatus, type OfferData } from '../domain/offer';
import styles from './OffersPage.module.css';

const EMPTY_FORM = {
  code: '',
  titleAr: '',
  titleEn: '',
  discountPercentage: '10',
  isFreeDelivery: false,
  maxUsage: '',
  startDate: '',
  endDate: '',
  isActive: true,
};

function toInputValue(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toIso(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

/**
 * Store offers — /api/Offer/* for the Owner's own restaurant: discount
 * percentage and/or free delivery in a date window with a usage cap.
 * Customers apply a running offer at Checkout; the order then carries
 * the discount.
 */
/** Shows the API's own rejection reason when it sent one. */
function offerFailureMessage(caught: unknown, fallback: string, reasonLabel: string): string {
  const serverMessage = caught instanceof ApiError ? caught.serverMessage : undefined;
  return serverMessage ? `${fallback} ${reasonLabel} ${serverMessage}` : fallback;
}

export default function OffersPage() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const { scope } = useStore();
  const [offers, setOffers] = useState<OfferData[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<OfferData | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!scope) return;
    if (!silent) setLoading(true);
    try {
      setOffers(await getOffers(scope));
    } catch {
      if (!silent) toast(t('offers.loadError'), 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [scope, t, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  // Silent 60s background refresh — usage counts update in place.
  useSilentRefresh(() => load(true), { paused: loading || dialogOpen || busyId !== null });

  const runningCount = useMemo(() => offers.filter((offer) => offer.isRunning).length, [offers]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };

  const openEdit = (offer: OfferData) => {
    setEditing(offer);
    setForm({
      code: offer.code ?? '',
      titleAr: offer.titleAr ?? '',
      titleEn: offer.titleEn ?? '',
      discountPercentage: String(offer.discountPercentage),
      isFreeDelivery: offer.isFreeDelivery,
      maxUsage: offer.maxUsage === null ? '' : String(offer.maxUsage),
      startDate: toInputValue(offer.startDate),
      endDate: toInputValue(offer.endDate),
      isActive: offer.isActive,
    });
    setDialogOpen(true);
  };

  const buildInput = (): OfferSaveInput => ({
    code: form.code.trim() === '' ? null : form.code.trim().toUpperCase(),
    titleAr: form.titleAr.trim(),
    titleEn: form.titleEn.trim() || form.titleAr.trim(),
    startDate: toIso(form.startDate),
    endDate: toIso(form.endDate),
    discountPercentage: Math.min(100, Math.max(0, Number(form.discountPercentage) || 0)),
    isFreeDelivery: form.isFreeDelivery,
    // Backend validation: maxUsage must be 1..100000 (0 is rejected with
    // «عدد مرات استخدام العرض يجب أن يكون بين 1 و100000»). An empty
    // field therefore means the practical maximum — shown as unlimited.
    maxUsage: Math.min(100000, Math.max(1, Math.floor(Number(form.maxUsage) || 100000))),
    isActive: form.isActive,
  });

  const save = async () => {
    if (!scope) return;
    if (form.titleAr.trim() === '' || form.startDate === '' || form.endDate === '') return;
    setBusy(true);
    try {
      if (editing) {
        await updateOffer(scope, editing.id, buildInput());
        toast(t('offers.updated'), 'success');
        setDialogOpen(false);
        await readBack(editing.id);
        await load(true);
      } else {
        const createdId = await createOffer(scope, buildInput());
        toast(t('offers.created'), 'success');
        setDialogOpen(false);
        await load();
        if (createdId) await readBack(createdId);
      }
    } catch (caught) {
      toast(offerFailureMessage(caught, t('offers.actionError'), t('orders.serverReason')), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (offer: OfferData) => {
    if (!scope) return;
    setBusyId(offer.id);
    try {
      await updateOffer(scope, offer.id, {
        code: offer.code,
        titleAr: offer.titleAr ?? '',
        titleEn: offer.titleEn ?? offer.titleAr ?? '',
        startDate: offer.startDate ?? new Date().toISOString(),
        endDate: offer.endDate ?? new Date().toISOString(),
        discountPercentage: offer.discountPercentage,
        isFreeDelivery: offer.isFreeDelivery,
        maxUsage: offer.maxUsage ?? 100000,
        isActive: !offer.isActive,
      });
      await readBack(offer.id);
      await load(true);
    } catch (caught) {
      toast(offerFailureMessage(caught, t('offers.actionError'), t('orders.serverReason')), 'error');
    } finally {
      setBusyId(null);
    }
  };

  /**
   * Re-reads a single offer from `GET /api/Offer/GetById/{id}` after a
   * mutation so usage counters and the server's running verdict replace the
   * local copy immediately; the list refresh follows in the background.
   */
  const readBack = async (id: string) => {
    if (!scope) return;
    try {
      const fresh = await getOfferById(scope, id);
      setOffers((current) => current.map((offer) => (offer.id === fresh.id ? fresh : offer)));
    } catch {
      // Non-fatal: the list refresh below is the fallback.
    }
  };

  const remove = async (offer: OfferData) => {
    if (!scope || !window.confirm(t('offers.deleteConfirm'))) return;
    setBusyId(offer.id);
    try {
      await deleteOffer(scope, offer.id);
      toast(t('offers.deleted'), 'success');
      await load();
    } catch (caught) {
      toast(offerFailureMessage(caught, t('offers.actionError'), t('orders.serverReason')), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const windowPill = (offer: OfferData) => {
    const status = offerWindowStatus(offer);
    if (status === 'running')
      return <span className={`${styles.pill} ${styles.pillSuccess}`}>{t('offers.running')}</span>;
    if (status === 'scheduled')
      return <span className={`${styles.pill} ${styles.pillWarning}`}>{t('offers.scheduled')}</span>;
    if (status === 'ended') return <span className={styles.pill}>{t('offers.ended')}</span>;
    return <span className={styles.pill}>{t('offers.off')}</span>;
  };

  return (
    <div>
      <PageHeader
        eyebrow={t('orders.eyebrow')}
        title={t('offers.title')}
        description={t('offers.subtitle')}
        actions={
          <>
            <Button
              variant="secondary"
              loading={loading}
              icon={<RefreshCw size={15} strokeWidth={1.8} aria-hidden="true" />}
              onClick={() => void load()}
            >
              {t('orders.refresh')}
            </Button>
            <Button variant="primary" icon={<Plus size={15} strokeWidth={1.8} aria-hidden="true" />} onClick={openCreate}>
              {t('offers.new')}
            </Button>
          </>
        }
      />

      {!loading && offers.length === 0 ? (
        <EmptyState icon={<TicketPercent size={22} aria-hidden="true" />} title={t('offers.empty')} body="" />
      ) : (
        <ul className={styles.cardsGrid}>
          {offers.map((offer) => {
            const usagePercent =
              offer.maxUsage && offer.maxUsage > 0 && offer.maxUsage < 100000
                ? Math.min(100, Math.round((offer.usedCount / offer.maxUsage) * 100))
                : null;
            return (
              <li className={styles.entityCard} key={offer.id}>
                <div className={styles.cardTop}>
                  <span className={styles.logoFallback} aria-hidden="true">
                    <TicketPercent size={20} strokeWidth={1.7} />
                  </span>
                  <div className={styles.cardIdentity}>
                    <span className={styles.cardTitle}>{offerTitle(offer, locale)}</span>
                    <span className={styles.cardSub}>
                      {t('offers.runningNow')}: {formatNumber(runningCount, locale)}
                    </span>
                  </div>
                  <span className={styles.amount}>{formatPercent(offer.discountPercentage, locale, { signDisplay: 'never' })}</span>
                </div>
                <div className={styles.cardPills}>
                  {windowPill(offer)}
                  {offer.code && (
                    <span className={`${styles.pill} ${styles.pillCode} force-ltr`}>{offer.code}</span>
                  )}
                  {offer.isFreeDelivery && (
                    <span className={`${styles.pill} ${styles.pillWarning}`}>
                      <Truck size={12} strokeWidth={1.9} aria-hidden="true" /> {t('offers.freeDelivery')}
                    </span>
                  )}
                </div>
                <div className={styles.cardStats}>
                  <div className={styles.cardStat}>
                    <span className={styles.cardStatLabel}>{t('offers.discount')}</span>
                    <span className={styles.cardStatValue}>{formatPercent(offer.discountPercentage, locale, { signDisplay: 'never' })}</span>
                  </div>
                  <div className={styles.cardStat}>
                    <span className={styles.cardStatLabel}>{t('offers.used')} / {t('offers.maxUsage')}</span>
                    <span className={styles.cardStatValue}>
                      {formatNumber(offer.usedCount, locale)} / {offer.maxUsage && offer.maxUsage < 100000 ? formatNumber(offer.maxUsage, locale) : t('offers.unlimited')}
                    </span>
                  </div>
                  <div className={styles.cardStat}>
                    <span className={styles.cardStatLabel}>{t('offers.startsAt')}</span>
                    <span className={styles.cardStatValue}>{offer.startDate ? formatShortDate(offer.startDate, locale) : '—'}</span>
                  </div>
                  <div className={styles.cardStat}>
                    <span className={styles.cardStatLabel}>{t('offers.endsAt')}</span>
                    <span className={styles.cardStatValue}>{offer.endDate ? formatShortDate(offer.endDate, locale) : '—'}</span>
                  </div>
                </div>
                {usagePercent !== null && (
                  <div className={styles.usageTrack} aria-hidden="true">
                    <div className={styles.usageFill} style={{ width: `${usagePercent}%` }} />
                  </div>
                )}
                <div className={styles.cardActions}>
                  <Switch checked={offer.isActive} label={offerTitle(offer, locale)} disabled={busyId === offer.id} onChange={() => void toggleActive(offer)} />
                  <Button variant="ghost" size="sm" onClick={() => openEdit(offer)}>
                    {t('common.edit')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={busyId === offer.id}
                    icon={<Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />}
                    onClick={() => void remove(offer)}
                  >
                    {t('ads.delete')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title={editing ? t('common.edit') : t('offers.new')}
        closeLabel={t('common.close')}
        size="lg"
      >
        <section className={styles.formSection}>
          <div className={styles.formSectionHead}>
            <span className={styles.stepBadge}>1</span>
            <span className={styles.formSectionTitle}>{t('offers.stepTitle')}</span>
          </div>
          <div className={styles.formGrid}>
            <Input
              label={t('offers.code')}
              hint={t('offers.codeHint')}
              dir="ltr"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
            />
            <Input label={t('offers.titleAr')} value={form.titleAr} onChange={(e) => setForm({ ...form, titleAr: e.target.value })} />
            <Input label={t('offers.titleEn')} value={form.titleEn} onChange={(e) => setForm({ ...form, titleEn: e.target.value })} />
          </div>
        </section>
        <section className={styles.formSection}>
          <div className={styles.formSectionHead}>
            <span className={styles.stepBadge}>2</span>
            <span className={styles.formSectionTitle}>{t('offers.stepDiscount')}</span>
          </div>
          <div className={styles.formGrid}>
            <Input label={t('offers.discountPercentage')} type="number" min="0" max="100" value={form.discountPercentage} onChange={(e) => setForm({ ...form, discountPercentage: e.target.value })} />
            <div className={styles.switchRow}>
              <span className={styles.switchLabel}>{t('offers.freeDelivery')}</span>
              <Switch checked={form.isFreeDelivery} label={t('offers.freeDelivery')} onChange={() => setForm({ ...form, isFreeDelivery: !form.isFreeDelivery })} />
            </div>
          </div>
        </section>
        <section className={styles.formSection}>
          <div className={styles.formSectionHead}>
            <span className={styles.stepBadge}>3</span>
            <span className={styles.formSectionTitle}>{t('offers.stepSchedule')}</span>
          </div>
          <div className={styles.formGrid}>
            <Input label={t('offers.startDate')} type="datetime-local" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
            <Input label={t('offers.endDate')} type="datetime-local" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
            <Input label={t('offers.maxUsage')} type="number" min="0" value={form.maxUsage} onChange={(e) => setForm({ ...form, maxUsage: e.target.value })} />
            <div className={styles.switchRow}>
              <span className={styles.switchLabel}>{t('offers.active')}</span>
              <Switch checked={form.isActive} label={t('offers.active')} onChange={() => setForm({ ...form, isActive: !form.isActive })} />
            </div>
          </div>
        </section>
        <div className={styles.dialogActions}>
          <Button variant="ghost" onClick={() => setDialogOpen(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
