Pod::Spec.new do |s|
  s.name = 'T3ShareSuggestions'
  s.version = '1.0.0'
  s.summary = 'Suggests bots in the iOS share sheet.'
  s.description = 'Donates messages to bots as intents, so iOS suggests them when sharing.'
  s.author = 'T3 Tools'
  s.homepage = 'https://t3tools.com'
  s.platform = :ios, '18.0'
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
end
