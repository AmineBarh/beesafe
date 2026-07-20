const { withAppBuildGradle } = require('@expo/config-plugins');

module.exports = function withPackagingOptions(config) {
  return withAppBuildGradle(config, (config) => {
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

    if (config.modResults.contents.includes(target)) {
      config.modResults.contents = config.modResults.contents.replace(target, replacement);
      console.log('Successfully injected pickFirsts into app/build.gradle packagingOptions');
    } else {
      console.warn('Could not find packagingOptions target in app/build.gradle');
    }

    return config;
  });
};
