import { render, screen, userEvent, waitFor } from '@testing-library/react-native';

const USER = '11111111-1111-4111-8111-111111111111';
const mockPurchase = jest.fn();
const mockRestore = jest.fn();
const mockSync = jest.fn();
const mockRefresh = jest.fn();
const mockAvailable = jest.fn();
const mockEntitlement = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockCanGoBack = jest.fn();
const mockDismissAll = jest.fn();
const mockProve = jest.fn();

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-purchases', () => ({}));
jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    back: () => mockBack(),
    replace: (...a: unknown[]) => mockReplace(...a),
    canGoBack: () => mockCanGoBack(),
    canDismiss: () => mockCanGoBack(),
    dismissAll: () => mockDismissAll(),
  },
  Link: () => null,
}));
jest.mock('@/lib/config', () => ({ config: { termsUrl: 'https://x.test/terms', privacyUrl: 'https://x.test/privacy' } }));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ session: { user: { id: '11111111-1111-4111-8111-111111111111' } }, signOut: jest.fn() }),
}));
jest.mock('@/lib/billing', () => ({
  billingAvailable: () => mockAvailable(),
  loadPlans: async () => ({
    monthly: { identifier: '$rc_monthly', product: { price: 3.99, priceString: '€3.99' } },
    annual: { identifier: '$rc_annual', product: { price: 29.99, priceString: '€29.99' } },
    annualSavingPercent: 37,
  }),
  purchase: (...a: unknown[]) => mockPurchase(...a),
  restore: (...a: unknown[]) => mockRestore(...a),
}));
jest.mock('@/lib/api', () => ({ api: { syncBilling: () => mockSync() } }));
jest.mock('@/lib/prove', () => ({ proveTeam: (...a: unknown[]) => mockProve(...a) }));
jest.mock('@/lib/query', () => ({
  refreshAccount: () => mockRefresh(),
  useEntitlement: () => ({ data: mockEntitlement(), isFetching: false }),
}));

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Paywall from '@/app/paywall';

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <Paywall />
    </QueryClientProvider>,
  );
  await screen.findByText('€29.99 / year');
}

beforeEach(() => {
  [
    mockPurchase,
    mockRestore,
    mockSync,
    mockRefresh,
    mockAvailable,
    mockEntitlement,
    mockBack,
    mockReplace,
    mockCanGoBack,
    mockDismissAll,
    mockProve,
  ].forEach((m) => m.mockReset());
  mockCanGoBack.mockReturnValue(true);
  mockEntitlement.mockReturnValue({ status: 'EXPIRED', premium: false });
  mockAvailable.mockReturnValue(true);
  mockSync.mockResolvedValue({ premium: true });
});

test('prices and the saving come from the store', async () => {
  await show();
  expect(screen.getByText('€3.99 / month')).toBeTruthy();
  expect(screen.getByText('Save 37% vs monthly')).toBeTruthy();
  expect(screen.getByText('Your free trial or subscription has ended.')).toBeTruthy();
});

test('the renewal disclosure names the selected price and how to cancel', async () => {
  const user = userEvent.setup();
  await show();
  expect(screen.getByText(/€29\.99 per year, charged to your .* when you confirm\./)).toBeTruthy();
  expect(screen.getByText(/renews automatically unless cancelled at least 24 hours/)).toBeTruthy();
  await user.press(screen.getByText('€3.99 / month'));
  expect(screen.getByText(/€3\.99 per month/)).toBeTruthy();
});

test('buying asks the server to confirm, and only the server unlocks', async () => {
  const user = userEvent.setup();
  mockPurchase.mockResolvedValue('purchased');
  await show();
  await user.press(screen.getByText('Subscribe'));
  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  expect(mockPurchase).toHaveBeenCalledWith(expect.objectContaining({ identifier: '$rc_annual' }), USER);
  expect(mockSync).toHaveBeenCalled();
});

test('a cancelled purchase does nothing', async () => {
  const user = userEvent.setup();
  mockPurchase.mockResolvedValue('cancelled');
  await show();
  await user.press(screen.getByText('Subscribe'));
  await waitFor(() => expect(mockPurchase).toHaveBeenCalled());
  expect(mockSync).not.toHaveBeenCalled();
});

test('a pending purchase explains the wait', async () => {
  const user = userEvent.setup();
  mockPurchase.mockResolvedValue('pending');
  await show();
  await user.press(screen.getByText('Subscribe'));
  expect(await screen.findByText(/waiting for approval/)).toBeTruthy();
  expect(mockSync).not.toHaveBeenCalled();
});

test('restore with nothing to restore says so', async () => {
  const user = userEvent.setup();
  mockRestore.mockResolvedValue(undefined);
  mockSync.mockResolvedValue({ premium: false });
  await show();
  await user.press(screen.getByText('Restore purchases'));
  expect(await screen.findByText(/No active subscription was found/)).toBeTruthy();
});

test('without billing on the device the buttons cannot be used', async () => {
  mockAvailable.mockReturnValue(false);
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  await render(
    <QueryClientProvider client={client}>
      <Paywall />
    </QueryClientProvider>,
  );
  expect(screen.getByText('Subscriptions are not available on this device.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Subscribe' })).toBeDisabled();
});

describe('opened from Upgrade during the trial', () => {
  beforeEach(() => mockEntitlement.mockReturnValue({ status: 'TRIALING', premium: true }));

  test('can be dismissed, says what subscribing early means, and offers no sign-out', async () => {
    const user = userEvent.setup();
    await show();
    expect(screen.getByText('Keep every feature after your free trial.')).toBeTruthy();
    expect(screen.getByText(/starts your paid plan straight away/)).toBeTruthy();
    expect(screen.queryByText('Sign out')).toBeNull();
    await user.press(screen.getByText('Not now'));
    expect(mockBack).toHaveBeenCalled();
  });

  test('a trial is not mistaken for a confirmed purchase', async () => {
    const user = userEvent.setup();
    mockPurchase.mockResolvedValue('purchased');
    // The server could not find the subscription yet; the trial still grants access.
    mockSync.mockResolvedValue({ premium: true, status: 'TRIALING', provider: 'TRIAL' });
    await show();
    await user.press(screen.getByText('Subscribe'));
    expect(await screen.findByText(/Payment received\. Confirming with the store/)).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });

  test('closes itself once the server confirms the purchase', async () => {
    const user = userEvent.setup();
    mockPurchase.mockResolvedValue('purchased');
    await show();
    await user.press(screen.getByText('Subscribe'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });
});

test('when access has ended there is no way to dismiss it', async () => {
  await show();
  expect(screen.queryByText('Not now')).toBeNull();
  expect(screen.getByText('Sign out')).toBeTruthy();
});

describe('required, as the first screen with nothing behind it', () => {
  // The server grants access once the refresh after the sync lands.
  beforeEach(() => {
    mockCanGoBack.mockReturnValue(false);
    mockRefresh.mockImplementation(async () => {
      mockEntitlement.mockReturnValue({ status: 'ACTIVE', premium: true });
    });
  });

  // App Review (2.1(b)): bought a subscription and was left on the paywall.
  test('a confirmed purchase moves on to the app', async () => {
    const user = userEvent.setup();
    mockPurchase.mockResolvedValue('purchased');
    mockSync.mockResolvedValue({ premium: true, status: 'ACTIVE', provider: 'APPLE' });
    await show();
    await user.press(screen.getByText('Subscribe'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'));
    expect(mockBack).not.toHaveBeenCalled();
  });

  test('a restored subscription moves on to the app', async () => {
    const user = userEvent.setup();
    mockRestore.mockResolvedValue(undefined);
    mockSync.mockResolvedValue({ premium: true, status: 'ACTIVE', provider: 'APPLE' });
    await show();
    await user.press(screen.getByText('Restore purchases'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'));
  });

  test('a trial started from the prove screen above it clears both', async () => {
    // Proving pushed a screen on top; the trial then grants access.
    mockCanGoBack.mockReturnValue(true);
    const view = await render(
      <QueryClientProvider client={new QueryClient()}>
        <Paywall />
      </QueryClientProvider>,
    );
    expect(mockReplace).not.toHaveBeenCalled();
    mockEntitlement.mockReturnValue({ status: 'TRIALING', premium: true });
    await view.rerender(
      <QueryClientProvider client={new QueryClient()}>
        <Paywall />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/'));
    expect(mockDismissAll).toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });

  test('stays while the server has not granted access', async () => {
    const user = userEvent.setup();
    mockPurchase.mockResolvedValue('purchased');
    mockSync.mockResolvedValue({ premium: false });
    mockRefresh.mockResolvedValue(undefined);
    await show();
    await user.press(screen.getByText('Subscribe'));
    expect(await screen.findByText(/Payment received\. Confirming with the store/)).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
  });
});


test('a team connected by ID is offered its trial, not told it was used', async () => {
  // Status NONE alone cannot tell "never had a trial" from "used it up"; the
  // server says which by naming the team whose proof would start one.
  mockEntitlement.mockReturnValue({ status: 'NONE', premium: false, prove_to_start_trial: 1234 });
  mockProve.mockResolvedValue(undefined);
  await show();

  expect(screen.getByText('Prove your team is yours to start a 30-day free trial.')).toBeTruthy();
  expect(screen.queryByText('This team has already used its free trial.')).toBeNull();
  await userEvent.setup().press(screen.getByTestId('paywall-start-trial'));
  expect(mockProve).toHaveBeenCalledWith(1234);
});

test('a team whose trial is spent is told so, with no offer', async () => {
  mockEntitlement.mockReturnValue({ status: 'NONE', premium: false, prove_to_start_trial: null });
  await show();
  expect(screen.getByText('This team has already used its free trial.')).toBeTruthy();
  expect(screen.queryByTestId('paywall-trial-offer')).toBeNull();
});
