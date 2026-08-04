/**
 * ScreenHeader — one header layout used by every top-level screen so the app
 * reads as a single system. Three slots:
 *   left    : <BeeSafe wordmark />  OR  <Back button + label />
 *   title   : optional page title text (shown on deeper screens)
 *   actions : array of buttons rendered in a horizontal cluster on the right.
 *
 * Actions accept a lightweight descriptor so callers don't have to restyle:
 *   { kind: 'icon',    icon: 'swap-horizontal', onPress, tint? }
 *   { kind: 'chip',    icon: 'people-outline', label: 'Apiculteurs', onPress }
 *   { kind: 'cta',     icon: 'plus', label: 'Nouveau rucher', onPress }
 *   { kind: 'badge',   icon: 'box',  label: '2 ruches' }        // display-only
 *   { kind: 'custom',  render: () => <MyComponent /> }
 *
 * Every button is 44 tall, pill-shaped, and pulled from Colors.* — the three
 * screens now share exactly the same button vocabulary.
 */
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { Ionicons, Feather } from '@expo/vector-icons';
import { Colors, FontFamily, Radius, Spacing } from '../src/theme';
import { s } from '../src/utils/scaling';

const BTN_HEIGHT = s(44);

function Icon({ name, size, color }) {
  // Prefer Ionicons if the name looks Ionic (contains a dash or ends in
  // -outline), otherwise fall back to Feather. Both icon sets are already used
  // across the app.
  const isIonic = /-outline$|-sharp$|^ios-|^md-|chevron|swap|log-out|checkmark/i.test(name);
  const Comp = isIonic ? Ionicons : Feather;
  return <Comp name={name} size={size} color={color} />;
}

function renderAction(action, index) {
  if (!action) return null;
  const { kind, onPress, icon, label, tint } = action;

  if (kind === 'custom') return <View key={index}>{action.render()}</View>;

  if (kind === 'icon') {
    return (
      <TouchableOpacity
        key={index}
        style={styles.iconBtn}
        activeOpacity={0.8}
        onPress={onPress}
        accessibilityLabel={label || action.a11y}
      >
        <Icon name={icon} size={20} color={tint || Colors.onSurface} />
      </TouchableOpacity>
    );
  }

  if (kind === 'chip') {
    return (
      <TouchableOpacity
        key={index}
        style={styles.chipBtn}
        activeOpacity={0.8}
        onPress={onPress}
      >
        {icon ? <Icon name={icon} size={18} color={Colors.primary} /> : null}
        <Text style={styles.chipText}>{label}</Text>
      </TouchableOpacity>
    );
  }

  if (kind === 'badge') {
    return (
      <View key={index} style={styles.badge}>
        {icon ? <Icon name={icon} size={16} color="#ffffff" /> : null}
        <Text style={styles.badgeText}>{label}</Text>
      </View>
    );
  }

  // Default: primary CTA
  return (
    <TouchableOpacity
      key={index}
      style={styles.ctaBtn}
      activeOpacity={0.85}
      onPress={onPress}
    >
      {icon ? <Icon name={icon} size={18} color={Colors.onPrimary} /> : null}
      <Text style={styles.ctaText}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function ScreenHeader({ left, title, actions = [] }) {
  return (
    <View style={styles.root}>
      <View style={styles.leftSlot}>{left}</View>

      {title ? (
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
      ) : (
        <View style={{ flex: 1 }} />
      )}

      <View style={styles.actions}>
        {actions.filter(Boolean).map(renderAction)}
      </View>
    </View>
  );
}

// ── Reusable pieces callers pass into the `left` slot ────────────────────────

export function Wordmark({ text = 'BeeSafe' }) {
  return <Text style={styles.wordmark}>{text}</Text>;
}

export function BackNav({ label, onPress }) {
  return (
    <TouchableOpacity style={styles.backNav} activeOpacity={0.7} onPress={onPress}>
      <Feather name="chevron-left" size={22} color={Colors.onSurface} />
      {label ? <Text style={styles.backLabel} numberOfLines={1}>{label}</Text> : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(Spacing.md),
    paddingVertical: s(Spacing.sm),
    backgroundColor: Colors.surface,
    minHeight: s(64),
  },
  leftSlot: {
    flexShrink: 0,
  },
  title: {
    flex: 1,
    marginHorizontal: s(Spacing.md),
    fontFamily: FontFamily.bold,
    fontSize: s(18),
    color: Colors.onSurface,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(Spacing.sm),
    flexShrink: 0,
  },

  // Left-slot variants
  wordmark: {
    fontFamily: FontFamily.bold,
    fontSize: s(22),
    color: Colors.primary,
    letterSpacing: 0.3,
  },
  backNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    minHeight: BTN_HEIGHT,
    paddingRight: s(6),
  },
  backLabel: {
    fontFamily: FontFamily.bold,
    fontSize: s(15),
    color: Colors.onSurface,
    maxWidth: s(140),
  },

  // Action variants — all 44 tall so they line up
  iconBtn: {
    width: BTN_HEIGHT,
    height: BTN_HEIGHT,
    borderRadius: BTN_HEIGHT / 2,
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.surfaceContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    height: BTN_HEIGHT,
    paddingHorizontal: s(Spacing.md),
    borderRadius: BTN_HEIGHT / 2,
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.primary,
  },
  chipText: {
    fontFamily: FontFamily.bold,
    fontSize: s(15),
    color: Colors.primary,
    letterSpacing: 0.2,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    height: BTN_HEIGHT,
    paddingHorizontal: s(Spacing.md),
    borderRadius: BTN_HEIGHT / 2,
    backgroundColor: Colors.primary,
  },
  badgeText: {
    fontFamily: FontFamily.bold,
    fontSize: s(14),
    color: '#ffffff',
  },
  ctaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    height: BTN_HEIGHT,
    paddingHorizontal: s(Spacing.md),
    borderRadius: BTN_HEIGHT / 2,
    backgroundColor: Colors.primary,
  },
  ctaText: {
    fontFamily: FontFamily.bold,
    fontSize: s(15),
    color: Colors.onPrimary,
    letterSpacing: 0.2,
  },
});
