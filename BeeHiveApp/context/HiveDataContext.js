import React, { createContext, useContext, useMemo } from 'react';
import { useHiveStream } from './MqttContext';

const HiveDataContext = createContext();

export const useHiveData = () => {
  const context = useContext(HiveDataContext);
  if (!context) {
    throw new Error('useHiveData must be used within a HiveDataProvider');
  }
  return context;
};

export const HiveDataProvider = ({ children }) => {
  const { hiveData: mqttData } = useHiveStream();

  // Map stream data to the format UI expects.
  // Memoized on mqttData so the provider value keeps a stable identity between
  // stream ticks that don't change data — prevents every consumer re-rendering.
  const transformedData = useMemo(() => Object.keys(mqttData).reduce((acc, nodeId) => {
    const hive = mqttData[nodeId];

    acc[nodeId] = {
      temperature: { 
        current: hive.temperature?.current !== undefined ? `${hive.temperature.current}°C` : '--',
        history: hive.temperature?.history?.map(p => p.value) || []
      },
      humidity: { 
        current: hive.humidity?.current !== undefined ? `${hive.humidity.current}%` : '--',
        history: hive.humidity?.history?.map(p => p.value) || []
      },
      weight: { 
        current: hive.weight?.current !== undefined ? `${hive.weight.current.toFixed(2)} KG` : '--',
        history: hive.weight?.history?.map(p => p.value) || []
      },
      prediction: { 
        current: hive.prediction?.current ?? 'Active'
      },
      rssi: { 
        current: hive.rssi?.current !== undefined ? `${hive.rssi.current} dBm` : '--',
        history: hive.rssi?.history?.map(p => p.value) || [] 
      },
      snr: { 
        current: hive.snr?.current !== undefined ? `${hive.snr.current} dB` : '--',
        history: hive.snr?.history?.map(p => p.value) || [] 
      },
      lastUpdated: hive.lastUpdated,
    };
    return acc;
  }, {}), [mqttData]);

  const value = useMemo(() => ({ hiveData: transformedData }), [transformedData]);

  return (
    <HiveDataContext.Provider value={value}>
      {children}
    </HiveDataContext.Provider>
  );
};
