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
      "@maplibre/maplibre-react-native",
      [
        "expo-camera",
        {
          "cameraPermission": "Autorisez BeeSafe à utiliser l'appareil photo pour scanner les cadres de ruche."
        }
      ],
      [
        "expo-image-picker",
        {
          "photosPermission": "Autorisez BeeSafe à accéder à vos photos pour sélectionner des images de cadres de ruche."
        }
      ],
      [
        "expo-speech-recognition",
        {
          "speechRecognitionPermission": "Autorisez BeeSafe à utiliser la reconnaissance vocale pour enregistrer des notes audio.",
          "microphonePermission": "Autorisez BeeSafe à accéder au microphone pour la reconnaissance vocale."
        }
      ],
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
