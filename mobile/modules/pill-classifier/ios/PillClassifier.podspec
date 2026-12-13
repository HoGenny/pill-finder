Pod::Spec.new do |s|
  s.name           = 'PillClassifier'
  s.version        = '1.0.0'
  s.summary        = '알약 사진을 기기 안에서 분류한다 (Core ML).'
  s.author         = ''
  s.homepage       = 'https://github.com/HoGenny/pill-finder'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.0' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
  # ml/train/export_coreml.py 가 만드는 컴파일한 모델. AI Hub 데이터로 학습한 모델이라 저장소에는 올리지 않는다.
  s.resources = ['PillClassifier.mlmodelc']
end
