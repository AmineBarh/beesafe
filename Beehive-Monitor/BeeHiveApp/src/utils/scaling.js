import { Dimensions } from 'react-native';

const { width: SCREEN_W } = Dimensions.get('window');

// Base design width (iPad/Tablet landscape reference)
const BASE_WIDTH = 1024;

/**
 * Scale a size based on the screen width relative to 1024px.
 * This ensures the UI looks consistent on tablets.
 */
export const s = (size) => {
    // Fallback for extreme cases or web
    if (!size) return 0;
    return Math.round(size * (SCREEN_W / BASE_WIDTH));
};

export const { width, height } = Dimensions.get('window');
