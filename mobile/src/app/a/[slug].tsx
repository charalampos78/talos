import { useEffect, useRef, useState, type ComponentType, type RefAttributes } from 'react';
import { BackHandler, Image, Linking, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';

const MARK = require('../../../assets/mark.png');
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewNavigation, type WebViewProps } from 'react-native-webview';

// react-native-webview types WebView<P = undefined> as Component<Props & P>; under TypeScript 6
// `Props & undefined` collapses to never, so give JSX a correctly typed alias.
type WebViewRef = WebView<{}>;
const Web = WebView as unknown as ComponentType<WebViewProps & RefAttributes<WebViewRef>>;
import { appUrl, fetchApp, isTalosUrl, type TalosApp } from '../../lib/talos';
import { colors, fonts, radius } from '../../lib/theme';

// Lets a mini app tell it is running inside the Talos phone app (navigator.userAgent contains "TalosApp/").
const USER_AGENT_SUFFIX = 'TalosApp/0.1';

export default function MiniApp() {
  // url: open a specific Talos page instead of the app's home (e.g. the device check page).
  const { slug, url } = useLocalSearchParams<{ slug: string; url?: string }>();
  const startUrl = url && isTalosUrl(url) ? url : appUrl(slug);
  const web = useRef<WebViewRef>(null);
  const [app, setApp] = useState<TalosApp | null>(null);
  const [progress, setProgress] = useState(0);
  const [canGoBack, setCanGoBack] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [currentUrl, setCurrentUrl] = useState(startUrl);
  const [reloadKey, setReloadKey] = useState(0);

  // slug 'talos' = a platform page (e.g. a full-size image from the feed), not an app.
  useEffect(() => { if (slug !== 'talos') fetchApp(slug).then(setApp).catch(() => {}); }, [slug]);

  // Android back button: go back inside the app first, then close it.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack) { web.current?.goBack(); return true; }
      return false;
    });
    return () => sub.remove();
  }, [canGoBack]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const reload = () => { setFailed(null); setReloadKey((k) => k + 1); };
  const share = () => {
    Share.share(Platform.OS === 'ios' ? { url: startUrl, message: app?.name } : { message: `${app?.name ?? slug} ${startUrl}` });
  };

  // Keep Talos pages inside; send everything else (other sites, mailto:, tel:) to the phone.
  const onShouldStart = (req: WebViewNavigation & { isTopFrame?: boolean }) => {
    if (req.isTopFrame === false) return true;
    if (isTalosUrl(req.url)) return true;
    Linking.openURL(req.url).catch(() => {});
    return false;
  };

  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      <View style={s.bar}>
        <Pressable onPress={close} hitSlop={12} style={s.barBtn} accessibilityLabel="Close app">
          <Text style={s.barIcon}>✕</Text>
        </Pressable>
        <View style={s.barTitleBox}>
          <Image source={MARK} style={s.barMark} />
          <Text style={s.barTitle} numberOfLines={1}>{app?.name ?? (slug === 'talos' ? 'Talos' : slug)}</Text>
        </View>
        <Pressable onPress={reload} hitSlop={12} style={s.barBtn} accessibilityLabel="Reload">
          <Text style={s.barIcon}>↻</Text>
        </Pressable>
        <Pressable onPress={share} hitSlop={12} style={s.barBtn} accessibilityLabel="Share">
          <Text style={s.barIcon}>⇪</Text>
        </Pressable>
      </View>
      {progress < 1 && <View style={[s.progress, { width: `${Math.max(progress, 0.05) * 100}%` }]} />}

      {failed ? (
        <View style={s.failed}>
          <Text style={s.failedTitle}>Couldn't open {app?.name ?? slug}</Text>
          <Text style={s.failedText}>{failed}</Text>
          <Pressable onPress={reload} style={s.retry}><Text style={s.retryText}>Try again</Text></Pressable>
        </View>
      ) : (
        <Web
          key={reloadKey}
          ref={web}
          source={{ uri: reloadKey ? currentUrl : startUrl }}
          style={s.web}
          applicationNameForUserAgent={USER_AGENT_SUFFIX}
          onShouldStartLoadWithRequest={onShouldStart}
          onOpenWindow={(e) => {
            const target = e.nativeEvent.targetUrl;
            if (isTalosUrl(target)) web.current?.injectJavaScript(`location.href=${JSON.stringify(target)};true;`);
            else Linking.openURL(target).catch(() => {});
          }}
          onNavigationStateChange={(n) => { setCanGoBack(n.canGoBack); if (isTalosUrl(n.url)) setCurrentUrl(n.url); }}
          onLoadProgress={(e) => setProgress(e.nativeEvent.progress)}
          onError={(e) => setFailed(e.nativeEvent.description || 'Network error')}
          // The OS can kill a backgrounded web view to save memory; bring it back instead of showing a blank page.
          onContentProcessDidTerminate={() => web.current?.reload()}
          onRenderProcessGone={() => setReloadKey((k) => k + 1)}
          // Sign-ins (SwimAi accounts, Talos login) persist between launches.
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          domStorageEnabled
          // Camera, microphone and location: the phone asks per app (per subdomain), like a browser.
          mediaCapturePermissionGrantType="prompt"
          geolocationEnabled
          // Video: in-page playback, the in-app recorder's live preview, and full screen.
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo
          // Mini apps handle their own swipes and pull-to-refresh (SwimAi does both).
          allowsBackForwardNavigationGestures={false}
          pullToRefreshEnabled={false}
          setSupportMultipleWindows
          allowsLinkPreview={false}
          textZoom={100}
          webviewDebuggingEnabled={__DEV__}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.void },
  bar: { height: 48, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, marginHorizontal: 8, marginBottom: 6, borderRadius: radius.pill, backgroundColor: colors.bar, borderWidth: 1, borderColor: colors.edge },
  barBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  barIcon: { fontSize: 19, color: colors.text },
  barTitleBox: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  barMark: { width: 20, height: 20 },
  barTitle: { flexShrink: 1, fontFamily: fonts.display, fontSize: 13, letterSpacing: 0.6, color: colors.text },
  progress: { height: 2, marginHorizontal: 24, borderRadius: 1, backgroundColor: colors.violet, shadowColor: colors.cyan, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } },
  web: { flex: 1, backgroundColor: colors.void },
  failed: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  failedTitle: { fontFamily: fonts.display, fontSize: 17, color: colors.text, textAlign: 'center' },
  failedText: { fontFamily: fonts.sans, fontSize: 14, color: colors.dim, marginTop: 8, textAlign: 'center' },
  retry: { marginTop: 20, backgroundColor: '#F4F6FF', paddingHorizontal: 24, paddingVertical: 12, borderRadius: radius.pill, shadowColor: colors.violet, shadowOpacity: 0.55, shadowRadius: 18, shadowOffset: { width: 0, height: 6 } },
  retryText: { fontFamily: fonts.sansSemi, color: colors.primaryText },
});
