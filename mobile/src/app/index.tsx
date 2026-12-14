import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FEATURED_SLUGS, PLATFORM_URL, fetchApps, type TalosApp } from '../lib/talos';

export default function Home() {
  const [apps, setApps] = useState<TalosApp[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setApps(await fetchApps());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const onRefresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };
  const open = (slug: string) => router.push({ pathname: '/a/[slug]', params: { slug } });

  const featured = (apps ?? []).filter((a) => FEATURED_SLUGS.includes(a.slug));
  const rest = (apps ?? []).filter((a) => !FEATURED_SLUGS.includes(a.slug));

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <FlatList
        data={rest}
        keyExtractor={(a) => a.slug}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={s.list}
        ListHeaderComponent={
          <View>
            <Text style={s.title}>Talos</Text>
            <Text style={s.subtitle}>Apps built with Claude</Text>
            {featured.map((a) => (
              <Pressable key={a.slug} onPress={() => open(a.slug)} style={({ pressed }) => [s.featured, pressed && s.pressed]}>
                <AppIcon app={a} size={64} />
                <View style={s.featuredText}>
                  <Text style={s.featuredName}>{a.name}</Text>
                  <Text style={s.featuredTagline} numberOfLines={2}>{a.tagline}</Text>
                </View>
                <Text style={s.openBtn}>Open</Text>
              </Pressable>
            ))}
            {!apps && !error && <ActivityIndicator style={{ marginTop: 40 }} />}
            {error && (
              <Pressable onPress={load} style={s.error}>
                <Text style={s.errorText}>Couldn't reach Talos: {error}</Text>
                <Text style={s.errorRetry}>Tap to retry</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => router.push({ pathname: '/a/[slug]', params: { slug: 'device-check', url: `${PLATFORM_URL}/device-check.html` } })}
              style={({ pressed }) => [s.check, pressed && s.pressed]}>
              <Text style={s.checkText}>Device check: camera, GPS, recording</Text>
            </Pressable>
            {rest.length > 0 && <Text style={s.section}>All apps</Text>}
          </View>
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => open(item.slug)} style={({ pressed }) => [s.row, pressed && s.pressed]}>
            <AppIcon app={item} size={44} />
            <View style={s.rowText}>
              <Text style={s.rowName}>{item.name}</Text>
              {!!item.tagline && <Text style={s.rowTagline} numberOfLines={1}>{item.tagline}</Text>}
            </View>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

function AppIcon({ app, size }: { app: TalosApp; size: number }) {
  const box = { width: size, height: size, borderRadius: size * 0.22 };
  if (app.icon_url) return <Image source={{ uri: app.icon_url }} style={[s.icon, box]} />;
  return (
    <View style={[s.icon, box]}>
      <Text style={{ fontSize: size * 0.55 }}>{app.icon || '✦'}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f6f6f4' },
  list: { padding: 20, paddingBottom: 48 },
  title: { fontSize: 34, fontWeight: '800', color: '#111' },
  subtitle: { fontSize: 15, color: '#666', marginTop: 2, marginBottom: 20 },
  featured: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 18, padding: 16, marginBottom: 12, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  featuredText: { flex: 1, marginHorizontal: 14 },
  featuredName: { fontSize: 20, fontWeight: '700', color: '#111' },
  featuredTagline: { fontSize: 14, color: '#555', marginTop: 3 },
  openBtn: { backgroundColor: '#111', color: '#fff', fontWeight: '700', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, overflow: 'hidden' },
  section: { fontSize: 13, fontWeight: '700', color: '#888', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 20, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  rowText: { flex: 1, marginLeft: 12 },
  rowName: { fontSize: 16, fontWeight: '600', color: '#111' },
  rowTagline: { fontSize: 13, color: '#777', marginTop: 1 },
  icon: { backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: '#ddd' },
  check: { borderWidth: 1, borderColor: '#ddd', borderStyle: 'dashed', borderRadius: 12, padding: 12, alignItems: 'center', marginTop: 4 },
  checkText: { color: '#555', fontWeight: '600' },
  pressed: { opacity: 0.6 },
  error: { backgroundColor: '#fff1f0', borderRadius: 12, padding: 14, marginTop: 12 },
  errorText: { color: '#a3261b' },
  errorRetry: { color: '#a3261b', fontWeight: '700', marginTop: 4 },
});
