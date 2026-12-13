Pod::Spec.new do |s|
  s.name           = 'TextRecognizer'
  s.version        = '1.0.0'
  s.summary        = '사진 속 한국어·영어 글자를 기기 안에서 읽는다 (Apple Vision).'
  s.author         = ''
  s.homepage       = 'https://github.com/HoGenny/pill-finder'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.0' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
end
