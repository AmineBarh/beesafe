# BeeSafe Deployment Guide

This guide outlines the steps to build and deploy the BeeSafe application using Expo Application Services (EAS).

## Prerequisites

1. Install EAS CLI:
   ```bash
   npm install -g eas-cli
   ```
2. Log in to your Expo account:
   ```bash
   eas login
   ```
3. Ensure you have Apple Developer and Google Play Console accounts.

## 1. Environment Setup

Before building, verify your environment variables.
For production, ensure `.env` contains the public, accessible URL of your backend (and not your local development IP).
> Note: Never commit your actual `.env` file containing secrets! Use `.env.example` as a template.

## 2. Android Deployment

### A. Preview Build (Direct Installation APK)
This generates an `.apk` file that you can download and install directly on Android devices without going through the Play Store.

Run the following command:
```bash
npm run build:preview
```
- Wait for the build to finish.
- EAS CLI will provide a download URL. Open this URL on your Android device to install.

### B. Production Build (Google Play Store AAB)
This generates an Android App Bundle (`.aab`) required by Google Play for store publication.

Run the following command:
```bash
npm run build:production:android
```
- Once the build finishes, download the `.aab` file.
- Go to the **Google Play Console**, create a new release in your desired track (Internal, Closed Beta, or Production), and upload the `.aab`.

## 3. iOS Deployment

### A. Production Build (TestFlight / App Store)
This generates a signed `.ipa` file. EAS will handle the certificates and provisioning profiles automatically if you authenticate with your Apple ID.

Run the following command:
```bash
npm run build:production:ios
```
- The CLI will prompt you to log into your Apple Developer account.
- It will ask to generate/reuse distribution certificates and provisioning profiles. Choose yes.

### B. Submitting to TestFlight
Once the iOS build is complete, you can automatically upload it to App Store Connect for TestFlight distribution.

Run the following command:
```bash
npm run submit:ios
```
- Select the build you just completed.
- Wait for the upload to finish. Apple will process the build (may take 10-20 minutes).
- Once processed, it will appear in TestFlight for your testers.

## 4. Release Checklist

Before distributing to users, perform these checks:

**Android Physical Device (Preview APK)**:
- [ ] Install the `.apk` and verify that the app launches without crashing.
- [ ] Log in / connect to the live backend server to verify the public API endpoints.
- [ ] Test the Frame Analysis feature (ensure ONNX models load correctly without "not found" errors).
- [ ] Accept Location and Camera permissions and verify they work.

**iOS Physical Device (TestFlight)**:
- [ ] Download from TestFlight and verify the app launches.
- [ ] Check if the explicit permission descriptions (Camera, Microphone, Photo Library) display correctly when prompted.
- [ ] Verify that Frame Analysis (ONNX models) works correctly on iOS.
- [ ] Ensure backend connection is successful over HTTPS (`EXPO_PUBLIC_USE_TLS=true`).

## Troubleshooting

- **Models Not Loading**: Ensure `metro.config.js` and `app.config.js` properly include `.onnx` assets and don't compress them. This is handled by `withPackagingOptions.js`.
- **Backend Connection Failed**: Ensure `EXPO_PUBLIC_PUBLIC_IP` is correct and `usesCleartextTraffic` is set to `true` in `app.config.js` if you are using HTTP instead of HTTPS (though HTTPS is highly recommended for production).
- **Apple Rejections**: If Apple rejects the app due to missing permission purposes, ensure the `app.config.js` strings for camera and microphone are accurate and describe exactly how the app uses them.
