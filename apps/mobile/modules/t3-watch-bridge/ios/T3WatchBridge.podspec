Pod::Spec.new do |s|
  s.name = 'T3WatchBridge'
  s.version = '1.0.0'
  s.summary = 'Hands the Apple Watch app what it needs to reach Boops on its own.'
  s.description = 'Pushes environment URLs, watch credentials and bots to the watch over WatchConnectivity.'
  s.author = 'T3 Tools'
  s.homepage = 'https://t3tools.com'
  s.platform = :ios, '18.0'
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WatchConnectivity'
  s.source_files = '*.swift'
end
