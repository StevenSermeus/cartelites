Pod::Spec.new do |s|
  s.name = 'CardCorpusRuntime'
  s.version = '0.1.0'
  s.summary = 'Local ONNX execution for Cartelite scanner models'
  s.description = s.summary
  s.license = { :type => 'Proprietary' }
  s.author = 'Cartelite'
  s.homepage = 'https://www.cardcorpus.com/docs/scanner'
  s.platform = :ios, '16.4'
  s.source = { :path => '.' }
  s.static_framework = true
  s.swift_version = '5.9'
  s.dependency 'ExpoModulesCore'
  s.dependency 'onnxruntime-objc', '1.32.0'
  s.source_files = '**/*.{h,m,mm,swift}'
end
