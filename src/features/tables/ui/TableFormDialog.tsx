import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { Input } from '../../../components/ui/Field';
import { useI18n } from '../../../i18n/context';
import type { TranslationKey } from '../../../i18n/en';
import { ApiError } from '../../../lib/api/errors';
import type { TableData, TableInput } from '../api/table.types';
import {
  TABLE_LIMITS,
  validateTableForm,
  type TableFormErrorCode,
  type TableFormErrors,
} from '../domain/tableForm';
import styles from './TableFormDialog.module.css';

interface TableFormDialogProps {
  open: boolean;
  mode: 'create' | 'edit';
  table: TableData | null;
  onClose: () => void;
  onSubmit: (input: TableInput) => Promise<void>;
}

const errorKeys: Record<TableFormErrorCode, TranslationKey> = {
  nameRequired: 'tables.errNameRequired',
  nameMaxLength: 'tables.errNameMaxLength',
  capacityInvalid: 'tables.errCapacityInvalid',
};

export function TableFormDialog({
  open,
  mode,
  table,
  onClose,
  onSubmit,
}: TableFormDialogProps) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [errors, setErrors] = useState<TableFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    submittingRef.current = false;
    if (!open) {
      return;
    }

    if (mode === 'edit' && table) {
      setName(table.name);
      setCapacity(String(table.capacity));
    } else {
      setName('');
      setCapacity('4');
    }

    setErrors({});
    setSubmitError(null);
    setSaving(false);
  }, [mode, open, table]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || saving) {
      return;
    }

    const nextErrors = validateTableForm({ name, capacity });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    setSubmitError(null);

    try {
      await onSubmit({
        name: name.trim(),
        capacity: Number(capacity.trim()),
      });
    } catch (caught) {
      const forbidden =
        caught instanceof ApiError &&
        (caught.kind === 'forbidden' || caught.kind === 'ownership-unverified');
      setSubmitError(forbidden ? t('tables.forbiddenError') : t('tables.saveError'));
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const title = mode === 'create' ? t('tables.createTitle') : t('tables.editTitle');
  const subtitle = mode === 'create' ? t('tables.createSubtitle') : t('tables.editSubtitle');

  return (
    <Dialog
      open={open}
      onClose={saving ? () => undefined : onClose}
      title={title}
      description={subtitle}
      size="sm"
      closeLabel={t('dialog.close')}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={saving} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form="table-form" size="sm" loading={saving}>
            {saving
              ? t('tables.saving')
              : mode === 'create'
                ? t('tables.createSubmit')
                : t('tables.updateSubmit')}
          </Button>
        </>
      }
    >
      <form id="table-form" className={styles.form} onSubmit={handleSubmit} noValidate>
        {submitError && (
          <div className={styles.errorBanner} role="alert">
            {submitError}
          </div>
        )}

        <Input
          label={t('tables.fieldName')}
          placeholder={t('tables.fieldNamePlaceholder')}
          value={name}
          maxLength={TABLE_LIMITS.maxNameLength}
          onChange={(event) => {
            setName(event.target.value);
            setSubmitError(null);
            if (errors.name) {
              setErrors((current) => ({ ...current, name: undefined }));
            }
          }}
          error={errors.name ? t(errorKeys[errors.name]) : undefined}
          dir="auto"
          required
        />

        <Input
          label={t('tables.fieldCapacity')}
          hint={t('tables.fieldCapacityHint')}
          type="number"
          min={TABLE_LIMITS.minCapacity}
          max={TABLE_LIMITS.maxCapacity}
          step={1}
          inputMode="numeric"
          value={capacity}
          onChange={(event) => {
            setCapacity(event.target.value);
            setSubmitError(null);
            if (errors.capacity) {
              setErrors((current) => ({ ...current, capacity: undefined }));
            }
          }}
          error={errors.capacity ? t(errorKeys[errors.capacity]) : undefined}
          dir="ltr"
          required
        />
      </form>
    </Dialog>
  );
}
