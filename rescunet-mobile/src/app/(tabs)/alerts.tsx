import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { MAP_ROUTE } from '@/lib/routes';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Chip } from '@/components/ui';
import { useApp } from '@/context/AppContext';
import { CATEGORIES, SEVERITIES, categoryOf, severityOf } from '@/lib/categories';
import { distanceKm, formatDistance, pinLatLng, timeAgo } from '@/lib/geo';
import type { Incident } from '@/lib/types';
import { useTheme } from '@/theme/ThemeContext';

type Sort = 'recent' | 'distance';

export default function AlertsScreen() {
  const { colors } = useTheme();
  const { pins, loading, error, refresh, userLocation, focusPin, lastUpdated } = useApp();
  const [category, setCategory] = useState<string | null>(null);
  const [severity, setSeverity] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>('recent');

  const rows = useMemo(() => {
    const list = pins
      .filter((p) => p.status !== 'resolved')
      .filter((p) => !category || p.category === category)
      .filter((p) => !severity || p.severity === severity)
      .map((p) => {
        const c = pinLatLng(p);
        return { pin: p, km: c && userLocation ? distanceKm(userLocation, c) : null };
      });
    if (sort === 'distance' && userLocation) {
      list.sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
    } else {
      list.sort((a, b) => new Date(b.pin.createdAt).getTime() - new Date(a.pin.createdAt).getTime());
    }
    return list;
  }, [pins, category, severity, sort, userLocation]);

  const open = (pin: Incident) => {
    focusPin(pin.id);
    router.navigate(MAP_ROUTE);
  };

  const header = (
    <View style={{ gap: 10, paddingBottom: 8 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        <Chip label="All types" selected={!category} onPress={() => setCategory(null)} />
        {CATEGORIES.map((c) => (
          <Chip key={c.value} label={c.label} mdiIcon={c.icon} color={c.color} selected={category === c.value} onPress={() => setCategory(category === c.value ? null : c.value)} />
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {SEVERITIES.map((s) => (
          <Chip
            key={s.value}
            label={`${s.emoji} ${s.label}`}
            color={s.color}
            selected={severity === s.value}
            onPress={() => setSeverity(severity === s.value ? null : s.value)}
          />
        ))}
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Chip label="Recent" icon="time" selected={sort === 'recent'} onPress={() => setSort('recent')} />
        <Chip
          label={userLocation ? 'Nearest' : 'Nearest (no GPS)'}
          icon="navigate"
          selected={sort === 'distance'}
          onPress={() => userLocation && setSort('distance')}
        />
      </ScrollView>
      <Text style={[styles.meta, { color: error ? colors.danger : colors.textMuted }]}>
        {error ?? `${rows.length} active · ${lastUpdated ? `updated ${timeAgo(lastUpdated.toISOString())}` : 'loading…'}`}
      </Text>
    </View>
  );

  return (
    <FlatList
      data={rows}
      keyExtractor={(r) => r.pin.id}
      contentContainerStyle={styles.list}
      ListHeaderComponent={header}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
      ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
      ListEmptyComponent={
        !loading ? (
          <View style={styles.empty}>
            <Ionicons name="shield-checkmark-outline" size={48} color={colors.textMuted} />
            <Text style={{ color: colors.textMuted, textAlign: 'center' }}>No active incidents match these filters.</Text>
          </View>
        ) : undefined
      }
      renderItem={({ item: { pin, km } }) => {
        const sev = severityOf(pin.severity);
        const cat = categoryOf(pin.category);
        return (
          <Pressable
            onPress={() => open(pin)}
            style={({ pressed }) => [
              styles.row,
              { backgroundColor: colors.surface, borderColor: colors.border, borderLeftColor: sev.color, opacity: pressed ? 0.8 : 1 },
            ]}
            accessibilityRole="button"
            accessibilityHint="Shows this incident on the map"
          >
            <View style={[styles.icon, { backgroundColor: cat.color }]}>
              <MaterialCommunityIcons name={cat.icon} size={22} color="#fff" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                {pin.title}
              </Text>
              <Text style={[styles.meta, { color: colors.textMuted }]} numberOfLines={1}>
                {sev.label} · {cat.label} · {timeAgo(pin.createdAt)}
              </Text>
              {pin.status === 'pending_confirmation' ? (
                <Text style={[styles.meta, { color: colors.warning, fontWeight: '800' }]} numberOfLines={1}>
                  ⏳ Awaiting requester confirmation
                </Text>
              ) : pin.helpers.length ? (
                <Text style={[styles.meta, { color: colors.success, fontWeight: '700' }]} numberOfLines={1}>
                  {pin.helpers.length} offered help
                </Text>
              ) : null}
              {pin.address ? (
                <Text style={[styles.meta, { color: colors.textMuted }]} numberOfLines={1}>
                  {pin.address}
                </Text>
              ) : null}
            </View>
            {km != null ? <Text style={[styles.dist, { color: colors.text }]}>{formatDistance(km)}</Text> : null}
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, paddingBottom: 40 },
  chips: { gap: 8, paddingRight: 16, alignItems: 'center' },
  divider: { width: 1, height: 24, marginHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderLeftWidth: 5 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 15, fontWeight: '800' },
  meta: { fontSize: 12 },
  dist: { fontWeight: '800', fontSize: 13 },
  empty: { alignItems: 'center', gap: 12, paddingTop: 60 },
});
