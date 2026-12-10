import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Tag, UtensilsCrossed } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { Select } from '../../../components/ui/Field';
import { Badge } from '../../../components/ui/Primitives';
import { useToast } from '../../../components/feedback/ToastContext';
import { useI18n } from '../../../i18n/context';
import { ApiError } from '../../../lib/api/errors';
import { isUuid } from '../../../lib/uuid';
import { getCuisines, type OwnerCuisineOption } from '../../catalog/api/cuisine.api';
import { getMainCategories, type OwnerMainCategory } from '../../catalog/api/mainCategory.api';
import {
  buildOwnerStoreUpdatePayload,
  createStoreFormValues,
  mergeSelectedCuisines,
  resolveMainCategoryId,
  resolveStoreCuisineSelection,
  sortCuisines,
} from '../domain/storeForm';
import { useStore } from '../session/context';
import styles from './StoreClassificationDialog.module.css';

interface StoreClassificationDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Lets the Owner say **which** restaurant they run, without ever creating
 * catalog data.
 *
 * Luqma staff (Super Admin) own `MainCategory` and `Cuisine`; the owner only
 * picks a main category and the cuisines filed under it. Cuisines are fetched
 * per category with `GET /api/Cuisine/GetAll?onlyActive=&mainCategoryId=` — the
 * category link is a query filter, not a field on the cuisine payload. The
 * choice is saved through the already-verified
 * `PUT /api/Store/Update/{id}` (`mainCategoryId` + `cuisineIds`), never through
 * the admin catalog endpoints.
 */
export function StoreClassificationDialog({ open, onClose }: StoreClassificationDialogProps) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const { store, saving, saveError, updateStore, clearSaveError } = useStore();

  const [categories, setCategories] = useState<OwnerMainCategory[]>([]);
  /** Cuisines returned for the currently selected main category. */
  const [categoryCuisines, setCategoryCuisines] = useState<OwnerCuisineOption[]>([]);
  /** Cuisines that are selected but came from another category — kept visible. */
  const [retainedSelections, setRetainedSelections] = useState<OwnerCuisineOption[]>([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [cuisinesLoading, setCuisinesLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [mainCategoryId, setMainCategoryId] = useState('');
  const [selectedCuisineIds, setSelectedCuisineIds] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const categoryRequestId = useRef(0);

  const mainCategoryName = (category: OwnerMainCategory) =>
    locale === 'ar' ? category.nameAr || category.nameEn : category.nameEn || category.nameAr;

  const cuisineName = (cuisine: OwnerCuisineOption) =>
    locale === 'ar' ? cuisine.nameAr || cuisine.nameEn : cuisine.nameEn || cuisine.nameAr;

  // Load the main categories once per opening (they are the owner's entry point).
  useEffect(() => {
    if (!open) return;
    let active = true;
    setCategoriesLoading(true);
    setLoadError(false);
    const load = (onlyActive: boolean) =>
      getMainCategories(onlyActive).then((list) => {
        if (active) setCategories(list);
      });
    load(true)
      .catch(() =>
        // A 400 on `onlyActive` means the filter is unsupported — retry unfiltered
        // instead of hiding the catalog from the owner.
        load(false).catch(() => {
          if (active) setLoadError(true);
        }),
      )
      .finally(() => {
        if (active) setCategoriesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  // Seed the dialog from the store's current classification.
  useEffect(() => {
    if (!open || !store) return;
    setMainCategoryId(resolveMainCategoryId(store, categories));
    setSelectedCuisineIds(resolveStoreCuisineSelection(store, categoryCuisines).ids);
    setFormError(null);
  }, [open, store, categories, categoryCuisines]);

  // Fetch the cuisines of the selected category from the server.
  useEffect(() => {
    if (!open || !isUuid(mainCategoryId)) {
      setCategoryCuisines([]);
      return;
    }
    const requestId = ++categoryRequestId.current;
    let active = true;
    setCuisinesLoading(true);
    const load = (onlyActive: boolean) =>
      getCuisines(onlyActive, undefined, mainCategoryId).then((list) => {
        if (!active || requestId !== categoryRequestId.current) return;
        setCategoryCuisines(sortCuisines(list));
        if (!onlyActive) return;
      });
    load(true)
      .catch(() =>
        load(false).catch(() => {
          if (active && requestId === categoryRequestId.current) setCategoryCuisines([]);
        }),
      )
      .finally(() => {
        if (active && requestId === categoryRequestId.current) setCuisinesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, mainCategoryId]);

  /**
   * Everything the owner can see and toggle now: the selected category's
   * cuisines plus any selection kept from another category.
   */
  const visibleCuisines = useMemo(
    () => mergeSelectedCuisines(categoryCuisines, retainedSelections),
    [categoryCuisines, retainedSelections],
  );

  const retainedIds = useMemo(
    () => new Set(retainedSelections.map((cuisine) => cuisine.id.toLowerCase())),
    [retainedSelections],
  );

  const toggleCuisine = (cuisine: OwnerCuisineOption) => {
    setFormError(null);
    setSelectedCuisineIds((current) =>
      current.includes(cuisine.id)
        ? current.filter((item) => item !== cuisine.id)
        : [...current, cuisine.id],
    );
  };

  /**
   * Choosing a new category replaces the selection with that category's
   * cuisines: keeping a cuisine from another category would produce an
   * inconsistent store record the backend cannot place.
   */
  const changeMainCategory = (nextId: string) => {
    setMainCategoryId(nextId);
    setSelectedCuisineIds([]);
    setRetainedSelections([]);
    setCategoryCuisines([]);
    setFormError(null);
  };

  const save = async () => {
    if (!store) return;
    if (!isUuid(mainCategoryId)) {
      setFormError(t('store.classificationMainCategoryRequired'));
      return;
    }
    if (selectedCuisineIds.length === 0) {
      setFormError(t('store.classificationCuisinesRequired'));
      return;
    }

    // Build the full verified payload from the store's current state so nothing
    // else (name, hours, fees, coordinates, images) is changed by this dialog.
    const values = {
      ...createStoreFormValues(store, categories, visibleCuisines),
      mainCategoryId,
      cuisineIds: selectedCuisineIds,
    };
    const payload = buildOwnerStoreUpdatePayload(store, values, {
      cuisinesEditable: true,
      cuisinesDirty: true,
    });
    try {
      await updateStore({ ...payload, mainCategoryId, cuisineIds: selectedCuisineIds });
      toast(t('store.classificationSaved'), 'success');
      onClose();
    } catch {
      // The provider keeps `saveError`; the dialog renders its server reason.
      toast(t('store.classificationSaveError'), 'error');
    }
  };

  const currentSelectionLabel = store
    ? [
        store.mainCategoryNameAr || store.mainCategoryNameEn,
        ...store.cuisines.map((cuisine) =>
          locale === 'ar' ? cuisine.nameAr || cuisine.nameEn : cuisine.nameEn || cuisine.nameAr,
        ),
      ]
        .filter((part): part is string => Boolean(part && part.trim()))
        .join(' · ')
    : '';

  const loading = categoriesLoading;
  const nothingToPick = !cuisinesLoading && visibleCuisines.length === 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('store.classificationDialogTitle')}
      description={t('store.classificationDialogBody')}
      closeLabel={t('common.close')}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            loading={saving}
            disabled={loading || loadError || !store}
            icon={<Check size={15} strokeWidth={2.2} aria-hidden="true" />}
            onClick={() => void save()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      {loading ? (
        <p className={styles.state} aria-busy="true">
          {t('store.classificationLoading')}
        </p>
      ) : loadError ? (
        <p className={styles.error} role="alert">
          <AlertTriangle size={15} aria-hidden="true" /> {t('store.classificationLoadError')}
        </p>
      ) : (
        <>
          {currentSelectionLabel && <p className={styles.current}>{currentSelectionLabel}</p>}

          <section className={styles.section}>
            <div className={styles.sectionHead}>
              <Tag size={15} strokeWidth={1.9} aria-hidden="true" />
              <h3 className={styles.sectionTitle}>{t('store.classificationMainCategory')}</h3>
              <Badge tone="neutral">{t('store.classificationRequired')}</Badge>
            </div>
            <p className={styles.hint}>{t('store.classificationMainCategoryHint')}</p>
            <Select
              label={t('store.classificationMainCategory')}
              hideLabel
              required
              value={mainCategoryId}
              onChange={(event) => changeMainCategory(event.target.value)}
              options={categories.map((category) => ({
                value: category.id,
                label: mainCategoryName(category),
              }))}
            />
          </section>

          <section className={styles.section}>
            <div className={styles.sectionHead}>
              <UtensilsCrossed size={15} strokeWidth={1.9} aria-hidden="true" />
              <h3 className={styles.sectionTitle}>{t('store.classificationCuisines')}</h3>
              <Badge tone="accent">
                {t('store.classificationSelectedCount', { count: selectedCuisineIds.length })}
              </Badge>
            </div>
            <p className={styles.hint}>{t('store.classificationCuisinesHint')}</p>

            {cuisinesLoading ? (
              <p className={styles.state} aria-busy="true">
                {t('store.classificationLoading')}
              </p>
            ) : nothingToPick ? (
              <p className={styles.state}>{t('store.classificationNoCuisines')}</p>
            ) : (
              <div className={styles.chips}>
                {visibleCuisines.map((cuisine) => {
                  const selected = selectedCuisineIds.includes(cuisine.id);
                  const retained = retainedIds.has(cuisine.id.toLowerCase());
                  return (
                    <button
                      type="button"
                      key={cuisine.id}
                      aria-pressed={selected}
                      data-selected={selected || undefined}
                      data-retained={retained || undefined}
                      className={styles.chip}
                      title={retained ? t('store.classificationRetained') : undefined}
                      onClick={() => toggleCuisine(cuisine)}
                    >
                      {cuisine.imageUrl && (
                        <img
                          className={styles.chipImage}
                          src={cuisine.imageUrl}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <span>{cuisineName(cuisine)}</span>
                      {selected && <Check size={13} strokeWidth={2.6} aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {(formError || saveError) && (
            <p className={styles.error} role="alert">
              <AlertTriangle size={15} aria-hidden="true" />{' '}
              {formError ??
                (saveError instanceof ApiError && saveError.serverMessage
                  ? `${t('store.classificationSaveError')} ${t('orders.serverReason')} ${saveError.serverMessage}`
                  : t('store.classificationSaveError'))}
            </p>
          )}
          {saveError && (
            <Button variant="ghost" size="sm" onClick={clearSaveError}>
              {t('common.dismiss')}
            </Button>
          )}
        </>
      )}
    </Dialog>
  );
}
