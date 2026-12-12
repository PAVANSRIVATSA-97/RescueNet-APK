import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@/theme/ThemeContext';

export type ToastKind = 'success' | 'error' | 'info' | 'warning';

export interface ToastOptions {
  kind?: ToastKind;
  title: string;
  message?: string;
  /** Milliseconds before it hides; errors stay a little longer by default. */
  duration?: number;
}

interface ToastValue {
  show: (t: ToastOptions) => void;
  hide: () => void;
}

const ToastContext = createContext<ToastValue | null>(null);

const KIND: Record<ToastKind, { icon: keyof typeof MaterialCommunityIcons.glyphMap; color: string }> = {
  success: { icon: 'check-circle', color: '#16A34A' },
  error: { icon: 'alert-circle', color: '#DC2626' },
  warning: { icon: 'cloud-off-outline', color: '#D97706' },
  info: { icon: 'information', color: '#2563EB' },
};

/** In-app banner that slides down from the top of the screen. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<(ToastOptions & { key: number }) | null>(null);
  const [anim] = useState(() => new Animated.Value(0));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setToast(null);
    });
  }, [anim]);

  const show = useCallback(
    (t: ToastOptions) => {
      if (timer.current) clearTimeout(timer.current);
      setToast({ ...t, key: Date.now() });
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, speed: 14, bounciness: 6 }).start();
      AccessibilityInfo.announceForAccessibility([t.title, t.message].filter(Boolean).join('. '));
      timer.current = setTimeout(hide, t.duration ?? (t.kind === 'error' ? 5000 : 3500));
    },
    [anim, hide],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const value = useMemo(() => ({ show, hide }), [show, hide]);
  const kind = KIND[toast?.kind ?? 'info'];

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.wrap,
            {
              top: insets.top + 8,
              opacity: anim,
              transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-120, 0] }) }],
            },
          ]}
        >
          <Pressable
            key={toast.key}
            onPress={hide}
            accessibilityRole="alert"
            accessibilityHint="Tap to dismiss"
            style={[
              styles.card,
              {
                backgroundColor: scheme === 'dark' ? colors.surfaceAlt : colors.surface,
                borderColor: colors.border,
                borderLeftColor: kind.color,
              },
            ]}
          >
            <View style={[styles.iconWrap, { backgroundColor: kind.color }]}>
              <MaterialCommunityIcons name={kind.icon} size={20} color="#fff" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
                {toast.title}
              </Text>
              {toast.message ? (
                <Text style={[styles.message, { color: colors.textMuted }]} numberOfLines={4}>
                  {toast.message}
                </Text>
              ) : null}
            </View>
            <MaterialCommunityIcons name="close" size={18} color={colors.textMuted} />
          </Pressable>
        </Animated.View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 1000, elevation: 1000 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderLeftWidth: 5,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  iconWrap: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '800' },
  message: { fontSize: 13, lineHeight: 18 },
});
