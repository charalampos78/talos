import { useEffect, useRef, useState, type ComponentType, type RefAttributes } from 'react';
import { BackHandler, Linking, Platform, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewNavigation, type WebViewProps } from 'react-native-webview';
import { PLATFORM_URL, classify } from '../lib/talos';
import { colors } from '../lib/theme';

// Same typing workaround as the app screen: WebView<undefined> props collapse to never under TypeScript 6.
type WebViewRef = WebView<{}>;
const Web = WebView as unknown as ComponentType<WebViewProps & RefAttributes<WebViewRef>>;

// The home screen IS the Talos web app (feed, explore, profiles, sign-in), so it always looks and
// behaves exactly like talos.buzee.net. Talos apps it links to open full screen in the app view.
export default function Home() {
  const web = useRef<WebViewRef>(null);
  const [canGoBack, setCanGoBack] = useState(false);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack) { web.current?.goBack(); return true; }
      return false;
    });
    return () => sub.remove();
  }, [canGoBack]);

  const route = (url: string): boolean => {
    const t = classify(url);
    if (t.kind === 'platform') return true;
    if (t.kind === 'app') router.push({ pathname: '/a/[slug]', params: { slug: t.slug, url } });
    else Linking.openURL(url).catch(() => {});
    return false;
  };

  const onShouldStart = (req: WebViewNavigation & { isTopFrame?: boolean }) => (req.isTopFrame === false ? true : route(req.url));

  const view = (
    <Web
      ref={web}
      source={{ uri: `${PLATFORM_URL}/` }}
      style={s.web}
      containerStyle={s.web}
      applicationNameForUserAgent="TalosApp/0.1"
      onShouldStartLoadWithRequest={onShouldStart}
      onOpenWindow={(e) => {
        // target="_blank" links ("Open app ↗", post images): apps open full screen, platform pages
        // (e.g. a full-size image) in the app view too, other sites in the browser.
        const url = e.nativeEvent.targetUrl;
        const t = classify(url);
        if (t.kind === 'app') router.push({ pathname: '/a/[slug]', params: { slug: t.slug, url } });
        else if (t.kind === 'platform') router.push({ pathname: '/a/[slug]', params: { slug: 'talos', url } });
        else Linking.openURL(url).catch(() => {});
      }}
      onNavigationStateChange={(n) => setCanGoBack(n.canGoBack)}
      onContentProcessDidTerminate={() => web.current?.reload()}
      onRenderProcessGone={() => web.current?.reload()}
      sharedCookiesEnabled
      thirdPartyCookiesEnabled
      domStorageEnabled
      allowsInlineMediaPlayback
      allowsFullscreenVideo
      mediaCapturePermissionGrantType="prompt"
      setSupportMultipleWindows
      pullToRefreshEnabled
      allowsBackForwardNavigationGestures
      allowsLinkPreview={false}
      // Same fling and glide as Safari (the WebView otherwise stops scrolling too quickly).
      decelerationRate="normal"
      textZoom={100}
      // iOS: draw edge to edge; the web app pads itself with env(safe-area-inset-*).
      contentInsetAdjustmentBehavior="never"
      automaticallyAdjustContentInsets={false}
      overScrollMode="never"
      webviewDebuggingEnabled={__DEV__}
    />
  );

  // Android's web view doesn't report safe-area insets to CSS, so pad natively there.
  return Platform.OS === 'android'
    ? <SafeAreaView style={s.screen} edges={['top', 'bottom']}>{view}</SafeAreaView>
    : <View style={s.screen}>{view}</View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.void },
  web: { flex: 1, backgroundColor: colors.void },
});
