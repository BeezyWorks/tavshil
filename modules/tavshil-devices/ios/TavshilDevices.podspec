Pod::Spec.new do |s|
  s.name           = 'TavshilDevices'
  s.version        = '1.0.0'
  s.summary        = 'Shared keychain, widget reloads and Apple Watch bridge for Tavshil'
  s.description    = 'Local Expo module: writes the device API key to the shared keychain, reloads the shopping widget, and talks to the Watch app over WatchConnectivity.'
  s.author         = 'BeezyWorks'
  s.homepage       = 'https://tavshil.baderech.app'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/beezyworks/tavshil.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
