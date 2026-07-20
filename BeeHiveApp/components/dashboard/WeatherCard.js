import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Dimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Colors, FontFamily, Radius, Spacing } from '../../src/theme';
import { apiFetch } from '../../src/api';

import { s } from '../../src/utils/scaling';

/**
 * WeatherCard - real-time local weather for the selected apiary.
 * Uses Open-Meteo API (free, no key required).
 * 
 * @param {object} selectedRucher - The active apiary object (with _coords)
 * @param {string} fallbackLocation - Text to show if apiary has no name
 */
export default function WeatherCard({ selectedRucher, fallbackLocation }) {
  const [weather, setWeather] = useState(null);
  const [loading, setLoading] = useState(false);
  const lastFetchRef = useRef({ time: 0, lat: null, lon: null });

  useEffect(() => {
    // Coordinate structure from ApiaryMap.js: support both 'localisation' and 'coordinates'
    const coords = selectedRucher?.coordinates || selectedRucher?.localisation;
    const lat = coords?.lat;
    const lon = coords?.lng;

    if (!lat || !lon) {
      setWeather(null);
      return;
    }

    // Caching: Only fetch if coordinates changed OR 30 minutes have passed
    const now = Date.now();
    const thirtyMinutes = 30 * 60 * 1000;
    const isSameLocation = lastFetchRef.current.lat === lat && lastFetchRef.current.lon === lon;
    const isRecentlyFetched = now - lastFetchRef.current.time < thirtyMinutes;

    if (isSameLocation && isRecentlyFetched && weather) {
      return; // Skip fetch
    }

    let isMounted = true;
    const fetchWeather = async () => {
      setLoading(true);
      try {
        // Updated URL to proxy through backend and include wind speed
        const url = `/weather/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,precipitation,rain,wind_speed_10m&timezone=Europe%2FParis`;
        const airUrl = `/weather/air-quality?latitude=${lat}&longitude=${lon}&current=carbon_monoxide&timezone=Europe%2FParis`;
        
        const res = await apiFetch(url);
        
        let airData = null;
        try {
          const airRes = await apiFetch(airUrl);
          if (airRes.ok) {
            airData = await airRes.json();
          }
        } catch (airErr) {
          console.error('Air quality fetch error:', airErr);
        }

        if (res.ok && isMounted) {
          const data = await res.json();
          // Support both possible Open-Meteo response structures
          const weatherData = data.current || data.current_weather;

          if (weatherData) {
            // Update cache ref
            lastFetchRef.current = { time: Date.now(), lat, lon };

            // Normalize field names (temperature vs temperature_2m, etc.)
            setWeather({
              temperature: weatherData.temperature_2m ?? weatherData.temperature,
              weathercode: weatherData.weather_code ?? weatherData.weathercode,
              precipitation: weatherData.precipitation ?? 0,
              rain: weatherData.rain ?? 0,
              windspeed: weatherData.wind_speed_10m ?? weatherData.windspeed,
              winddirection: weatherData.wind_direction_10m ?? weatherData.winddirection,
              co: airData?.current?.carbon_monoxide,
            });
          }
        }
      } catch (err) {
        console.error('WeatherCard fetch error:', err);
      }
      if (isMounted) setLoading(false);
    };

    fetchWeather();
    return () => { isMounted = false; };
  }, [selectedRucher]);

  const locationName = selectedRucher?.nom || fallbackLocation || 'Emplacement inconnu';

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Météo Locale</Text>
          <Text style={styles.subtitle}>{locationName}</Text>
        </View>
        <Feather name="cloud-lightning" size={24} color={Colors.primary} />
      </View>

      {loading ? (
        <ActivityIndicator color={Colors.primary} style={{ marginVertical: 30 }} />
      ) : !weather ? (
        <View style={styles.emptyState}>
          <Feather name="map-pin" size={24} color={Colors.onSurfaceVariant} style={{ marginBottom: 10 }} />
          <Text style={styles.emptyText}>
            Ajoutez des coordonnées GPS à ce rucher pour afficher la météo.
          </Text>
        </View>
      ) : (
        <View style={styles.content}>
          <View style={styles.mainTempRow}>
            <Text style={styles.temp}>{Math.round(weather.temperature)}°</Text>
            <View style={styles.conditionBox}>
              <Feather
                name={getWeatherIcon(weather.weathercode)}
                size={32}
                color={Colors.primary}
              />
              <Text style={styles.conditionText}>{getWeatherDesc(weather.weathercode)}</Text>
            </View>
          </View>

          <View style={styles.statsGrid}>
            <View style={styles.statItem}>
              <Feather name="umbrella" size={16} color={Colors.onSurfaceVariant} />
              <Text style={styles.statLabel}>Pluie</Text>
              <Text style={styles.statValue}>{weather.precipitation} mm</Text>
            </View>
            <View style={styles.statItem}>
              <Feather name="wind" size={16} color={Colors.onSurfaceVariant} />
              <Text style={styles.statLabel}>Vent</Text>
              <Text style={styles.statValue}>{weather.windspeed || 0} km/h</Text>
            </View>
            {weather.co !== undefined && weather.co !== null && (
              <View style={styles.statItem}>
                <Feather name="activity" size={16} color={Colors.onSurfaceVariant} />
                <Text style={styles.statLabel}>CO</Text>
                <Text style={styles.statValue}>{weather.co} μg/m³</Text>
              </View>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

/**
 * Maps Open-Meteo WMO codes to Feather icons
 */
const getWeatherIcon = (code) => {
  if (code === 0) return 'sun';
  if (code <= 3) return 'cloud';
  if (code <= 48) return 'cloud-drizzle';
  if (code <= 67) return 'cloud-rain';
  if (code <= 77) return 'cloud-snow';
  if (code <= 82) return 'cloud-rain';
  return 'cloud-lightning';
};

/**
 * Maps Open-Meteo WMO codes to French descriptions
 */
const getWeatherDesc = (code) => {
  if (code === 0) return 'Ciel dégagé';
  if (code <= 3) return 'Partiellement nuageux';
  if (code <= 48) return 'Brouillard';
  if (code <= 67) return 'Pluie légère';
  if (code <= 77) return 'Neige';
  return 'Orageux';
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: s(Radius.lg),
    padding: s(Spacing.lg),
    borderWidth: 1,
    borderColor: Colors.surfaceContainer,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: s(Spacing.lg),
  },
  title: {
    fontSize: s(18),
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
  },
  subtitle: {
    fontSize: s(13),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
    marginTop: s(2),
  },
  content: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  mainTempRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(Spacing.md),
  },
  temp: {
    fontSize: s(42),
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
  },
  conditionBox: {
    alignItems: 'center',
  },
  conditionText: {
    fontSize: s(11),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
    marginTop: s(4),
  },
  statsGrid: {
    flexDirection: 'row',
    gap: s(Spacing.lg),
  },
  statItem: {
    alignItems: 'center',
    gap: s(4),
  },
  statLabel: {
    fontSize: s(10),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
  },
  statValue: {
    fontSize: s(12),
    fontFamily: FontFamily.bold,
    color: Colors.onSurface,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: s(20),
  },
  emptyText: {
    fontSize: s(13),
    fontFamily: FontFamily.body,
    color: Colors.onSurfaceVariant,
    textAlign: 'center',
  },
});
