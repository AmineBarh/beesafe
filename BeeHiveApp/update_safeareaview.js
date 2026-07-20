const fs = require('fs');
const path = require('path');

const filesToUpdate = [
  'screens/RucherDetailScreen.js',
  'screens/RuchesOverview.js',
  'screens/VueGlobale.js',
  'screens/RucherListScreen.js',
  'screens/RucherFormScreen.js',
  'screens/ApiculteurListScreen.js'
];

const basePath = '/Users/barhoumi/Downloads/ESIEA_LAB/Beehive-Monitor/BeeHiveApp';

filesToUpdate.forEach(file => {
  const filePath = path.join(basePath, file);
  if (!fs.existsSync(filePath)) {
    console.log(`Skipping ${file} - not found`);
    return;
  }

  let content = fs.readFileSync(filePath, 'utf8');
  let originalContent = content;

  // Replace SafeAreaView from react-native imports
  const importRegex = /import\s+\{([^}]*)\}\s+from\s+['"]react-native['"];/gs;
  
  let modifiedReactNativeImport = false;
  content = content.replace(importRegex, (match, p1) => {
    if (p1.includes('SafeAreaView')) {
      modifiedReactNativeImport = true;
      let newP1 = p1.replace(/\bSafeAreaView\s*,?\s*/g, '');
      // Clean up trailing commas if they exist right before the end
      newP1 = newP1.replace(/,\s*$/g, '\n');
      return `import {${newP1}} from 'react-native';`;
    }
    return match;
  });

  if (!modifiedReactNativeImport) {
    console.log(`No SafeAreaView found in react-native import for ${file}`);
    return; // Already fixed or not present
  }

  // Ensure 'react-native-safe-area-context' imports SafeAreaView
  const saContextRegex = /import\s+\{([^}]*)\}\s+from\s+['"]react-native-safe-area-context['"];/s;
  
  if (saContextRegex.test(content)) {
    // Modify existing import
    content = content.replace(saContextRegex, (match, p1) => {
      if (!p1.includes('SafeAreaView')) {
        return `import { SafeAreaView, ${p1.trim()} } from 'react-native-safe-area-context';`;
      }
      return match;
    });
  } else {
    // Add new import right after react-native import
    content = content.replace(importRegex, (match) => {
      return match + "\nimport { SafeAreaView } from 'react-native-safe-area-context';";
    });
  }

  if (content !== originalContent) {
    fs.writeFileSync(filePath, content, 'utf8');
    console.log('Successfully updated ' + file);
  }
});
