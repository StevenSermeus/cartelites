const { withPodfile } = require('expo/config-plugins');

const marker = '# CardCorpus official ONNX Runtime pods';
const setup = `${marker}
  cardcorpus_root = File.expand_path('../modules/cardcorpus-runtime', __dir__)
  unless system('python3', File.join(cardcorpus_root, 'prepare_ios_runtime.py'))
    raise 'Unable to prepare verified CardCorpus iOS runtime'
  end
  pod 'onnxruntime-c', :path => File.join(cardcorpus_root, 'vendor'), :modular_headers => true
  pod 'onnxruntime-objc', :path => File.join(cardcorpus_root, 'vendor/objc'), :modular_headers => true
`;

function updatePodfile(contents) {
  if (contents.includes(marker)) return contents;
  const anchor = /^([ \t]*)use_expo_modules!\s*$/m;
  if (!anchor.test(contents)) throw new Error('CardCorpus: Expo Podfile anchor not found');
  return contents.replace(anchor, (line) => `${line}\n\n  ${setup}`);
}

module.exports = (config) => withPodfile(config, (mod) => {
  mod.modResults.contents = updatePodfile(mod.modResults.contents);
  return mod;
});
module.exports.updatePodfile = updatePodfile;
