import React, { useState } from 'react';
import Svg, { Path } from 'react-native-svg';
import { View } from 'react-native';

/**
 * Enhanced Sparkline with area fill and dynamic onLayout sizing.
 */
export default function Sparkline({ points = [], color = '#ccc' }) {
  const [size, setSize] = useState({ width: 0, height: 0 });

  const onLayout = (e) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ width, height });
  };

  const { width: W, height: H } = size;

  const renderPath = () => {
    if (!W || !H) return null;

    if (!points || points.length < 2) {
      // Placeholder animated-like curve
      const mid = H / 2;
      return (
        <Path
          d={`M0,${mid} Q${W / 4},${mid - 4} ${W / 2},${mid} T${W},${mid}`}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          opacity={0.3}
        />
      );
    }

    const min = Math.min(...points);
    const max = Math.max(...points);
    const range = max - min || 1;
    const PAD = 6;

    const coords = points.map((v, i) => ({
      x: (i / (points.length - 1)) * W,
      y: (H - PAD) - ((v - min) / range) * (H - PAD * 2),
    }));

    // Build smooth cubic Bezier line path
    const linePath = coords.reduce((acc, p, i) => {
      if (i === 0) return `M${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      const prev = coords[i - 1];
      const cpX = (prev.x + p.x) / 2;
      return `${acc} C${cpX.toFixed(1)},${prev.y.toFixed(1)} ${cpX.toFixed(1)},${p.y.toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }, '');

    // Build filled area path: line path + close to bottom
    const fillPath = `${linePath} L${W.toFixed(1)},${H.toFixed(1)} L0,${H.toFixed(1)} Z`;

    return (
      <>
        {/* Filled area under curve */}
        <Path
          d={fillPath}
          fill={color}
          opacity={0.25}
          stroke="none"
        />
        {/* Curve line */}
        <Path
          d={linePath}
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    );
  };

  return (
    <View style={{ flex: 1, width: '100%' }} onLayout={onLayout}>
      {W > 0 && H > 0 && (
        <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
          {renderPath()}
        </Svg>
      )}
    </View>
  );
}
