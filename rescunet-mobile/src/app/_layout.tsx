import { ActivityIndicator, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '@/components/Toast';
import { AppProvider } from '@/context/AppContext';
import { OwnerProvider, useOwner } from '@/context/OwnerContext';
import { SafetyProvider } from '@/context/SafetyContext';
import { ThemeProvider, useTheme } from '@/theme/ThemeContext';

/**
 * First launch (no owner profile in SecureStore) shows only the onboarding
 * screen; the tabs unlock once the profile is created.
 */
function RootNavigator() {
  const { colors, scheme } = useTheme();
  const { status } = useOwner();

  if (status === 'loading') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Protected guard={status === 'ready'}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="incident/[id]"
            options={{
              headerShown: true,
              title: 'Emergency details',
              headerStyle: { backgroundColor: colors.surface },
              headerTintColor: colors.text,
              headerShadowVisible: false,
            }}
          />
        </Stack.Protected>
        <Stack.Protected guard={status !== 'ready'}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ToastProvider>
          <OwnerProvider>
            <AppProvider>
              <SafetyProvider>
                <RootNavigator />
              </SafetyProvider>
            </AppProvider>
          </OwnerProvider>
        </ToastProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
