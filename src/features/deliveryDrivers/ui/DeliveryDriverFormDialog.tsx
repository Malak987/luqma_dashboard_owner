import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Hash, Phone } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Dialog } from '../../../components/ui/Dialog';
import { Input } from '../../../components/ui/Field';
import { useI18n } from '../../../i18n/context';
import type { TranslationKey } from '../../../i18n/en';
import { ApiError } from '../../../lib/api/errors';
import type { DeliveryDriverData, DeliveryDriverInput } from '../api/deliveryDriver.types';
import {
  DELIVERY_DRIVER_LIMITS,
  validateDeliveryDriverForm,
  type DeliveryDriverFormErrorCode,
  type DeliveryDriverFormErrors,
} from '../domain/deliveryDriverForm';
import styles from './DeliveryDriverFormDialog.module.css';

interface DeliveryDriverFormDialogProps {
  open: boolean;
  mode: 'create' | 'edit';
  driver: DeliveryDriverData | null;
  onClose: () => void;
  onSubmit: (input: DeliveryDriverInput) => Promise<void>;
}

const errorKeys: Record<DeliveryDriverFormErrorCode, TranslationKey> = {
  nameRequired: 'deliveryDrivers.errNameRequired',
  nameMaxLength: 'deliveryDrivers.errNameMaxLength',
  phoneRequired: 'deliveryDrivers.errPhoneRequired',
  phoneInvalid: 'deliveryDrivers.errPhoneInvalid',
  motorcycleRequired: 'deliveryDrivers.errMotorcycleRequired',
  motorcycleMaxLength: 'deliveryDrivers.errMotorcycleMaxLength',
};

export function DeliveryDriverFormDialog({
  open,
  mode,
  driver,
  onClose,
  onSubmit,
}: DeliveryDriverFormDialogProps) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [motorcycleNumber, setMotorcycleNumber] = useState('');
  const [errors, setErrors] = useState<DeliveryDriverFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    submittingRef.current = false;
    if (!open) {
      return;
    }

    if (mode === 'edit' && driver) {
      setName(driver.name);
      setPhoneNumber(driver.phoneNumber);
      setMotorcycleNumber(driver.motorcycleNumber);
    } else {
      setName('');
      setPhoneNumber('');
      setMotorcycleNumber('');
    }

    setErrors({});
    setSubmitError(null);
    setSaving(false);
  }, [driver, mode, open]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current || saving) {
      return;
    }

    const nextErrors = validateDeliveryDriverForm({ name, phoneNumber, motorcycleNumber });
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
        phoneNumber: phoneNumber.trim(),
        motorcycleNumber: motorcycleNumber.trim(),
      });
    } catch (caught) {
      const forbidden =
        caught instanceof ApiError &&
        (caught.kind === 'forbidden' || caught.kind === 'ownership-unverified');
      setSubmitError(
        forbidden ? t('deliveryDrivers.forbiddenError') : t('deliveryDrivers.saveError'),
      );
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const title =
    mode === 'create' ? t('deliveryDrivers.createTitle') : t('deliveryDrivers.editTitle');
  const subtitle =
    mode === 'create' ? t('deliveryDrivers.createSubtitle') : t('deliveryDrivers.editSubtitle');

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
          <Button type="submit" form="delivery-driver-form" size="sm" loading={saving}>
            {saving
              ? t('deliveryDrivers.saving')
              : mode === 'create'
                ? t('deliveryDrivers.createSubmit')
                : t('deliveryDrivers.updateSubmit')}
          </Button>
        </>
      }
    >
      <form id="delivery-driver-form" className={styles.form} onSubmit={handleSubmit} noValidate>
        {submitError && (
          <div className={styles.errorBanner} role="alert">
            {submitError}
          </div>
        )}

        <Input
          label={t('deliveryDrivers.fieldName')}
          placeholder={t('deliveryDrivers.fieldNamePlaceholder')}
          value={name}
          maxLength={DELIVERY_DRIVER_LIMITS.maxNameLength}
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
          label={t('deliveryDrivers.fieldPhone')}
          placeholder={t('deliveryDrivers.fieldPhonePlaceholder')}
          type="tel"
          value={phoneNumber}
          maxLength={DELIVERY_DRIVER_LIMITS.maxPhoneLength}
          startIcon={<Phone size={15} strokeWidth={1.7} aria-hidden="true" />}
          onChange={(event) => {
            setPhoneNumber(event.target.value);
            setSubmitError(null);
            if (errors.phoneNumber) {
              setErrors((current) => ({ ...current, phoneNumber: undefined }));
            }
          }}
          error={errors.phoneNumber ? t(errorKeys[errors.phoneNumber]) : undefined}
          dir="ltr"
          required
        />

        <Input
          label={t('deliveryDrivers.fieldMotorcycle')}
          placeholder={t('deliveryDrivers.fieldMotorcyclePlaceholder')}
          value={motorcycleNumber}
          maxLength={DELIVERY_DRIVER_LIMITS.maxMotorcycleLength}
          startIcon={<Hash size={15} strokeWidth={1.7} aria-hidden="true" />}
          onChange={(event) => {
            setMotorcycleNumber(event.target.value);
            setSubmitError(null);
            if (errors.motorcycleNumber) {
              setErrors((current) => ({ ...current, motorcycleNumber: undefined }));
            }
          }}
          error={errors.motorcycleNumber ? t(errorKeys[errors.motorcycleNumber]) : undefined}
          dir="auto"
          required
        />
      </form>
    </Dialog>
  );
}
