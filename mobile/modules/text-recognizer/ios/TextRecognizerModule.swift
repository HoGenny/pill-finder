import ExpoModulesCore
import UIKit
import Vision

/// 사진 속 글자를 Apple Vision으로 기기 안에서 읽는다. 사진은 밖으로 보내지 않는다.
public class TextRecognizerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TextRecognizer")

    // 글자 한 줄마다 내용과 위치(사진 크기를 1로 둔 비율, 왼쪽 위 기준)를 돌려준다.
    AsyncFunction("recognize") { (uri: URL) throws -> [[String: Any]] in
      let data = try Data(contentsOf: uri)
      guard let image = UIImage(data: data), let cgImage = image.cgImage else {
        throw Exception(name: "ImageError", description: "사진을 열 수 없어요.")
      }

      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.recognitionLanguages = ["ko-KR", "en-US"]
      // 약 이름은 사전에 없는 말이라 자동 교정이 오히려 글자를 바꿔 버린다.
      request.usesLanguageCorrection = false

      let handler = VNImageRequestHandler(
        cgImage: cgImage, orientation: CGImagePropertyOrientation(image.imageOrientation), options: [:])
      try handler.perform([request])

      return (request.results ?? []).compactMap { observation in
        guard let candidate = observation.topCandidates(1).first else { return nil }
        let box = observation.boundingBox  // Vision은 왼쪽 아래가 원점이다.
        // 글줄의 기울기(아래로 갈수록 +). 사진이 기울어도 같은 줄을 찾을 수 있게 넘겨준다.
        let dx = observation.topRight.x - observation.topLeft.x
        let slope = dx > 0 ? -(observation.topRight.y - observation.topLeft.y) / dx : 0
        return [
          "text": candidate.string,
          "x": box.minX,
          "y": 1 - box.maxY,
          "width": box.width,
          "height": box.height,
          "slope": slope,
        ]
      }
    }
  }
}

extension CGImagePropertyOrientation {
  init(_ orientation: UIImage.Orientation) {
    switch orientation {
    case .up: self = .up
    case .upMirrored: self = .upMirrored
    case .down: self = .down
    case .downMirrored: self = .downMirrored
    case .left: self = .left
    case .leftMirrored: self = .leftMirrored
    case .right: self = .right
    case .rightMirrored: self = .rightMirrored
    @unknown default: self = .up
    }
  }
}
