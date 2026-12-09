const { expo } = require('./app.json');

module.exports = () => {
  const development = process.env.APP_VARIANT === 'development';
  return {
    ...expo,
    plugins: [...(expo.plugins || []), './plugins/withCardCorpusRuntime'],
    name: development ? 'Mew Dev' : expo.name,
    scheme: development ? 'cartelites-dev' : 'cartelites',
    android: {
      ...expo.android,
      package: development ? 'dev.wdee.cartelites.dev' : 'dev.wdee.cartelites',
    },
    ios: {
      ...expo.ios,
      bundleIdentifier: development ? 'dev.wdee.cartelites.dev' : expo.ios.bundleIdentifier,
    },
  };
};
