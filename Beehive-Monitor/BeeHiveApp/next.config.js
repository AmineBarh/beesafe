/** @type {import('next').NextConfig} */
const nextConfig = {
  // This configuration is for the Web build if using Solito or Next.js integration.
  // It enables the experimental View Transitions API for seamless page morphing.
  experimental: {
    viewTransition: true,
  },
  // Necessary for react-native-web compatibility
  transpilePackages: [
    'react-native',
    'react-native-web',
    'expo',
    '@expo/vector-icons',
  ],
};

module.exports = nextConfig;
