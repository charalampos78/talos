import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Michroma_400Regular } from '@expo-google-fonts/michroma';
import { IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold } from '@expo-google-fonts/ibm-plex-sans';
import { IBMPlexMono_500Medium } from '@expo-google-fonts/ibm-plex-mono';
import { colors } from '../lib/theme';

export default function RootLayout() {
  const [loaded, error] = useFonts({ Michroma_400Regular, IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexMono_500Medium });

  // Hold on the void until the fonts are in (or failed: then fall back to system fonts).
  if (!loaded && !error) return <View style={{ flex: 1, backgroundColor: colors.void }} />;

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.void } }}>
        <Stack.Screen name="index" />
        {/* Mini apps slide up like a sheet and own the whole screen. */}
        <Stack.Screen name="a/[slug]" options={{ animation: 'slide_from_bottom', gestureEnabled: false }} />
      </Stack>
    </SafeAreaProvider>
  );
}
