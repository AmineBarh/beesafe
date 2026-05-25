/**
 * BeeSafe Design System
 * Single source of truth for colors, typography, spacing, and radii.
 * All components MUST import from here - no hardcoded hex values in component files.
 */

export const Colors = {
  // Surfaces
  background: '#F9F9F8',
  surface: '#FFFFFF',
  surfaceContainer: '#EDEEED',
  surfaceContainerLow: '#F3F4F3',

  // Accents
  primary: '#00FF88',       // neon green - main brand color
  secondary: '#FF9100',     // amber - warnings
  tertiary: '#00B0FF',      // sky blue - info
  
  // Action Buttons
  btnPrimary: '#00FF88',    // CTA buttons
  btnDark: '#2d7a2d',       // Forest green secondary buttons
  
  // Brand greens
  brandForest: '#32573f',   
  brandDark: '#2A2621',     

  // Text
  onSurface: '#191C1C',
  onSurfaceVariant: '#414842',
  onPrimary: '#003320',     // Deep dark green for contrast on neon green
  onSecondary: '#FFFFFF',
  onBtnDark: '#FFFFFF',

  // Status
  success: '#34d399',
  error: '#BA1A1A',
  errorContainer: '#FFDAD6',
};

export const FontFamily = {
  display: 'DMSans_700Bold',
  body: 'DMSans_400Regular',
  bold: 'DMSans_700Bold',
};

export const Radius = {
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  full: 999,
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};
