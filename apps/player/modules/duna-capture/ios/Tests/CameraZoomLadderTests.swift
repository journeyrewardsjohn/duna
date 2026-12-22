import XCTest

@testable import DunaCaptureEngine

final class CameraZoomLadderTests: XCTestCase {
  func testStepsInAndOutOnTheLensNumbersPeopleSee() {
    // A wide-only camera: zoom factor and shown number agree.
    XCTAssertEqual(
      CameraZoomLadder.factor(
        after: 1, current: 1, displayMultiplier: 1, minimum: 1, maximum: 10
      ),
      1.5
    )
    XCTAssertEqual(
      CameraZoomLadder.factor(
        after: -1, current: 3, displayMultiplier: 1, minimum: 1, maximum: 10
      ),
      2
    )
  }

  func testVirtualCameraConvertsThroughTheDisplayMultiplier() {
    // Triple camera: factor 2 is shown as 1x.
    XCTAssertEqual(
      CameraZoomLadder.factor(
        after: 1, current: 2, displayMultiplier: 0.5, minimum: 1, maximum: 30
      ),
      3
    )
    XCTAssertEqual(
      CameraZoomLadder.factor(
        after: 0, current: 6, displayMultiplier: 0.5, minimum: 1, maximum: 30
      ),
      2
    )
  }

  func testStaysInsideWhatTheCameraAllows() {
    XCTAssertEqual(
      CameraZoomLadder.factor(
        after: 1, current: 5, displayMultiplier: 1, minimum: 1, maximum: 4
      ),
      4
    )
    XCTAssertEqual(
      CameraZoomLadder.factor(
        after: -1, current: 1, displayMultiplier: 1, minimum: 1, maximum: 4
      ),
      1
    )
  }
}
