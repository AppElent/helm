Pod::Spec.new do |s|
  s.name           = 'HelmDeviceKey'
  s.version        = '1.0.0'
  s.summary        = 'Secure Enclave device key for Helm confirmations'
  s.author         = 'AppElent'
  s.homepage       = 'https://helm.appelent.nl'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '16.0' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
