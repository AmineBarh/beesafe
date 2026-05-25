import { useState, useEffect } from 'react';

/**
 * Hook to calculate and auto-update a human-readable "time since" string.
 *
 * @param {number} timestamp - Unix timestamp in ms
 * @returns {string} - Formatted string like "12s", "5m", "2h"
 */
export function useTimeSince(timestamp) {
  const [label, setLabel] = useState('--');

  useEffect(() => {
    const update = () => {
      if (!timestamp) {
        setLabel('--');
        return;
      }
      const diff = Math.floor((Date.now() - timestamp) / 1000);
      
      if (diff < 60) {
        setLabel(`${diff}s`);
      } else if (diff < 3600) {
        setLabel(`${Math.floor(diff / 60)}m`);
      } else {
        setLabel(`${Math.floor(diff / 3600)}h`);
      }
    };

    update();
    const interval = setInterval(update, 5000);
    return () => clearInterval(interval);
  }, [timestamp]);

  return label;
}
