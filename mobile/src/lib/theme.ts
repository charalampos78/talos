// Design tokens mirrored from the Talos web app (public/styles.css): a dark "void" with
// violet/cyan light, holographic glass panels, spectral accents, white light as the primary action.
export const colors = {
  void: '#04050A',
  glass: 'rgba(16, 20, 40, 0.62)',
  glassHi: 'rgba(28, 34, 66, 0.72)',
  bar: 'rgba(10, 12, 26, 0.92)',
  edge: 'rgba(200, 210, 255, 0.12)',
  edgeHi: 'rgba(220, 228, 255, 0.26)',
  text: '#EEF2FF',
  dim: '#8F97B8',
  cyan: '#5CF2FF',
  violet: '#9B7BFF',
  rose: '#FF7AD0',
  live: '#48FFB0',
  danger: '#FF6B8B',
  primaryText: '#07081A',
};

export const fonts = {
  display: 'Michroma_400Regular',
  sans: 'IBMPlexSans_400Regular',
  sansMedium: 'IBMPlexSans_500Medium',
  sansSemi: 'IBMPlexSans_600SemiBold',
  mono: 'IBMPlexMono_500Medium',
};

export const radius = { xl: 28, lg: 20, md: 14, sm: 10, pill: 999 };

// The violet halo the web app puts around icons and the primary button.
export const halo = {
  shadowColor: colors.violet,
  shadowOpacity: 0.55,
  shadowRadius: 18,
  shadowOffset: { width: 0, height: 6 },
  elevation: 8,
};
