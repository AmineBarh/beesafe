import { Platform } from 'react-native';

/**
 * Transition types referenced in the user request.
 * We store them here to maintain consistency across the app.
 */
export const TransitionTypes = {
  NAV_FORWARD: 'nav-forward',
  NAV_BACK: 'nav-back',
  ADD_ITEM: 'add-item',
  REMOVE_ITEM: 'remove-item',
  FILTER_CHANGE: 'filter-change',
};

/**
 * addTransitionType polyfill.
 * On Web: Adds a class to the document element to trigger CSS View Transitions.
 * On Native: This could be used with a context to change Reanimated transition types.
 */
export const addTransitionType = (type) => {
  if (Platform.OS === 'web' && typeof document !== 'undefined' ) {
    // Clean up previous types
    Object.values(TransitionTypes).forEach(t => {
      document.documentElement.classList.remove(`transition-${t}`);
    });
    // Add new type
    document.documentElement.classList.add(`transition-${type}`);
  } else {
    // Native implementation logic (e.g. updating a Global Transition State)
    console.log(`[Transition] Native type set to: ${type}`);
  }
};
