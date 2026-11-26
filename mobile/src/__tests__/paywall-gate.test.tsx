import { act, renderRouter, screen } from 'expo-router/testing-library';
import { Slot, Stack } from 'expo-router';
import { useSyncExternalStore } from 'react';
import { Text } from 'react-native';

// App Review (2.1(b)) bought a subscription and stayed on the paywall: the
// server granted access, but the paywall route stayed open with access too,
// so nothing moved the user on, and navigating from the paywall in the same
// render as the gate change was dropped. These run the real Expo Router with
// the guard layout from _layout.tsx, reduced to access on or off.

let access = false;
const listeners = new Set<() => void>();
const useAccess = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => access,
  );
function grant() {
  access = true;
  listeners.forEach((l) => l());
}

const screens = {
  '(tabs)/_layout': () => <Slot />,
  '(tabs)/index': () => <Text>Home</Text>,
  paywall: () => <Text>Paywall</Text>,
  upgrade: () => <Text>Upgrade</Text>,
};

beforeEach(() => {
  access = false;
});

test('access granted on the required paywall lands the user in the app', async () => {
  function Layout() {
    const ready = useAccess();
    return (
      <Stack>
        <Stack.Protected guard={ready}>
          <Stack.Screen name="(tabs)" />
        </Stack.Protected>
        <Stack.Protected guard={!ready}>
          <Stack.Screen name="paywall" />
        </Stack.Protected>
        <Stack.Protected guard={ready}>
          <Stack.Screen name="upgrade" options={{ presentation: 'modal' }} />
        </Stack.Protected>
      </Stack>
    );
  }
  await renderRouter({ _layout: Layout, ...screens }, { initialUrl: '/paywall' });
  expect(screen.getByText('Paywall')).toBeTruthy();
  expect(screen.queryByText('Home')).toBeNull();

  await act(async () => grant());

  expect(await screen.findByText('Home')).toBeTruthy();
  expect(screen.queryByText('Paywall')).toBeNull();
});

test('control: with the paywall open in both states, the user is stranded', async () => {
  // The layout before the fix, kept to show the test above catches it.
  function Layout() {
    const ready = useAccess();
    return (
      <Stack>
        <Stack.Protected guard={ready}>
          <Stack.Screen name="(tabs)" />
        </Stack.Protected>
        <Stack.Protected guard>
          <Stack.Screen name="paywall" />
        </Stack.Protected>
      </Stack>
    );
  }
  await renderRouter({ _layout: Layout, ...screens }, { initialUrl: '/paywall' });
  await act(async () => grant());
  expect(screen.getByText('Paywall')).toBeTruthy();
  expect(screen.queryByText('Home')).toBeNull();
});
