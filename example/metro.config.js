const path = require('path');
const { getDefaultConfig } = require('@react-native/metro-config');
const { withMetroConfig } = require('react-native-monorepo-config');

const root = path.resolve(__dirname, '..');

/**
 * Metro configuration
 * https://facebook.github.io/metro/docs/configuration
 *
 * @type {import('metro-config').MetroConfig}
 */
const config = withMetroConfig(getDefaultConfig(__dirname), {
  root,
  dirname: __dirname,
});

/**
 * Dedupe React + React Native + AsyncStorage to the example app's copies.
 *
 * The SDK at `../` carries `react` + `react-native` in its devDependencies (for
 * typecheck), which yarn workspaces with `nmHoistingLimits: workspaces` installs
 * into `../node_modules`. Without this override Metro resolves AnalyticsProvider's
 * `import React from 'react'` to the SDK's copy, while the example resolves to
 * its own copy → two React instances at runtime → "Invalid hook call".
 *
 * `resolveRequest` forces every `react` / `react-native` / `@react-native-async-storage/*`
 * import in the bundle to the example's copy, no matter where it originates.
 */
const ALIAS = {
  'react': path.resolve(__dirname, 'node_modules/react'),
  'react-native': path.resolve(__dirname, 'node_modules/react-native'),
  '@react-native-async-storage/async-storage': path.resolve(
    __dirname,
    'node_modules/@react-native-async-storage/async-storage'
  ),
};

const previousResolveRequest = config.resolver?.resolveRequest;

config.resolver = {
  ...config.resolver,
  resolveRequest: (context, moduleName, platform) => {
    if (ALIAS[moduleName]) {
      return context.resolveRequest(context, ALIAS[moduleName], platform);
    }
    if (previousResolveRequest) {
      return previousResolveRequest(context, moduleName, platform);
    }
    return context.resolveRequest(context, moduleName, platform);
  },
};

module.exports = config;
