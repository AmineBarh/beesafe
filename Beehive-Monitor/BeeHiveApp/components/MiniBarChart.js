import React from 'react';
import { View, StyleSheet } from 'react-native';

/**
 * A data-driven mini bar chart for signal metrics (RSSI, SNR).
 * 
 * @param {object} props
 * @param {number[]} props.points - Array of raw data points
 * @param {string} props.color - Hex color for the bars
 * @param {'rssi' | 'snr'} props.type - Data type for normalization
 */
export default function MiniBarChart({ points = [], color = '#9E9E9E', type = 'rssi' }) {
  // Take the latest 7 points to ensure a clean, consistent look
  const data = points.slice(-7);
  
  // If no data yet, show 5 empty placeholders
  const displayData = data.length > 0 ? data : [null, null, null, null, null];

  // Normalization logic based on typical IoT signal ranges
  const getBarHeight = (val) => {
    if (val === null) return '20%'; // Placeholder height
    
    let percent = 0;
    if (type === 'rssi') {
      // RSSI normalization (-110 dBm is poor, -40 dBm is excellent)
      const min = -110;
      const max = -40;
      percent = ((val - min) / (max - min)) * 100;
    } else {
      // SNR normalization (0 is poor, 12+ is excellent)
      const min = 0;
      const max = 12;
      percent = ((val - min) / (max - min)) * 100;
    }
    
    // Clamp between 10% and 100% for visibility
    return `${Math.max(10, Math.min(100, percent))}%`;
  };

  return (
    <View style={styles.container}>
      {displayData.map((val, idx) => (
        <View key={idx} style={styles.barSlot}>
          <View 
            style={[
              styles.barFill,
              { 
                height: getBarHeight(val),
                backgroundColor: val === null ? '#E0E0E0' : color,
                // Subtle accent for strong signals
                opacity: val !== null && val > (type === 'rssi' ? -60 : 8) ? 1 : 0.7
              }
            ]} 
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end', // Bars grow from bottom
    justifyContent: 'center',
    paddingHorizontal: 15,
    paddingBottom: 15, // Match card baseline
    gap: 6,
  },
  barSlot: {
    flex: 1,
    height: '60%', // Constraint chart to lower part of the card
    backgroundColor: 'transparent',
    justifyContent: 'flex-end',
  },
  barFill: {
    width: '100%',
    borderRadius: 6,
  },
});
