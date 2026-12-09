import CoreGraphics
import Testing
@testable import BabyMonitorKit

@Suite struct VideoFitTests {
    private let upright = CGRect(x: 0, y: 0, width: 390, height: 844)
    private let sideways = CGRect(x: 0, y: 0, width: 844, height: 390)

    @Test func sidewaysCameraOnAnUprightViewerIsWholeWithBarsAboveAndBelow() {
        let frame = VideoFit.frame(video: CGSize(width: 1920, height: 1080), in: upright)
        #expect(frame.width == 390)
        #expect(abs(frame.height - 390 * 1080 / 1920) < 0.001)
        #expect(abs(frame.midY - upright.midY) < 0.001)
        #expect(upright.contains(frame))
    }

    @Test func uprightCameraOnASidewaysViewerIsWholeWithBarsAtTheSides() {
        let frame = VideoFit.frame(video: CGSize(width: 1080, height: 1920), in: sideways)
        #expect(frame.height == 390)
        #expect(abs(frame.width - 390 * 1080 / 1920) < 0.001)
        #expect(abs(frame.midX - sideways.midX) < 0.001)
        #expect(sideways.contains(frame))
    }

    @Test func heldTheSameWayItIsStillNeverCropped() {
        let frame = VideoFit.frame(video: CGSize(width: 1080, height: 1920), in: upright)
        #expect(frame.width == 390)
        #expect(frame.height < upright.height)
        #expect(upright.contains(frame))
    }

    @Test func keepsThePicturesShape() {
        let video = CGSize(width: 1280, height: 720)
        for bounds in [upright, sideways, CGRect(x: 0, y: 0, width: 1024, height: 768)] {
            let frame = VideoFit.frame(video: video, in: bounds)
            #expect(abs(frame.width / frame.height - video.width / video.height) < 0.0001)
        }
    }

    @Test func followsBoundsThatDoNotStartAtZero() {
        let bounds = CGRect(x: 100, y: 50, width: 400, height: 400)
        let frame = VideoFit.frame(video: CGSize(width: 800, height: 400), in: bounds)
        #expect(frame == CGRect(x: 100, y: 150, width: 400, height: 200))
    }

    @Test func withNoPictureYetItTakesTheWholeSpace() {
        #expect(VideoFit.frame(video: nil, in: upright) == upright)
        #expect(VideoFit.frame(video: .zero, in: upright) == upright)
    }
}
