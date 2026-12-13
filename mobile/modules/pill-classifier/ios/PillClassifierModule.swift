import CoreML
import ExpoModulesCore
import UIKit
import Vision

/// 알약 사진을 Core ML 모델로 기기 안에서 분류한다. 사진은 밖으로 보내지 않는다.
/// 모델(PillClassifier.mlmodelc)은 ml/train/export_coreml.py 가 만들어 이 폴더에 넣는다.
public class PillClassifierModule: Module {
  private static var cached: VNCoreMLModel?

  private static func model() throws -> VNCoreMLModel {
    if let cached { return cached }
    guard let url = Bundle.main.url(forResource: "PillClassifier", withExtension: "mlmodelc") else {
      throw Exception(name: "ModelMissing", description: "알약 인식 모델이 앱에 들어 있지 않아요.")
    }
    let config = MLModelConfiguration()
    config.computeUnits = .all
    let model = try VNCoreMLModel(for: MLModel(contentsOf: url, configuration: config))
    cached = model
    return model
  }

  public func definition() -> ModuleDefinition {
    Name("PillClassifier")

    // 모델 파일이 앱에 들어 있는지. 없으면 사진 찾기를 숨긴다.
    Constant("available") {
      Bundle.main.url(forResource: "PillClassifier", withExtension: "mlmodelc") != nil
    }

    // 확률이 높은 순서로 [품목기준코드, 확률]을 limit개 돌려준다.
    AsyncFunction("classify") { (uri: URL, limit: Int) throws -> [[String: Any]] in
      let data = try Data(contentsOf: uri)
      guard let image = UIImage(data: data), let cgImage = image.cgImage else {
        throw Exception(name: "ImageError", description: "사진을 열 수 없어요.")
      }

      let request = VNCoreMLRequest(model: try Self.model())
      // 학습 때처럼 가운데 정사각형을 224×224로 줄인다 (사진은 보통 이미 정사각형으로 잘려 온다).
      request.imageCropAndScaleOption = .centerCrop

      let handler = VNImageRequestHandler(
        cgImage: cgImage, orientation: Self.orientation(image.imageOrientation), options: [:])
      try handler.perform([request])

      let results = (request.results as? [VNClassificationObservation]) ?? []
      return results.prefix(limit).map { ["id": $0.identifier, "score": Double($0.confidence)] }
    }
  }

  private static func orientation(_ orientation: UIImage.Orientation) -> CGImagePropertyOrientation {
    switch orientation {
    case .up: return .up
    case .upMirrored: return .upMirrored
    case .down: return .down
    case .downMirrored: return .downMirrored
    case .left: return .left
    case .leftMirrored: return .leftMirrored
    case .right: return .right
    case .rightMirrored: return .rightMirrored
    @unknown default: return .up
    }
  }
}
