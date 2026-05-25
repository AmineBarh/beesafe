import React from 'react';
import { View, Platform } from 'react-native';

/**
 * ViewTransition Component
 * 
 * On Web: If supported, it wraps the content to be picked up by the View Transition API.
 * On Native: It acts as an anchor for React Navigation's Shared Element transitions 
 * (requires 'sharedTransitionTag' on children or this container in Reanimated).
 * 
 * @param {string} id - The unique transition ID (shared between pages)
 * @param {string} type - The transition type (nav-forward, etc.)
 */
export default function ViewTransition({ id, type, children, style }) {
  // Web-specific View Transition ID (view-transition-name)
  const webStyle = Platform.OS === 'web' && id ? {
    viewTransitionName: id,
    contain: 'layout'
  } : {};

  return (
    <View 
      style={[style, webStyle]}
      // For Native Shared Element transitions (Native Stack + Reanimated)
      // Note: This requires the child to actually use the tag if using Reanimated natively.
      nativeID={id}
    >
      {children}
    </View>
  );
}
