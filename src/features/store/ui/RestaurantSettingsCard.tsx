import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  Banknote,
  Check,
  Clock,
  Image as ImageIcon,
  Info,
  Lock,
  Map as MapIcon,
  MapPin,
  Pencil,
  Phone,
  RefreshCw,
  RotateCcw,
  Save,
  Tag,
  Truck,
  Upload,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useToast } from '../../../components/feedback/ToastContext';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { Input, Select, Textarea } from '../../../components/ui/Field';
import { SectionCard } from '../../../components/ui/Panel';
import { Badge } from '../../../components/ui/Primitives';
import { useI18n } from '../../../i18n/context';
import type { TranslationKey } from '../../../i18n/en';
import { ApiError } from '../../../lib/api/errors';
import { resolveAssetUrl } from '../../../lib/api/media';
import { cx } from '../../../lib/cx';
import { formatCurrency, formatNumber } from '../../../lib/format';
import type { ConfirmedLocationDraft } from '../../../lib/map/locationPickerState';
import { formatCoordinate, isValidCoordinates } from '../../../lib/map/maplibreConfig';
import { getCuisines, type OwnerCuisineOption } from '../../catalog/api/cuisine.api';
import { getMainCategories, type OwnerMainCategory } from '../../catalog/api/mainCategory.api';
import { OWNER_STORE_MUTATION_PERMISSIONS } from '../api/store.api';
import {
  formatStoreTime,
  getStoreCuisineName,
  getStoreDescription,
  getStoreMainCategory,
  getStoreName,
} from '../domain/store';
import {
  buildOwnerStoreUpdatePayload,
  createStoreFormValues,
  isStoreFormDirty,
  resolveStoreCuisineSelection,
  STORE_LIMITS,
  validateStoreForm,
  type StoreFormErrorCode,
  type StoreFormErrors,
  type StoreFormValues,
} from '../domain/storeForm';
import { useStore } from '../session/context';
import { StoreLocationPickerDialog } from './StoreLocationPickerDialog';
import { StoreLogo } from './StoreLogo';
import styles from './RestaurantSettingsCard.module.css';

interface RestaurantSettingsCardProps {
  /** Optional initial edit state used by tests to verify edit-mode rendering. */
  initialEditing?: boolean;
}

const formErrorKeys: Record<StoreFormErrorCode, TranslationKey> = {
  nameArRequired: 'store.errNameArRequired',
  nameArMaxLength: 'store.errNameArMaxLength',
  nameEnRequired: 'store.errNameEnRequired',
  nameEnMaxLength: 'store.errNameEnMaxLength',
  phoneRequired: 'store.errPhoneRequired',
  phoneInvalid: 'store.errPhoneInvalid',
  addressRequired: 'store.errAddressRequired',
  addressMaxLength: 'store.errAddressMaxLength',
  descriptionArMaxLength: 'store.errDescriptionMaxLength',
  descriptionEnMaxLength: 'store.errDescriptionMaxLength',
  openTimeInvalid: 'store.errTimeInvalid',
  closeTimeInvalid: 'store.errTimeInvalid',
  priceLevelInvalid: 'store.errPriceLevelInvalid',
  deliveryTimeInvalid: 'store.errDeliveryTimeInvalid',
  deliveryFeeInvalid: 'store.errDeliveryFeeInvalid',
};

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

function priceLevelKey(level: number | null): TranslationKey | null {
  if (level === 1) return 'store.priceLevel1';
  if (level === 2) return 'store.priceLevel2';
  if (level === 3) return 'store.priceLevel3';
  return null;
}

/**
 * Owner Store Details view and structured edit form.
 * Starts in a clean read-only summary backed by GET /api/Store/GetById/{id}
 * and switches to an organized edit mode on demand. Never exposes internal IDs
 * or sends Owner credentials, and honors runtime mutation permission gates.
 */
export function RestaurantSettingsCard({
  initialEditing = false,
}: RestaurantSettingsCardProps) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const {
    store,
    scope,
    status,
    error,
    saving,
    reload,
    updateStore,
    uploadIcon,
    clearSaveError,
  } = useStore();

  const [editing, setEditing] = useState(initialEditing);
  const [mainCategories, setMainCategories] = useState<OwnerMainCategory[]>([]);
  const [mainCategoriesFailed, setMainCategoriesFailed] = useState(false);
  const [availableCuisines, setAvailableCuisines] = useState<OwnerCuisineOption[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);

  const [formValues, setFormValues] = useState<StoreFormValues>(() =>
    store ? createStoreFormValues(store) : createEmptyValues(),
  );
  const [baselineValues, setBaselineValues] = useState<StoreFormValues>(() =>
    store ? createStoreFormValues(store) : createEmptyValues(),
  );
  const [fieldErrors, setFieldErrors] = useState<StoreFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submittingRef = useRef(false);
  const uploadControllerRef = useRef<AbortController | null>(null);
  const uploadVersionRef = useRef(0);
  const scopeKey = scope ? `${scope.ownerId}:${scope.storeId}` : null;
  const activeScopeKeyRef = useRef<string | null>(scopeKey);
  activeScopeKeyRef.current = scopeKey;

  const cuisineResolution = useMemo(
    () => (store ? resolveStoreCuisineSelection(store, availableCuisines) : { ids: [], editable: false }),
    [availableCuisines, store],
  );

  // Reset edit mode and cancel in-flight uploads whenever the Owner scope changes.
  useEffect(() => {
    uploadVersionRef.current += 1;
    uploadControllerRef.current?.abort();
    uploadControllerRef.current = null;
    submittingRef.current = false;

    setEditing(initialEditing);
    setFieldErrors({});
    setSubmitError(null);
    setUploadError(null);
    setUploading(false);
    setDiscardDialogOpen(false);
    setMapPickerOpen(false);
    setMainCategories([]);
    setMainCategoriesFailed(false);
    setAvailableCuisines([]);
  }, [initialEditing, scopeKey]);

  // Keep baseline & form synchronized with the latest loaded server store when not editing.
  useEffect(() => {
    if (!store) {
      return;
    }
    const nextBaseline = createStoreFormValues(store, mainCategories, availableCuisines);
    setBaselineValues(nextBaseline);
    if (!editing) {
      setFormValues(nextBaseline);
    }
  }, [availableCuisines, editing, mainCategories, store]);

  // Load read-only MainCategory and Cuisine catalogs when entering edit mode.
  useEffect(() => {
    if (!editing || !store) {
      return;
    }

    const controller = new AbortController();
    setCatalogLoading(true);
    setMainCategoriesFailed(false);

    void Promise.allSettled([
      getMainCategories(true, controller.signal),
      getCuisines(true, controller.signal),
    ]).then(([categoriesResult, cuisinesResult]) => {
      if (controller.signal.aborted) {
        return;
      }

      const loadedCategories =
        categoriesResult.status === 'fulfilled' ? categoriesResult.value : [];
      const loadedCuisines =
        cuisinesResult.status === 'fulfilled' ? cuisinesResult.value : [];

      setMainCategories(loadedCategories);
      setMainCategoriesFailed(categoriesResult.status === 'rejected');
      setAvailableCuisines(loadedCuisines);
      setCatalogLoading(false);

      // Hydrate category/cuisine defaults without overwriting other edits already typed.
      const resolved = createStoreFormValues(store, loadedCategories, loadedCuisines);
      setBaselineValues(resolved);
      setFormValues((current) => ({
        ...current,
        mainCategoryId: current.mainCategoryId || resolved.mainCategoryId,
        cuisineIds:
          current.cuisineIds.length === 0 && resolved.cuisineIds.length > 0
            ? resolved.cuisineIds
            : current.cuisineIds,
      }));
    });

    return () => {
      controller.abort();
    };
  }, [editing, store]);

  const dirty = useMemo(
    () => editing && isStoreFormDirty(formValues, baselineValues),
    [baselineValues, editing, formValues],
  );

  // Guard against accidental browser reload/navigation with unsaved changes.
  useEffect(() => {
    if (!dirty || typeof window === 'undefined') {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty]);

  // Abort active icon upload on unmount.
  useEffect(
    () => () => {
      uploadVersionRef.current += 1;
      uploadControllerRef.current?.abort();
      uploadControllerRef.current = null;
    },
    [],
  );

  const startEditing = useCallback(() => {
    if (!store) {
      return;
    }
    const fresh = createStoreFormValues(store, mainCategories, availableCuisines);
    setBaselineValues(fresh);
    setFormValues(fresh);
    setFieldErrors({});
    setSubmitError(null);
    setUploadError(null);
    clearSaveError();
    setEditing(true);
  }, [availableCuisines, clearSaveError, mainCategories, store]);

  const confirmCancel = useCallback(() => {
    uploadVersionRef.current += 1;
    uploadControllerRef.current?.abort();
    uploadControllerRef.current = null;
    setUploading(false);
    setDiscardDialogOpen(false);
    setMapPickerOpen(false);
    setFieldErrors({});
    setSubmitError(null);
    setUploadError(null);
    clearSaveError();
    if (store) {
      const restored = createStoreFormValues(store, mainCategories, availableCuisines);
      setBaselineValues(restored);
      setFormValues(restored);
    }
    setEditing(false);
  }, [availableCuisines, clearSaveError, mainCategories, store]);

  const handleCancelClick = () => {
    if (dirty) {
      setDiscardDialogOpen(true);
      return;
    }
    confirmCancel();
  };

  const updateField = <K extends keyof StoreFormValues>(key: K, value: StoreFormValues[K]) => {
    setFormValues((current) => ({ ...current, [key]: value }));
    setSubmitError(null);
    if (fieldErrors[key]) {
      setFieldErrors((current) => ({ ...current, [key]: undefined }));
    }
  };

  const toggleCuisine = (cuisineId: string) => {
    setFormValues((current) => {
      const exists = current.cuisineIds.includes(cuisineId);
      return {
        ...current,
        cuisineIds: exists
          ? current.cuisineIds.filter((id) => id !== cuisineId)
          : [...current.cuisineIds, cuisineId],
      };
    });
    setSubmitError(null);
  };

  const handleIconFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || uploading || submittingRef.current) {
      return;
    }

    if (file.size === 0) {
      setUploadError(t('store.uploadIconInvalidFile'));
      return;
    }

    uploadControllerRef.current?.abort();
    const controller = new AbortController();
    uploadControllerRef.current = controller;
    const version = ++uploadVersionRef.current;
    const requestScopeKey = activeScopeKeyRef.current;

    setUploading(true);
    setUploadError(null);

    try {
      const uploadedPath = await uploadIcon(file, controller.signal);
      if (
        controller.signal.aborted ||
        uploadVersionRef.current !== version ||
        activeScopeKeyRef.current !== requestScopeKey
      ) {
        return;
      }

      if (uploadedPath) {
        setFormValues((current) => ({ ...current, iconUrl: uploadedPath }));
        toast(t('store.uploadIconSuccess'), 'success');
      } else {
        // Preserve existing icon when response omits a validated image path.
        toast(t('store.uploadIconNoPath'), 'info');
      }
    } catch (caught) {
      if (
        controller.signal.aborted ||
        uploadVersionRef.current !== version ||
        activeScopeKeyRef.current !== requestScopeKey
      ) {
        return;
      }

      if (caught instanceof ApiError && caught.kind === 'invalid-request') {
        setUploadError(t('store.uploadIconInvalidFile'));
      } else if (
        caught instanceof ApiError &&
        (caught.kind === 'forbidden' || caught.kind === 'ownership-unverified')
      ) {
        setUploadError(t('store.uploadIconBlocked'));
      } else {
        setUploadError(t('store.uploadIconError'));
      }
    } finally {
      if (uploadControllerRef.current === controller) {
        uploadControllerRef.current = null;
      }
      if (uploadVersionRef.current === version) {
        setUploading(false);
      }
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!store || submittingRef.current || saving || uploading) {
      return;
    }

    const errors = validateStoreForm(formValues);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setSubmitError(t('store.validationSummary'));
      return;
    }

    const requestScopeKey = activeScopeKeyRef.current;
    const cuisinesDirty =
      [...formValues.cuisineIds].sort().join(',') !==
      [...baselineValues.cuisineIds].sort().join(',');

    const payload = buildOwnerStoreUpdatePayload(store, formValues, {
      cuisinesEditable: cuisineResolution.editable,
      cuisinesDirty,
    });

    submittingRef.current = true;
    setSubmitError(null);

    try {
      await updateStore(payload);
      if (activeScopeKeyRef.current !== requestScopeKey) {
        return;
      }
      toast(t('store.saveSuccess'), 'success');
      setEditing(false);
      setFieldErrors({});
    } catch (caught) {
      if (activeScopeKeyRef.current !== requestScopeKey) {
        return;
      }
      const forbidden =
        caught instanceof ApiError &&
        (caught.kind === 'forbidden' || caught.kind === 'ownership-unverified');
      setSubmitError(forbidden ? t('store.saveForbiddenError') : t('store.saveError'));
    } finally {
      if (activeScopeKeyRef.current === requestScopeKey) {
        submittingRef.current = false;
      }
    }
  };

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
  const openFormatted = formatStoreTime(store.openTime, locale);
  const closeFormatted = formatStoreTime(store.closeTime, locale);
  const resolvedPriceKey = priceLevelKey(store.priceLevel);
  const hasSavedCoordinates = isValidCoordinates(store.latitude, store.longitude);
  const savedCoords = hasSavedCoordinates
    ? { latitude: store.latitude!, longitude: store.longitude! }
    : null;
  const hasDraftCoordinates =
    formValues.locationSource !== null &&
    isValidCoordinates(formValues.latitude, formValues.longitude);
  const activeDraftForMap: ConfirmedLocationDraft | null =
    hasDraftCoordinates && formValues.locationSource !== 'saved'
      ? {
          latitude: formValues.latitude!,
          longitude: formValues.longitude!,
          source: formValues.locationSource!,
        }
      : null;
  const galleryPreviewUrls = store.images
    .map((url) => resolveAssetUrl(url))
    .filter((url): url is string => url !== null);

  const mainCategoryOptions = [
    {
      value: '',
      label: mainCategory || t('store.fieldMainCategoryPlaceholder'),
    },
    ...mainCategories.map((cat) => ({
      value: cat.id,
      label: locale === 'ar' ? cat.nameAr || cat.nameEn : cat.nameEn || cat.nameAr,
    })),
  ];

  const priceLevelOptions = [
    { value: '1', label: t('store.priceLevel1') },
    { value: '2', label: t('store.priceLevel2') },
    { value: '3', label: t('store.priceLevel3') },
  ];

  const handleLocationConfirm = (draft: ConfirmedLocationDraft) => {
    setFormValues((current) => ({
      ...current,
      latitude: draft.latitude,
      longitude: draft.longitude,
      locationSource: draft.source,
    }));
    setSubmitError(null);
    // Explicitly inform the user this updates the local draft only — never server persistence.
    toast(t('map.draftAppliedToast'), 'info');
  };

  const handleResetLocationDraft = () => {
    setFormValues((current) => ({
      ...current,
      latitude: savedCoords ? savedCoords.latitude : null,
      longitude: savedCoords ? savedCoords.longitude : null,
      locationSource: savedCoords ? 'saved' : null,
    }));
  };

  const hasValidationError = (key: keyof StoreFormValues) =>
    fieldErrors[key] ? t(formErrorKeys[fieldErrors[key]!]) : undefined;

  return (
    <>
      <SectionCard
        title={t('settings.restaurantTitle')}
        subtitle={t('settings.restaurantSubtitle')}
        className={styles.card}
        action={
          editing ? (
            <Badge tone="accent">{t('store.editModeBadge')}</Badge>
          ) : (
            <div className={styles.headerActions}>
              {!OWNER_STORE_MUTATION_PERMISSIONS.update && (
                <Badge tone="neutral">{t('store.managedByAdminBadge')}</Badge>
              )}
              <Button
                variant="secondary"
                size="sm"
                icon={<Pencil size={14} strokeWidth={1.8} aria-hidden="true" />}
                onClick={startEditing}
              >
                {t('store.editButton')}
              </Button>
            </div>
          )
        }
      >
        {!editing ? (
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
                    {store.deliveryFee !== null && store.deliveryFee > 0
                      ? formatCurrency(store.deliveryFee, locale)
                      : t('store.notProvided')}
                  </p>
                </div>
              </div>

              <div className={styles.detailRow}>
                <span className={styles.scopeRowIcon} aria-hidden="true">
                  <UtensilsCrossed size={15} strokeWidth={1.8} />
                </span>
                <div className={styles.detailContent}>
                  <p className={styles.scopeLabel}>{t('store.fieldCuisines')}</p>
                  {store.cuisines.length > 0 ? (
                    <div className={styles.cuisineTags}>
                      {store.cuisines.map((cuisine, index) => {
                        const label = getStoreCuisineName(cuisine, locale);
                        if (!label) return null;
                        return (
                          <Badge key={`${label}-${index}`} tone="neutral">
                            {label}
                          </Badge>
                        );
                      })}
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
                        <img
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

            {!OWNER_STORE_MUTATION_PERMISSIONS.update && (
              <p className={styles.contractNote}>
                <Info size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>{t('store.readOnlyNote')}</span>
              </p>
            )}
          </div>
        ) : (
          <form className={styles.editForm} onSubmit={handleSubmit} noValidate>
            {!OWNER_STORE_MUTATION_PERMISSIONS.update && (
              <div className={styles.permissionNotice} role="note">
                <Lock size={15} strokeWidth={1.8} aria-hidden="true" />
                <div>
                  <p className={styles.noticeTitle}>{t('store.mutationBlockedTitle')}</p>
                  <p className={styles.noticeBody}>{t('store.mutationBlockedBody')}</p>
                </div>
              </div>
            )}

            {submitError && (
              <div className={styles.errorBanner} role="alert">
                <AlertTriangle size={15} strokeWidth={1.8} aria-hidden="true" />
                <p>{submitError}</p>
              </div>
            )}

            <fieldset className={styles.formSection}>
              <legend className={styles.sectionLegend}>{t('store.sectionBasic')}</legend>
              <div className={styles.formGrid}>
                <Input
                  label={t('store.fieldNameAr')}
                  value={formValues.nameAr}
                  onChange={(event) => updateField('nameAr', event.target.value)}
                  error={hasValidationError('nameAr')}
                  maxLength={STORE_LIMITS.maxNameLength}
                  dir="rtl"
                  required
                />
                <Input
                  label={t('store.fieldNameEn')}
                  value={formValues.nameEn}
                  onChange={(event) => updateField('nameEn', event.target.value)}
                  error={hasValidationError('nameEn')}
                  maxLength={STORE_LIMITS.maxNameLength}
                  dir="ltr"
                  required
                />
                <Input
                  label={t('store.fieldPhone')}
                  type="tel"
                  value={formValues.phoneNumber}
                  onChange={(event) => updateField('phoneNumber', event.target.value)}
                  error={hasValidationError('phoneNumber')}
                  maxLength={STORE_LIMITS.maxPhoneLength}
                  startIcon={<Phone size={15} strokeWidth={1.7} aria-hidden="true" />}
                  dir="ltr"
                  required
                />
                <Input
                  label={t('store.fieldAddress')}
                  value={formValues.address}
                  onChange={(event) => updateField('address', event.target.value)}
                  error={hasValidationError('address')}
                  maxLength={STORE_LIMITS.maxAddressLength}
                  startIcon={<MapPin size={15} strokeWidth={1.7} aria-hidden="true" />}
                  dir="auto"
                  required
                />
              </div>
            </fieldset>

            <fieldset className={styles.formSection}>
              <legend className={styles.sectionLegend}>{t('store.sectionBranding')}</legend>
              <div className={styles.brandingRow}>
                <StoreLogo
                  name={formValues.nameAr || formValues.nameEn || name}
                  iconUrl={formValues.iconUrl || store.iconUrl}
                  size="lg"
                />
                <div className={styles.brandingBody}>
                  <div className={styles.brandingActions}>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className={styles.hiddenFileInput}
                      aria-label={t('store.uploadIconButton')}
                      onChange={(event) => void handleIconFileChange(event)}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={uploading}
                      disabled={saving}
                      icon={<Upload size={14} strokeWidth={1.8} aria-hidden="true" />}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {uploading ? t('store.uploadingIconButton') : t('store.uploadIconButton')}
                    </Button>
                  </div>
                  <p className={styles.fieldHelper}>{t('store.uploadIconHint')}</p>
                  {uploadError && (
                    <p className={styles.inlineError} role="alert">
                      {uploadError}
                    </p>
                  )}
                </div>
              </div>
            </fieldset>

            <fieldset className={styles.formSection}>
              <legend className={styles.sectionLegend}>{t('store.sectionDescription')}</legend>
              <div className={styles.formGrid}>
                <Textarea
                  label={t('store.fieldDescriptionAr')}
                  value={formValues.descriptionAr}
                  onChange={(event) => updateField('descriptionAr', event.target.value)}
                  error={hasValidationError('descriptionAr')}
                  maxLength={STORE_LIMITS.maxDescriptionLength}
                  dir="rtl"
                />
                <Textarea
                  label={t('store.fieldDescriptionEn')}
                  value={formValues.descriptionEn}
                  onChange={(event) => updateField('descriptionEn', event.target.value)}
                  error={hasValidationError('descriptionEn')}
                  maxLength={STORE_LIMITS.maxDescriptionLength}
                  dir="ltr"
                />
              </div>
            </fieldset>

            <fieldset className={styles.formSection}>
              <legend className={styles.sectionLegend}>{t('store.sectionClassification')}</legend>
              <div className={styles.formGrid}>
                <Select
                  label={t('store.fieldMainCategory')}
                  value={formValues.mainCategoryId}
                  onChange={(event) => updateField('mainCategoryId', event.target.value)}
                  options={mainCategoryOptions}
                  disabled={catalogLoading || mainCategories.length === 0}
                  hint={
                    mainCategoriesFailed ? t('store.fieldMainCategoryUnavailable') : undefined
                  }
                />

                <div className={styles.cuisineBlock}>
                  <span className={styles.customFieldLabel}>{t('store.fieldCuisines')}</span>
                  {catalogLoading ? (
                    <p className={styles.fieldHelper}>{t('store.cuisinesLoading')}</p>
                  ) : cuisineResolution.editable && availableCuisines.length > 0 ? (
                    <div className={styles.cuisinePicker} role="group" aria-label={t('store.fieldCuisines')}>
                      {availableCuisines.map((option) => {
                        const selected = formValues.cuisineIds.includes(option.id);
                        const label =
                          locale === 'ar'
                            ? option.nameAr || option.nameEn
                            : option.nameEn || option.nameAr;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            className={cx(styles.cuisineChip, selected && styles.cuisineChipActive)}
                            aria-pressed={selected}
                            onClick={() => toggleCuisine(option.id)}
                          >
                            {selected && <Check size={12} strokeWidth={2.2} aria-hidden="true" />}
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <>
                      {store.cuisines.length > 0 && (
                        <div className={styles.cuisineTags}>
                          {store.cuisines.map((cuisine, index) => {
                            const label = getStoreCuisineName(cuisine, locale);
                            if (!label) return null;
                            return (
                              <Badge key={`${label}-${index}`} tone="neutral">
                                {label}
                              </Badge>
                            );
                          })}
                        </div>
                      )}
                      <p className={styles.fieldHelper}>{t('store.cuisinesPreservedNote')}</p>
                    </>
                  )}
                </div>
              </div>
            </fieldset>

            <fieldset className={styles.formSection}>
              <legend className={styles.sectionLegend}>{t('store.sectionHours')}</legend>
              <div className={styles.formGrid}>
                <Input
                  label={t('store.fieldOpenTime')}
                  type="time"
                  value={formValues.openTime}
                  onChange={(event) => updateField('openTime', event.target.value)}
                  error={hasValidationError('openTime')}
                  dir="ltr"
                />
                <Input
                  label={t('store.fieldCloseTime')}
                  type="time"
                  value={formValues.closeTime}
                  onChange={(event) => updateField('closeTime', event.target.value)}
                  error={hasValidationError('closeTime')}
                  dir="ltr"
                />
              </div>
            </fieldset>

            <fieldset className={styles.formSection}>
              <legend className={styles.sectionLegend}>{t('store.sectionDelivery')}</legend>
              <div className={styles.deliveryGrid}>
                <Select
                  label={t('store.fieldPriceLevel')}
                  value={formValues.priceLevel}
                  onChange={(event) =>
                    updateField('priceLevel', event.target.value as '1' | '2' | '3')
                  }
                  options={priceLevelOptions}
                  error={hasValidationError('priceLevel')}
                />
                <Input
                  label={t('store.fieldDeliveryTime')}
                  type="number"
                  min={STORE_LIMITS.minDeliveryTimeMinutes}
                  max={STORE_LIMITS.maxDeliveryTimeMinutes}
                  step={1}
                  value={formValues.deliveryTimeMinutes}
                  onChange={(event) => updateField('deliveryTimeMinutes', event.target.value)}
                  error={hasValidationError('deliveryTimeMinutes')}
                  dir="ltr"
                />
                <Input
                  label={t('store.fieldDeliveryFee')}
                  type="number"
                  min={STORE_LIMITS.minDeliveryFee}
                  max={STORE_LIMITS.maxDeliveryFee}
                  step="0.5"
                  value={formValues.deliveryFee}
                  onChange={(event) => updateField('deliveryFee', event.target.value)}
                  error={hasValidationError('deliveryFee')}
                  dir="ltr"
                />
              </div>
            </fieldset>

            <fieldset className={styles.formSection}>
              <legend className={styles.sectionLegend}>{t('store.sectionLocation')}</legend>
              <div className={styles.preservedGrid}>
                <div className={styles.preservedBox}>
                  <div className={styles.locationHeaderRow}>
                    <p className={styles.scopeLabel}>{t('store.fieldLocation')}</p>
                    {formValues.locationSource === 'saved' && (
                      <Badge tone="success" dot>
                        {t('map.sourceSaved')}
                      </Badge>
                    )}
                    {formValues.locationSource === 'gps' && (
                      <Badge tone="info" dot>
                        {t('map.sourceGps')}
                      </Badge>
                    )}
                    {formValues.locationSource === 'manual' && (
                      <Badge tone="accent" dot>
                        {t('map.sourceManual')}
                      </Badge>
                    )}
                  </div>
                  {hasDraftCoordinates ? (
                    <p className={styles.coordsPreview} dir="ltr">
                      {formatCoordinate(formValues.latitude!)}, {formatCoordinate(formValues.longitude!)}
                    </p>
                  ) : (
                    <p className={styles.preservedValue}>{t('store.locationNotSet')}</p>
                  )}
                  <p className={styles.fieldHelper}>{t('map.draftOnlyNote')}</p>
                  <div className={styles.locationActions}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={<MapIcon size={14} strokeWidth={1.8} aria-hidden="true" />}
                      onClick={() => setMapPickerOpen(true)}
                    >
                      {t('map.openPickerButton')}
                    </Button>
                    {activeDraftForMap && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        icon={<RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />}
                        onClick={handleResetLocationDraft}
                      >
                        {t('map.resetToSaved')}
                      </Button>
                    )}
                  </div>
                </div>

                <div className={styles.preservedBox}>
                  <p className={styles.scopeLabel}>{t('store.fieldGallery')}</p>
                  <p className={styles.preservedValue}>
                    {store.images.length > 0
                      ? t('store.galleryCount', {
                          count: formatNumber(store.images.length, locale),
                        })
                      : t('store.galleryEmpty')}
                  </p>
                  <p className={styles.fieldHelper}>{t('store.galleryPreservedNote')}</p>
                </div>
              </div>
            </fieldset>

            <fieldset className={styles.formSection}>
              <legend className={styles.sectionLegend}>{t('store.sectionStatus')}</legend>
              <div className={styles.statusReadOnly}>
                <Badge tone={store.isActive ? 'success' : 'neutral'} dot>
                  {store.isActive ? t('store.statusActive') : t('store.statusInactive')}
                </Badge>
                <p className={styles.fieldHelper}>{t('store.statusManagedByAdmin')}</p>
              </div>
            </fieldset>

            <div className={styles.formActions}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={saving}
                icon={<X size={14} strokeWidth={1.8} aria-hidden="true" />}
                onClick={handleCancelClick}
              >
                {t('store.cancelButton')}
              </Button>
              <Button
                type="submit"
                size="sm"
                loading={saving}
                disabled={uploading}
                icon={<Save size={14} strokeWidth={1.8} aria-hidden="true" />}
              >
                {saving ? t('store.savingButton') : t('store.saveButton')}
              </Button>
            </div>
          </form>
        )}
      </SectionCard>

      <Dialog
        open={discardDialogOpen}
        onClose={() => setDiscardDialogOpen(false)}
        title={t('store.unsavedTitle')}
        closeLabel={t('dialog.close')}
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDiscardDialogOpen(false)}
            >
              {t('store.unsavedKeepEditing')}
            </Button>
            <Button variant="danger" size="sm" onClick={confirmCancel}>
              {t('store.unsavedDiscard')}
            </Button>
          </>
        }
      >
        <p className={styles.dialogBody}>{t('store.unsavedBody')}</p>
      </Dialog>

      <StoreLocationPickerDialog
        open={mapPickerOpen}
        savedCoordinates={savedCoords}
        draftCoordinates={activeDraftForMap}
        onClose={() => setMapPickerOpen(false)}
        onConfirm={handleLocationConfirm}
      />
    </>
  );
}

function createEmptyValues(): StoreFormValues {
  return {
    nameAr: '',
    nameEn: '',
    phoneNumber: '',
    address: '',
    iconUrl: '',
    descriptionAr: '',
    descriptionEn: '',
    mainCategoryId: '',
    openTime: '',
    closeTime: '',
    priceLevel: '2',
    deliveryTimeMinutes: '',
    deliveryFee: '',
    latitude: null,
    longitude: null,
    locationSource: null,
    cuisineIds: [],
  };
}
