import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Image, ImageBackground, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FEATURED_SLUGS, PLATFORM_URL, fetchApps, type TalosApp } from '../lib/talos';
import { colors, fonts, halo, radius } from '../lib/theme';

const SKY = require('../../assets/sky.png');
const MARK = require('../../assets/mark.png');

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
    <ImageBackground source={SKY} style={s.screen} resizeMode="cover">
      <SafeAreaView style={s.screen} edges={['top']}>
        <FlatList
          data={rest}
          keyExtractor={(a) => a.slug}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.violet} colors={[colors.violet]} />}
          contentContainerStyle={s.list}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          ListHeaderComponent={
            <View>
              <View style={s.brand}>
                <Image source={MARK} style={s.mark} />
                <Text style={s.brandText}>TALOS</Text>
              </View>
              <Text style={s.subtitle}>Ship what your AI builds</Text>

              {featured.map((a) => (
                <Pressable key={a.slug} onPress={() => open(a.slug)} style={({ pressed }) => [s.featured, pressed && s.pressed]}>
                  <View style={s.row}>
                    <AppIcon app={a} size={64} />
                    <View style={s.titleBox}>
                      <Text style={s.featuredName}>{a.name}</Text>
                      <Text style={s.by}>by @{a.owner?.username}</Text>
                    </View>
                  </View>
                  {!!a.tagline && <Text style={s.featuredTagline}>{a.tagline}</Text>}
                  <View style={s.primary}><Text style={s.primaryText}>Open {a.name}</Text></View>
                </Pressable>
              ))}

              {!apps && !error && <ActivityIndicator style={{ marginTop: 40 }} color={colors.violet} />}
              {error && (
                <Pressable onPress={load} style={s.error}>
                  <Text style={s.errorText}>Couldn't reach Talos: {error}</Text>
                  <Text style={s.errorRetry}>Tap to retry</Text>
                </Pressable>
              )}

              <Pressable
                onPress={() => router.push({ pathname: '/a/[slug]', params: { slug: 'device-check', url: `${PLATFORM_URL}/device-check.html` } })}
                style={({ pressed }) => [s.check, pressed && s.pressed]}>
                <Text style={s.checkText}>Device check · camera, GPS, recording</Text>
              </Pressable>

              {rest.length > 0 && <Text style={s.section}>ALL APPS</Text>}
            </View>
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => open(item.slug)} style={({ pressed }) => [s.card, pressed && s.pressed]}>
              <AppIcon app={item} size={48} />
              <View style={s.titleBox}>
                <Text style={s.cardName} numberOfLines={1}>{item.name}</Text>
                {!!item.tagline && <Text style={s.cardTagline} numberOfLines={2}>{item.tagline}</Text>}
              </View>
            </Pressable>
          )}
        />
      </SafeAreaView>
    </ImageBackground>
  );
}

function AppIcon({ app, size }: { app: TalosApp; size: number }) {
  const box = { width: size, height: size, borderRadius: size * 0.31 };
  return (
    <View style={[s.icon, box]}>
      {app.icon_url
        ? <Image source={{ uri: app.icon_url }} style={[box, { borderWidth: 0 }]} />
        : <Text style={{ fontSize: size * 0.5 }}>{app.icon || '✦'}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.void },
  list: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 56 },
  row: { flexDirection: 'row', alignItems: 'center' },
  pressed: { opacity: 0.7, transform: [{ scale: 0.985 }] },

  brand: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 10, paddingVertical: 8, paddingLeft: 10, paddingRight: 18, borderRadius: radius.pill, backgroundColor: colors.bar, borderWidth: 1, borderColor: colors.edge },
  mark: { width: 28, height: 28 },
  brandText: { fontFamily: fonts.display, fontSize: 15, letterSpacing: 3, color: colors.text },
  subtitle: { fontFamily: fonts.display, fontSize: 22, lineHeight: 28, color: colors.text, marginTop: 22, marginBottom: 20 },

  featured: { backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.edgeHi, borderRadius: radius.xl, padding: 20, marginBottom: 14 },
  titleBox: { flex: 1, marginLeft: 14 },
  featuredName: { fontFamily: fonts.display, fontSize: 18, color: colors.text },
  by: { fontFamily: fonts.sans, fontSize: 13, color: colors.dim, marginTop: 4 },
  featuredTagline: { fontFamily: fonts.sans, fontSize: 15, lineHeight: 22, color: colors.dim, marginTop: 14 },
  primary: { ...halo, marginTop: 18, alignSelf: 'stretch', alignItems: 'center', paddingVertical: 13, borderRadius: radius.pill, backgroundColor: '#F4F6FF' },
  primaryText: { fontFamily: fonts.sansSemi, fontSize: 15, color: colors.primaryText },

  icon: { ...halo, shadowOpacity: 0.45, backgroundColor: 'rgba(14, 16, 34, 0.95)', borderWidth: 1, borderColor: colors.edgeHi, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },

  check: { borderWidth: 1, borderColor: colors.edgeHi, borderStyle: 'dashed', borderRadius: radius.lg, padding: 14, alignItems: 'center', backgroundColor: 'rgba(4, 5, 14, 0.4)' },
  checkText: { fontFamily: fonts.sansMedium, fontSize: 14, color: colors.dim },
  section: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.6, color: colors.dim, marginTop: 28, marginBottom: 12 },

  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.edge, borderRadius: radius.lg, padding: 14 },
  cardName: { fontFamily: fonts.display, fontSize: 14, color: colors.text },
  cardTagline: { fontFamily: fonts.sans, fontSize: 13, lineHeight: 18, color: colors.dim, marginTop: 4 },

  error: { backgroundColor: 'rgba(255, 107, 139, 0.1)', borderWidth: 1, borderColor: 'rgba(255, 107, 139, 0.35)', borderRadius: radius.md, padding: 14, marginBottom: 14 },
  errorText: { fontFamily: fonts.sans, color: colors.danger },
  errorRetry: { fontFamily: fonts.sansSemi, color: colors.danger, marginTop: 4 },
});
