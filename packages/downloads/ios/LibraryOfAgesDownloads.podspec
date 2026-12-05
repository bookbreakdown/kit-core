require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

# Native side of @libraryofages/downloads: keeps downloaded audio out of iCloud and device backups (Sentio 505).
Pod::Spec.new do |s|
  s.name           = 'LibraryOfAgesDownloads'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = 'Library of Ages'
  s.homepage       = package['homepage']
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :git => 'https://github.com/bookbreakdown/kit-core.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }

  s.source_files = "**/*.{h,m,swift}"
end
