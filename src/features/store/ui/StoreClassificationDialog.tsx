import { useEffect, useMemo, useState } from 'react';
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
  cuisineSelectionMatchesMainCategory,
  groupCuisinesByMainCategory,
  resolveMainCategoryId,
  resolveStoreCuisineSelection,
} from '../domain/storeForm';
import { useStore } from '../session/context';
import styles from './StoreClassificationDialog.module.css';

interface StoreClassificationDialogProps {
  open: boolean;
  onClose: () => void;
}

/** Catalog load state — categories and cuisines are fetched in parallel. */
interface CatalogState {
  categories: OwnerMainCategory[];
  cuisines: OwnerCuisineOption[];
}

const EMPTY_CATALOG: CatalogState = { categories: [], cuisines: [] };

/**
 * Lets the Owner say **which** restaurant they run, without ever creating
 * catalog data.
 *
 * Luqma staff (Super Admin) own `MainCategory` and `Cuisine`; the owner only
 * picks a main category and the cuisines filed under it. The choice is saved
 * through the already-verified `PUT /api/Store/Update/{id}` payload
 * (`mainCategoryId` + `cuisineIds`), never through the admin catalog endpoints.
 */
export function StoreClassificationDialog({ open, onClose }: StoreClassificationDialogProps) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const { store, saving, saveError, updateStore, clearSaveError } = useStore();

  const [catalog, setCatalog] = useState<CatalogState>(EMPTY_CATALOG);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [mainCategoryId, setMainCategoryId] = useState('');
  const [selectedCuisineIds, setSelectedCuisineIds] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const mainCategoryName = (category: OwnerMainCategory) =>
    locale === 'ar' ? category.nameAr || category.nameEn : category.nameEn || category.nameAr;

  const cuisineName = (cuisine: OwnerCuisineOption) =>
    locale === 'ar' ? cuisine.nameAr || cuisine.nameEn : cuisine.nameEn || cuisine.nameAr;

  // Seed the dialog from the store's current classification once per opening.
  useEffect(() => {
    if (!open || !store) return;
    setMainCategoryId(resolveMainCategoryId(store, catalog.categories));
    setSelectedCuisineIds(resolveStoreCuisineSelection(store, catalog.cuisines).ids);
    setFormError(null);
  }, [open, store, catalog]);

  // Load both catalogs in parallel; failures never block the dialog forever.
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setLoadError(false);
    Promise.all([getMainCategories(true), getCuisines(true)])
      .then(([categories, cuisines]) => {
        if (!active) return;
        setCatalog({ categories, cuisines });
      })
      .catch((caught) => {
        if (!active) return;
        // A 400 on `onlyActive` means the filter is unsupported; retry the
        // plain listing once instead of hiding the catalog from the owner.
        if (caught instanceof ApiError && caught.status === 400) {
          return Promise.all([getMainCategories(false), getCuisines(false)])
            .then(([categories, cuisines]) => {
              if (active) setCatalog({ categories, cuisines });
            })
            .catch(() => {
              if (active) setLoadError(true);
            });
        }
        setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  const groups = useMemo(
    () => groupCuisinesByMainCategory(catalog.cuisines, mainCategoryId || null),
    [catalog.cuisines, mainCategoryId],
  );

  /** Cuisines the owner may pick right now: the selected category's, or all. */
  const visibleGroups = useMemo(() => {
    if (mainCategoryId === '') return groups;
    const target = mainCategoryId.toLowerCase();
    const matching = groups.filter(
      (group) => group.mainCategoryId !== null && group.mainCategoryId.toLowerCase() === target,
    );
    // Show unlinked cuisines too — they are valid picks, just unfiled.
    const unlinked = groups.filter((group) => group.mainCategoryId === null);
    return [...matching, ...unlinked];
  }, [groups, mainCategoryId]);

  const toggleCuisine = (id: string) => {
    setFormError(null);
    setSelectedCuisineIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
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
    if (!cuisineSelectionMatchesMainCategory(selectedCuisineIds, mainCategoryId, catalog.cuisines)) {
      setFormError(t('store.classificationMixError'));
      return;
    }

    // Build the full verified payload from the store's current state so nothing
    // else (name, hours, fees, coordinates, images) is changed by this dialog.
    const values = {
      ...createStoreFormValues(store, catalog.categories, catalog.cuisines),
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
              onChange={(event) => {
                setMainCategoryId(event.target.value);
                setFormError(null);
              }}
              options={catalog.categories.map((category) => ({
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

            {visibleGroups.length === 0 ? (
              <p className={styles.state}>{t('store.classificationNoCuisines')}</p>
            ) : (
              visibleGroups.map((group) => {
                const category = catalog.categories.find(
                  (item) => item.id === group.mainCategoryId,
                );
                return (
                  <div className={styles.group} key={group.mainCategoryId ?? 'unlinked'}>
                    <p className={styles.groupTitle}>
                      {category ? mainCategoryName(category) : t('store.classificationOtherGroup')}
                    </p>
                    <div className={styles.chips}>
                      {group.cuisines.map((cuisine) => {
                        const selected = selectedCuisineIds.includes(cuisine.id);
                        return (
                          <button
                            type="button"
                            key={cuisine.id}
                            aria-pressed={selected}
                            data-selected={selected || undefined}
                            className={styles.chip}
                            onClick={() => toggleCuisine(cuisine.id)}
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
                  </div>
                );
              })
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
