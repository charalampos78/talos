import { useEffect, useRef, useState, type ComponentType, type RefAttributes } from 'react';
import { BackHandler, Linking, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewNavigation, type WebViewProps } from 'react-native-webview';

// react-native-webview types WebView<P = undefined> as Component<Props & P>; under TypeScript 6
// `Props & undefined` collapses to never, so give JSX a correctly typed alias.
type WebViewRef = WebView<{}>;
const Web = WebView as unknown as ComponentType<WebViewProps & RefAttributes<WebViewRef>>;
import { appUrl, fetchApp, isTalosUrl, type TalosApp } from '../../lib/talos';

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

  useEffect(() => { if (!url) fetchApp(slug).then(setApp).catch(() => {}); }, [slug, url]);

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
        <Text style={s.barTitle} numberOfLines={1}>{app ? `${app.icon ?? ''} ${app.name}`.trim() : slug}</Text>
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
  screen: { flex: 1, backgroundColor: '#fff' },
  bar: { height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#ddd' },
  barBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  barIcon: { fontSize: 20, color: '#111' },
  barTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '600', color: '#111' },
  progress: { height: 2, backgroundColor: '#2f6fed' },
  web: { flex: 1 },
  failed: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  failedTitle: { fontSize: 18, fontWeight: '700', color: '#111' },
  failedText: { fontSize: 14, color: '#666', marginTop: 6, textAlign: 'center' },
  retry: { marginTop: 16, backgroundColor: '#111', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999 },
  retryText: { color: '#fff', fontWeight: '700' },
});
