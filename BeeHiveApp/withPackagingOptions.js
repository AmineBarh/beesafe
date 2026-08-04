const { withAppBuildGradle } = require('@expo/config-plugins');

module.exports = function withPackagingOptions(config) {
  return withAppBuildGradle(config, (config) => {
    let contents = config.modResults.contents;

    // ── 1. Inject pickFirsts into packagingOptions ────────────────────────
    const target = `    packagingOptions {
        jniLibs {
            def enableLegacyPackaging = findProperty('expo.useLegacyPackaging') ?: 'false'
            useLegacyPackaging enableLegacyPackaging.toBoolean()
        }
    }`;

    const replacement = `    packagingOptions {
        jniLibs {
            def enableLegacyPackaging = findProperty('expo.useLegacyPackaging') ?: 'false'
            useLegacyPackaging enableLegacyPackaging.toBoolean()
        }
        pickFirsts += "**/libreactnative.so"
    }`;

    if (contents.includes(target)) {
      contents = contents.replace(target, replacement);
      console.log('Successfully injected pickFirsts into app/build.gradle packagingOptions');
    } else if (!contents.includes('pickFirsts')) {
      console.warn('Could not find packagingOptions target in app/build.gradle');
    }

    // ── 2. Inject aaptOptions { noCompress "onnx" } ──────────────────────
    // Required for onnxruntime-react-native to memory-map .onnx model files.
    if (!contents.includes('noCompress')) {
      // Insert aaptOptions block right after the android { defaultConfig { ... } block
      const aaptBlock = `\n    aaptOptions {\n        noCompress "onnx"\n    }\n`;
      // Find the closing of packagingOptions and insert after it
      const packagingEnd = contents.indexOf('pickFirsts += "**/libreactnative.so"');
      if (packagingEnd !== -1) {
        // Find the closing brace of packagingOptions block after pickFirsts
        const afterPickFirst = contents.indexOf('}', packagingEnd);
        const afterPackaging = contents.indexOf('}', afterPickFirst + 1);
        if (afterPackaging !== -1) {
          contents = contents.slice(0, afterPackaging + 1) + aaptBlock + contents.slice(afterPackaging + 1);
          console.log('Successfully injected aaptOptions { noCompress "onnx" } into app/build.gradle');
        }
      }
    }

    config.modResults.contents = contents;
    return config;
  });
};
