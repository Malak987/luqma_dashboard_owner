import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Banknote,
  Clock,
  Image as ImageIcon,
  Info,
  MapPin,
  Pencil,
  PauseCircle,
  Percent,
  Phone,
  PlayCircle,
  RefreshCw,
  Tag,
  Truck,
  UtensilsCrossed,
} from 'lucide-react';
import { useToast } from '../../../components/feedback/ToastContext';
import { SafeImage } from '../../../components/ui/SafeImage';
import { setOwnerStoreActive } from '../api/store.api';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { SectionCard } from '../../../components/ui/Panel';
import { Badge } from '../../../components/ui/Primitives';
import { useI18n } from '../../../i18n/context';
import type { TranslationKey } from '../../../i18n/en';
import { ApiError } from '../../../lib/api/errors';
import { resolveAssetUrl } from '../../../lib/api/media';
import { formatCurrency, formatNumber, formatPercent } from '../../../lib/format';
import { formatCoordinate, isValidCoordinates } from '../../../lib/map/maplibreConfig';
import {
  formatStoreTime,
  getStoreCuisineName,
  getStoreDescription,
  getStoreMainCategory,
  getStoreName,
} from '../domain/store';
import { useStore } from '../session/context';
import { StoreLogo } from './StoreLogo';
import { StoreClassificationDialog } from './StoreClassificationDialog';
import styles from './RestaurantSettingsCard.module.css';

function errorMessageKeys(error: unknown) {
  if (error instanceof ApiError) {
    if (error.kind === 'forbidden' || error.kind === 'ownership-unverified') {
      return {
        title: 'store.forbiddenTitle' as const,
        body: 'store.forbiddenBody' as const,
      };
    }
    if (error.status === 404) {
      return {
        title: 'store.notFoundTitle' as const,
        body: 'store.notFoundBody' as const,
      };
    }
  }
  return {
    title: 'store.loadErrorTitle' as const,
    body: 'store.loadErrorBody' as const,
  };
}

interface StoreEditDraft {
  nameAr: string; nameEn: string; phoneNumber: string; address: string;
  descriptionAr: string; descriptionEn: string; openTime: string; closeTime: string;
  priceLevel: string; deliveryTimeMinutes: string; deliveryFee: string; taxPercentage: string;
  instaPayNumber: string; instaPayName: string; instaPayPaymentLink: string;
  isDelivery: boolean; isDineIn: boolean; isPickup: boolean;
}

function priceLevelKey(level: number | null): TranslationKey | null {
  if (level === 1) return 'store.priceLevel1';
  if (level === 2) return 'store.priceLevel2';
  if (level === 3) return 'store.priceLevel3';
  return null;
}

/**
 * Owner restaurant details card backed by GET /api/Store/GetById/{id}, with
 * edits limited to the authenticated Owner's verified store. Login secrets
 * and global activation controls are intentionally excluded from the form.
 */
export function RestaurantSettingsCard() {
  const [classificationOpen, setClassificationOpen] = useState(false);
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const { store, scope, status, error, reload, updateStore, saving } = useStore();
  const [editOpen, setEditOpen] = useState(false);
  const [editDraft, setEditDraft] = useState<StoreEditDraft | null>(null);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [pauseBlocked, setPauseBlocked] = useState(false);

  if (status === 'loading' || status === 'idle') {
    return (
      <SectionCard
        title={t('settings.restaurantTitle')}
        subtitle={t('settings.restaurantSubtitle')}
        className={styles.card}
      >
        <div className={styles.loading} aria-busy="true" aria-label={t('store.loading')}>
          <span className={styles.skeletonAvatar} />
          <span className={styles.skeletonLine} />
          <span className={styles.skeletonLineShort} />
        </div>
      </SectionCard>
    );
  }

  if (status === 'error' || !store) {
    const keys = errorMessageKeys(error);
    return (
      <SectionCard
        title={t('settings.restaurantTitle')}
        subtitle={t('settings.restaurantSubtitle')}
        className={styles.card}
      >
        <div className={styles.loadError} role="alert">
          <span className={styles.errorIcon} aria-hidden="true">
            <AlertTriangle size={18} strokeWidth={1.8} />
          </span>
          <div>
            <p className={styles.errorTitle}>{t(keys.title)}</p>
            <p className={styles.errorBody}>{t(keys.body)}</p>
          </div>
        </div>
        <div className={styles.errorActions}>
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />}
            onClick={() => void reload()}
          >
            {t('store.retry')}
          </Button>
        </div>
      </SectionCard>
    );
  }

  const name = getStoreName(store, locale);
  const description = getStoreDescription(store, locale);
  const mainCategory = getStoreMainCategory(store, locale);
  const cuisineLabels = store.cuisines
    .map((cuisine) => getStoreCuisineName(cuisine, locale))
    .filter((label): label is string => label !== null && label.trim().length > 0);
  const openFormatted = formatStoreTime(store.openTime, locale);
  const closeFormatted = formatStoreTime(store.closeTime, locale);
  const resolvedPriceKey = priceLevelKey(store.priceLevel);
  const savedCoords = isValidCoordinates(store.latitude, store.longitude)
    ? { latitude: store.latitude!, longitude: store.longitude! }
    : null;
  const galleryPreviewUrls = store.images
    .map((url) => resolveAssetUrl(url))
    .filter((url): url is string => url !== null);

  /** Self-service open/close (busy mode) for the authenticated Owner's store. */
  const openEditDialog = () => {
    setEditDraft({
      nameAr: store.nameAr, nameEn: store.nameEn, phoneNumber: store.phoneNumber ?? '', address: store.address ?? '',
      descriptionAr: store.descriptionAr ?? '', descriptionEn: store.descriptionEn ?? '',
      openTime: store.openTime?.slice(0, 5) ?? '', closeTime: store.closeTime?.slice(0, 5) ?? '',
      priceLevel: String(store.priceLevel ?? 2), deliveryTimeMinutes: String(store.deliveryTimeMinutes ?? ''),
      deliveryFee: String(store.deliveryFee ?? ''), taxPercentage: String(store.taxPercentage ?? ''),
      instaPayNumber: store.instaPayNumber ?? '', instaPayName: store.instaPayName ?? '',
      instaPayPaymentLink: store.instaPayPaymentLink ?? '', isDelivery: store.isDelivery ?? true,
      isDineIn: store.isDineIn ?? true, isPickup: store.isPickup ?? true,
    });
    setEditOpen(true);
  };

  const saveStoreDetails = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editDraft || !store) return;
    try {
      await updateStore({
        nameAr: editDraft.nameAr.trim(), nameEn: editDraft.nameEn.trim(), phoneNumber: editDraft.phoneNumber.trim(),
        address: editDraft.address.trim(), iconUrl: store.iconUrl, descriptionAr: editDraft.descriptionAr.trim(),
        descriptionEn: editDraft.descriptionEn.trim(), mainCategoryId: store.mainCategoryId,
        openTime: editDraft.openTime ? `${editDraft.openTime}:00` : null,
        closeTime: editDraft.closeTime ? `${editDraft.closeTime}:00` : null,
        priceLevel: Number(editDraft.priceLevel) as 1 | 2 | 3,
        deliveryTimeMinutes: editDraft.deliveryTimeMinutes === '' ? null : Number(editDraft.deliveryTimeMinutes),
        deliveryFee: editDraft.deliveryFee === '' ? null : Number(editDraft.deliveryFee),
        taxPercentage: editDraft.taxPercentage === '' ? (store.taxPercentage ?? 0) : Number(editDraft.taxPercentage),
        isPickup: editDraft.isPickup, isDineIn: editDraft.isDineIn, isDelivery: editDraft.isDelivery,
        instaPayNumber: editDraft.instaPayNumber.trim(), instaPayName: editDraft.instaPayName.trim(),
        instaPayPaymentLink: editDraft.instaPayPaymentLink.trim(), latitude: store.latitude, longitude: store.longitude,
        cuisineIds: store.cuisines.every((item) => item.id) ? store.cuisines.map((item) => item.id!) : null,
        imageUrls: store.images.length > 0 ? [...store.images] : null,
      });
      setEditOpen(false);
      setEditDraft(null);
      toast(t('store.updateSuccess'), 'success');
      await reload();
    } catch {
      toast(t('store.updateError'), 'error');
    }
  };

  const toggleAcceptance = async () => {
    setPauseBusy(true);
    setPauseBlocked(false);
    try {
      await setOwnerStoreActive(scope, !store.isActive);
      toast(store.isActive ? t('store.pausedOk') : t('store.resumedOk'), 'success');
      await reload();
    } catch (err) {
      if (err instanceof ApiError && (err.kind === 'forbidden' || err.status === 403)) {
        setPauseBlocked(true);
      } else {
        toast(t('store.pauseError'), 'error');
      }
    } finally {
      setPauseBusy(false);
    }
  };

  return (
    <SectionCard
      title={t('settings.restaurantTitle')}
      subtitle={t('settings.restaurantSubtitle')}
      className={styles.card}
      action={
        <div className={styles.headerActions}>
          <Button
            variant="secondary"
            size="sm"
            icon={<Pencil size={14} strokeWidth={1.8} aria-hidden="true" />}
            onClick={openEditDialog}
          >
            {t('store.editDetails')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />}
            onClick={() => void reload()}
          >
            {t('store.refresh')}
          </Button>
        </div>
      }
    >
      <div className={styles.readOnlyView}>
        <div className={styles.storeHead}>
          <StoreLogo name={name} iconUrl={store.iconUrl} size="lg" />
          <div className={styles.storeCopy}>
            <p className={styles.storeName} dir="auto">
              {name}
            </p>
            <div className={styles.badges}>
              <Badge tone={store.isActive ? 'success' : 'neutral'} dot>
                {store.isActive ? t('store.statusActive') : t('store.statusInactive')}
              </Badge>
              {store.isOpenNow !== null && (
                <Badge tone={store.isOpenNow ? 'info' : 'warning'} dot>
                  {store.isOpenNow ? t('store.statusOpen') : t('store.statusClosed')}
                </Badge>
              )}
              {resolvedPriceKey && <Badge tone="accent">{t(resolvedPriceKey)}</Badge>}
            </div>
            {description && (
              <p className={styles.storeDescription} dir="auto">
                {description}
              </p>
            )}
          </div>
        </div>

        <div className={styles.acceptancePanel}>
          <span className={styles.scopeRowIcon} aria-hidden="true">
            {store.isActive ? (
              <PauseCircle size={15} strokeWidth={1.8} />
            ) : (
              <PlayCircle size={15} strokeWidth={1.8} />
            )}
          </span>
          <div className={styles.acceptanceCopy}>
            <p className={styles.scopeLabel}>{t('store.acceptingTitle')}</p>
            <p className={styles.scopeValue}>
              {!store.isActive
                ? t('store.stoppedByAdmin')
                : store.isOpenNow
                  ? t('store.acceptingNow')
                  : t('store.closedBySchedule')}
              {openFormatted && closeFormatted
                ? ` · ${t('store.workingHours')}: ${openFormatted} – ${closeFormatted}`
                : ''}
            </p>
            {pauseBlocked && (
              <p className={styles.acceptanceNote} role="note">
                <Info size={13} strokeWidth={1.8} aria-hidden="true" /> {t('store.pauseBlocked')}
              </p>
            )}
          </div>
          <Button
            variant={store.isActive ? 'danger' : 'primary'}
            size="sm"
            loading={pauseBusy}
            onClick={() => void toggleAcceptance()}
          >
            {store.isActive ? t('store.pauseOrders') : t('store.resumeOrders')}
          </Button>
        </div>

        <div className={styles.detailsGrid}>
          <div className={styles.detailRow}>
            <span className={styles.scopeRowIcon} aria-hidden="true">
              <Tag size={15} strokeWidth={1.8} />
            </span>
            <div>
              <p className={styles.scopeLabel}>{t('store.mainCategory')}</p>
              <p className={styles.scopeValue} dir="auto">
                {mainCategory ?? t('store.notProvided')}
              </p>
            </div>
          </div>

          <div className={styles.detailRow}>
            <span className={styles.scopeRowIcon} aria-hidden="true">
              <Phone size={15} strokeWidth={1.8} />
            </span>
            <div>
              <p className={styles.scopeLabel}>{t('store.phone')}</p>
              <p className={styles.scopeValue} dir="ltr">
                {store.phoneNumber ?? t('store.notProvided')}
              </p>
            </div>
          </div>

          <div className={styles.detailRow}>
            <span className={styles.scopeRowIcon} aria-hidden="true">
              <MapPin size={15} strokeWidth={1.8} />
            </span>
            <div>
              <p className={styles.scopeLabel}>{t('store.address')}</p>
              <p className={styles.scopeValue} dir="auto">
                {store.address ?? t('store.notProvided')}
              </p>
            </div>
          </div>

          <div className={styles.detailRow}>
            <span className={styles.scopeRowIcon} aria-hidden="true">
              <Clock size={15} strokeWidth={1.8} />
            </span>
            <div>
              <p className={styles.scopeLabel}>{t('store.hours')}</p>
              <p className={styles.scopeValue}>
                {openFormatted && closeFormatted
                  ? `${openFormatted} — ${closeFormatted}`
                  : t('store.notProvided')}
              </p>
            </div>
          </div>

          <div className={styles.detailRow}>
            <span className={styles.scopeRowIcon} aria-hidden="true">
              <Truck size={15} strokeWidth={1.8} />
            </span>
            <div>
              <p className={styles.scopeLabel}>{t('store.fieldDeliveryTime')}</p>
              <p className={styles.scopeValue}>
                {store.deliveryTimeMinutes !== null && store.deliveryTimeMinutes > 0
                  ? t('store.deliveryTime', {
                      minutes: formatNumber(store.deliveryTimeMinutes, locale),
                    })
                  : t('store.notProvided')}
              </p>
            </div>
          </div>

          <div className={styles.detailRow}>
            <span className={styles.scopeRowIcon} aria-hidden="true">
              <Banknote size={15} strokeWidth={1.8} />
            </span>
            <div>
              <p className={styles.scopeLabel}>{t('store.deliveryFee')}</p>
              <p className={styles.scopeValue}>
                {store.deliveryFee !== null
                  ? store.deliveryFee === 0
                    ? t('store.freeDelivery')
                    : formatCurrency(store.deliveryFee, locale)
                  : t('store.notProvided')}
              </p>
            </div>
          </div>

          <div className={styles.detailRow}>
            <span className={styles.scopeRowIcon} aria-hidden="true">
              <Percent size={15} strokeWidth={1.8} />
            </span>
            <div>
              <p className={styles.scopeLabel}>{t('store.servicePercentage')}</p>
              <p className={styles.scopeValue}>
                {store.taxPercentage !== null
                  ? formatPercent(store.taxPercentage, locale, { signDisplay: 'never' })
                  : t('store.notProvided')}
              </p>
              <p className={styles.scopeLabel}>{t('store.servicePercentageNote')}</p>
            </div>
          </div>

          <div className={styles.detailRow}>
            <span className={styles.scopeRowIcon} aria-hidden="true">
              <UtensilsCrossed size={15} strokeWidth={1.8} />
            </span>
            <div className={styles.detailContent}>
              <p className={styles.scopeLabel}>{t('store.fieldCuisines')}</p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setClassificationOpen(true)}
              >
                {t('store.classificationEdit')}
              </Button>
              {cuisineLabels.length > 0 ? (
                <div className={styles.cuisineTags}>
                  {cuisineLabels.map((label, index) => (
                    <Badge key={`${label}-${index}`} tone="neutral">
                      {label}
                    </Badge>
                  ))}
                </div>
              ) : (
                <p className={styles.scopeValue}>{t('store.cuisinesEmpty')}</p>
              )}
            </div>
          </div>

          <div className={styles.detailRow}>
            <span className={styles.scopeRowIcon} aria-hidden="true">
              <MapPin size={15} strokeWidth={1.8} />
            </span>
            <div className={styles.detailContent}>
              <p className={styles.scopeLabel}>{t('store.fieldLocation')}</p>
              {savedCoords ? (
                <p className={styles.scopeValue} dir="ltr">
                  {formatCoordinate(savedCoords.latitude)}, {formatCoordinate(savedCoords.longitude)}
                </p>
              ) : (
                <p className={styles.scopeValue}>{t('store.locationNotSet')}</p>
              )}
            </div>
          </div>

          <div className={styles.detailRow}>
            <span className={styles.scopeRowIcon} aria-hidden="true">
              <ImageIcon size={15} strokeWidth={1.8} />
            </span>
            <div className={styles.detailContent}>
              <p className={styles.scopeLabel}>{t('store.fieldGallery')}</p>
              {galleryPreviewUrls.length > 0 ? (
                <div className={styles.galleryStrip}>
                  {galleryPreviewUrls.slice(0, 5).map((url, idx) => (
                    <SafeImage
                      key={`${url}-${idx}`}
                      src={url}
                      alt=""
                      className={styles.galleryThumb}
                      loading="lazy"
                    />
                  ))}
                </div>
              ) : (
                <p className={styles.scopeValue}>{t('store.galleryEmpty')}</p>
              )}
            </div>
          </div>
        </div>

        <p className={styles.contractNote}>
          <Info size={13} strokeWidth={1.8} aria-hidden="true" />
          <span>{t('store.editSecurityNote')}</span>
        </p>
      </div>
      <Dialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={t('store.editDetails')}
        description={t('store.editDescription')}
        size="lg"
        closeLabel={t('common.close')}
        footer={(
          <div className={styles.editActions}>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" form="store-details-edit-form" loading={saving}>{t('common.save')}</Button>
          </div>
        )}
      >
        {editDraft && <form id="store-details-edit-form" className={styles.editForm} onSubmit={(event) => void saveStoreDetails(event)}>
          <div className={styles.editGrid}>
            {([
              ['nameAr', 'store.fieldNameAr'], ['nameEn', 'store.fieldNameEn'], ['phoneNumber', 'store.fieldPhone'],
              ['address', 'store.fieldAddress'], ['descriptionAr', 'store.fieldDescriptionAr'], ['descriptionEn', 'store.fieldDescriptionEn'],
            ] as const).map(([field, label]) => <label className={styles.editField} key={field}>
              <span>{t(label)}</span>
              <input value={editDraft[field]} onChange={(event) => setEditDraft({ ...editDraft, [field]: event.target.value })} required={field === 'nameAr' || field === 'nameEn' || field === 'phoneNumber' || field === 'address'} />
            </label>)}
            <label className={styles.editField}><span>{t('store.fieldOpenTime')}</span><input type="time" value={editDraft.openTime} onChange={(event) => setEditDraft({ ...editDraft, openTime: event.target.value })} /></label>
            <label className={styles.editField}><span>{t('store.fieldCloseTime')}</span><input type="time" value={editDraft.closeTime} onChange={(event) => setEditDraft({ ...editDraft, closeTime: event.target.value })} /></label>
            <label className={styles.editField}><span>{t('store.fieldPriceLevel')}</span><select value={editDraft.priceLevel} onChange={(event) => setEditDraft({ ...editDraft, priceLevel: event.target.value })}><option value="1">{t('store.priceLevel1')}</option><option value="2">{t('store.priceLevel2')}</option><option value="3">{t('store.priceLevel3')}</option></select></label>
            <label className={styles.editField}><span>{t('store.fieldDeliveryTime')}</span><input type="number" min="0" max="180" value={editDraft.deliveryTimeMinutes} onChange={(event) => setEditDraft({ ...editDraft, deliveryTimeMinutes: event.target.value })} /></label>
            <label className={styles.editField}><span>{t('store.deliveryFee')}</span><input type="number" min="0" step="0.01" value={editDraft.deliveryFee} onChange={(event) => setEditDraft({ ...editDraft, deliveryFee: event.target.value })} /></label>
            <label className={styles.editField}><span>{t('store.servicePercentage')}</span><input type="number" min="0" max="100" step="0.01" value={editDraft.taxPercentage} onChange={(event) => setEditDraft({ ...editDraft, taxPercentage: event.target.value })} /></label>
            <label className={styles.editField}><span>{t('store.instaPayNumber')}</span><input value={editDraft.instaPayNumber} onChange={(event) => setEditDraft({ ...editDraft, instaPayNumber: event.target.value })} /></label>
            <label className={styles.editField}><span>{t('store.instaPayName')}</span><input value={editDraft.instaPayName} onChange={(event) => setEditDraft({ ...editDraft, instaPayName: event.target.value })} /></label>
            <label className={styles.editField}><span>{t('store.instaPayPaymentLink')}</span><input type="url" value={editDraft.instaPayPaymentLink} onChange={(event) => setEditDraft({ ...editDraft, instaPayPaymentLink: event.target.value })} /></label>
          </div>
          <fieldset className={styles.serviceOptions}><legend>{t('store.orderMethods')}</legend>
            {([['isDelivery', 'store.serviceDelivery'], ['isDineIn', 'store.serviceDineIn'], ['isPickup', 'store.servicePickup']] as const).map(([field, label]) => <label key={field}><input type="checkbox" checked={editDraft[field]} onChange={(event) => setEditDraft({ ...editDraft, [field]: event.target.checked })} />{t(label)}</label>)}
          </fieldset>
          <p className={styles.editSecurityNote}>{t('store.editSecurityNote')}</p>
        </form>}
      </Dialog>

      <StoreClassificationDialog
        open={classificationOpen}
        onClose={() => setClassificationOpen(false)}
      />
    </SectionCard>
  );
}
