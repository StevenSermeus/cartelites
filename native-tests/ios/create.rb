require 'xcodeproj'
p = Xcodeproj::Project.new('Parity.xcodeproj')
t = p.new_target(:unit_test_bundle, 'ParityTests', :ios, '16.4')
t.build_configurations.each do |c|
 c.build_settings['PRODUCT_BUNDLE_IDENTIFIER']='dev.cartelite.ParityTests'
 c.build_settings['GENERATE_INFOPLIST_FILE']='YES'
 c.build_settings['SWIFT_VERSION']='5.9'
 c.build_settings['CODE_SIGNING_ALLOWED']='NO'
end
['../../apps/mobile/modules/cardcorpus-runtime/ios/CardCorpusTensorRunner.swift','../../apps/mobile/modules/cardcorpus-runtime/ios/CardCorpusImageOptions.swift','../../apps/mobile/modules/cardcorpus-runtime/ios/CardCorpusPhotoGeometry.swift','../../apps/mobile/modules/cardcorpus-runtime/ios/CardCorpusIndexSearch.swift','ParityTests.swift','ExecutionTests.swift','PhotoGeometryTests.swift','ImageOptionsTests.swift'].each { |f| t.source_build_phase.add_file_reference(p.main_group.new_file(f)) }
r=p.main_group.new_file('../../output/cardcorpus-native'); r.last_known_file_type='folder'; t.resources_build_phase.add_file_reference(r)
p.save
s=Xcodeproj::XCScheme.new; s.add_build_target(t); s.add_test_target(t); s.save_as(p.path,'ParityTests',true)
