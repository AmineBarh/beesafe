module.exports = {
  expo: {
    name: "BeeSafe",
    slug: "beesafe",
    version: "1.0.1",
    orientation: "landscape",
    icon: "./assets/icon.png",
    userInterfaceStyle: "light",
    newArchEnabled: false,
    splash: {
      image: "./assets/splash-icon.png",
      resizeMode: "contain",
      backgroundColor: "#ffffff"
    },
    ios: {
      supportsTablet: true,
      bundleIdentifier: "com.beesafe.app"
    },
    android: {
      package: "com.beesafe.app",
      versionCode: 2,
      config: {
        googleMaps: {
          // Loaded from environment variable, fallback to undefined
          apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_KEY
        }
      },
      adaptiveIcon: {
        foregroundImage: "./assets/adaptive-icon.png",
        backgroundColor: "#ffffff"
      },
      edgeToEdgeEnabled: true,
      permissions: [
        "android.permission.ACCESS_COARSE_LOCATION",
        "android.permission.ACCESS_FINE_LOCATION"
      ]
    },
    scheme: "beesafe",
    web: {
      favicon: "./assets/favicon.png"
    },
    plugins: [
      "./withPackagingOptions",
      "expo-dev-client",
      "expo-font",
      [
        "expo-location",
        {
          "locationAlwaysAndWhenInUsePermission": "Autorisez BeeSafe à accéder à votre position pour enregistrer les coordonnées du rucher."
        }
      ],
      "@react-native-community/datetimepicker",
      "expo-maps",
      "expo-speech-recognition",
      "onnxruntime-react-native",
      [
        "expo-build-properties",
        {
          "android": {
            // Note: Once production TLS (HTTPS) is live, this property should be removed or set to false.
            "usesCleartextTraffic": true
          }
        }
      ]
    ],
    extra: {
      eas: {
        projectId: "509ed793-2f85-47af-bac1-f7c31c6471aa"
      }
    },
    owner: "amine_barh"
  }
};
