/**
 * frameAnalysisHistory.js
 * AsyncStorage helpers for persisting frame analysis results per hive.
 * Key format: "frameAnalysis:{rucheId}"
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_PREFIX = 'frameAnalysis:';

/**
 * Save a new analysis result for a given hive.
 * Appends to the hive's history array and trims to the last 50 entries.
 */
export async function saveAnalysis(rucheId, result) {
  if (!rucheId) return;
  const key = STORAGE_PREFIX + rucheId;
  try {
    const raw = await AsyncStorage.getItem(key);
    const history = raw ? JSON.parse(raw) : [];
    history.push({ ...result, saved_at: new Date().toISOString() });
    // Keep last 50 analyses
    const trimmed = history.slice(-50);
    await AsyncStorage.setItem(key, JSON.stringify(trimmed));
  } catch (e) {
    console.warn('[FrameHistory] saveAnalysis error:', e.message);
  }
}

/**
 * Retrieve the full analysis history for a hive.
 * Returns an array ordered oldest → newest.
 */
export async function getHistory(rucheId) {
  if (!rucheId) return [];
  const key = STORAGE_PREFIX + rucheId;
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.warn('[FrameHistory] getHistory error:', e.message);
    return [];
  }
}

/**
 * Detect stagnation: brood% has not increased between the last inspection
 * and the current one.
 * Returns true if brood% dropped or stayed flat across the previous 2+ inspections.
 */
export async function detectStagnation(rucheId, currentBroodPercent) {
  const history = await getHistory(rucheId);
  if (history.length < 2) return false;
  const prev = history[history.length - 1];
  const prevBrood = prev?.percentages_of_visible_cells?.brood_total ?? null;
  if (prevBrood === null) return false;
  // Stagnant if current brood% is ≤ previous (no growth)
  return currentBroodPercent <= prevBrood;
}
