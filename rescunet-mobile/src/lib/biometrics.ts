import * as LocalAuthentication from 'expo-local-authentication';

export type BiometricKind = 'fingerprint' | 'face' | 'iris' | 'biometrics';

export interface BiometricSupport {
  available: boolean; // hardware present AND something enrolled
  hasHardware: boolean;
  enrolled: boolean;
  kind: BiometricKind;
}

export async function getBiometricSupport(): Promise<BiometricSupport> {
  try {
    const [hasHardware, enrolled, types] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
      LocalAuthentication.supportedAuthenticationTypesAsync(),
    ]);
    const T = LocalAuthentication.AuthenticationType;
    const kind: BiometricKind = types.includes(T.FINGERPRINT)
      ? 'fingerprint'
      : types.includes(T.FACIAL_RECOGNITION)
        ? 'face'
        : types.includes(T.IRIS)
          ? 'iris'
          : 'biometrics';
    return { available: hasHardware && enrolled, hasHardware, enrolled, kind };
  } catch {
    return { available: false, hasHardware: false, enrolled: false, kind: 'biometrics' };
  }
}

export const biometricLabel = (k: BiometricKind) =>
  ({ fingerprint: 'Fingerprint', face: 'Face Unlock', iris: 'Iris', biometrics: 'Biometrics' })[k];

/**
 * Shows the system biometric prompt. The device passcode fallback is disabled
 * because the app offers its own Security PIN instead.
 */
export async function authenticate(promptMessage: string, cancelLabel = 'Cancel') {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel,
    disableDeviceFallback: true,
    requireConfirmation: false,
  });
  return result.success ? { success: true as const } : { success: false as const, error: result.error };
}
