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
  brandTertiary: '#7A8B80',  // muted sage — low-emphasis icons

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

  // ── Voice UI (inspection modal) — amber shades kept as tokens so we don't
  // sprinkle raw hex across the modal. Values match the original per-shade
  // hardcoded hexes 1:1 to preserve exact appearance.
  brandHoneySoft: '#FEF3C7',   // amber-100 — light CTA background
  brandHoneySoft2: '#FFF7E6',  // even lighter voice CTA background
  brandHoneySoft3: '#FDE68A',  // amber-200 — listening bar background
  brandHoney: '#F59E0B',       // amber-500 — borders / shadows
  brandHoney2: '#FCD34D',      // amber-300 — border on voice CTA
  brandHoneyDeep: '#92400E',   // amber-800 — icon / text
  brandHoneyDeep2: '#78350F',  // amber-900 — deepest label text
  brandHoneyDeep3: '#B45309',  // amber-700 — hint text
  brandForestSoft: '#E0F2FE',  // sky-100 — web banner background
  brandForestSoft2: '#BAE6FD', // sky-200 — web banner border
  brandForestDeep: '#0369A1',  // sky-800 — web banner text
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
