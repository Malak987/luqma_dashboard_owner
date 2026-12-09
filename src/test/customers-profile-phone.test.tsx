import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { ToastContext } from '../components/feedback/ToastContext';
import CustomersPage from '../features/customers/CustomersPage';
import { ProfileContext } from '../features/profile/session/context';
import type { OwnerProfile } from '../features/profile/domain/profile';
import { ProfileSettingsCard } from '../features/profile/ui/ProfileSettingsCard';
import { StoreContext } from '../features/store/session/context';
import { createVerifiedOwnerStoreScope } from '../features/store/domain/ownership';
import { I18nContext } from '../i18n/context';
import { en } from '../i18n/en';

const storeId = '11af08ba-0a33-485c-8c37-2bf190c6ad03';
const ownerId = 'b7e4c1a9-2d6f-4b8e-9a30-6c5f1d3e7b44';

const profile: OwnerProfile = {
  id: ownerId,
  name: 'Malak Owner',
  email: 'owner@example.com',
  phoneNumber: '01000000000',
  address: 'Sohag',
  role: 'Owner',
  emailConfirmed: true,
  phoneConfirmed: false,
  isArchived: false,
  createAt: '2026-11-11T00:00:00Z',
  updateAt: '2026-11-11T00:00:00Z',
};

function wrap(children: React.ReactNode) {
  return (
    <I18nContext.Provider
      value={{ locale: 'en', dir: 'ltr', t: (key) => en[key], setLocale: vi.fn(), toggleLocale: vi.fn() }}
    >
      <ToastContext.Provider value={{ toast: vi.fn(), dismiss: vi.fn() }}>{children}</ToastContext.Provider>
    </I18nContext.Provider>
  );
}

it('customers page renders its toolbar, privacy note and filters when a store is verified', () => {
  const scope = createVerifiedOwnerStoreScope({ storeId, ownerId }, ownerId);
  const markup = renderToStaticMarkup(
    wrap(
      <StoreContext.Provider
        value={{
          store: null,
          scope,
          status: 'idle',
          error: null,
          saving: false,
          saveError: null,
          reload: vi.fn(),
          updateStore: vi.fn(),
          uploadIcon: vi.fn(),
          clearSaveError: vi.fn(),
        }}
      >
        <MemoryRouter>
          <CustomersPage />
        </MemoryRouter>
      </StoreContext.Provider>,
    ),
  );
  expect(markup).toMatch(/<h1[^>]*>Customers<\/h1>/);
  expect(markup).toContain(en['customers.privacyNote']);
  expect(markup).toContain(en['customers.phoneConfirmed']);
  expect(markup).toContain(en['customers.phonePending']);
  expect(markup).toContain(en['customers.phoneUnknown']);
  expect(markup).toContain(en['customers.phoneFilterLabel']);
  // No email field anywhere on the customer surface.
  expect(markup).not.toContain('Email');
});

it('owner profile shows the phone state and offers confirmation when not verified', () => {
  const markup = renderToStaticMarkup(
    wrap(
      <ProfileContext.Provider
        value={{
          profile,
          status: 'success',
          error: null,
          reload: vi.fn(),
          save: vi.fn(),
          saving: false,
          saveError: null,
          refreshError: null,
        }}
      >
        <ProfileSettingsCard />
      </ProfileContext.Provider>,
    ),
  );
  expect(markup).toContain(en['profile.phonePending']);
  expect(markup).toContain(en['profile.confirmPhone']);
  expect(markup).toContain(en['profile.phoneVerifyHint']);
});

it('owner profile shows a verified phone without a confirm action', () => {
  const markup = renderToStaticMarkup(
    wrap(
      <ProfileContext.Provider
        value={{
          profile: { ...profile, phoneConfirmed: true },
          status: 'success',
          error: null,
          reload: vi.fn(),
          save: vi.fn(),
          saving: false,
          saveError: null,
          refreshError: null,
        }}
      >
        <ProfileSettingsCard />
      </ProfileContext.Provider>,
    ),
  );
  expect(markup).toContain(en['profile.phoneConfirmed']);
  expect(markup).not.toContain(en['profile.confirmPhone']);
});
