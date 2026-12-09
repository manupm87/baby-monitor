import CoreGraphics
import Testing
@testable import BabyMonitorKit

@Suite struct VideoFitTests {
    private let upright = CGRect(x: 0, y: 0, width: 390, height: 844)
    private let sideways = CGRect(x: 0, y: 0, width: 844, height: 390)
    private let wide = CGSize(width: 1920, height: 1080)
    private let tall = CGSize(width: 1080, height: 1920)

    private func near(_ a: CGFloat, _ b: CGFloat) -> Bool { abs(a - b) < 0.001 }
    /// Nothing of the picture is off the screen.
    private func whole(_ frame: CGRect, in bounds: CGRect) -> Bool { bounds.insetBy(dx: -0.001, dy: -0.001).contains(frame) }

    @Test func heldTheSameWayItCoversTheScreenWithNoBars() {
        let portrait = VideoFit.frame(video: tall, in: upright)
        #expect(portrait.height == 844)
        #expect(near(portrait.width, 844 * 1080 / 1920))
        #expect(portrait.width > upright.width)
        #expect(near(portrait.midX, upright.midX))

        let landscape = VideoFit.frame(video: wide, in: sideways)
        #expect(landscape.width == 844)
        #expect(near(landscape.height, 844 * 1080 / 1920))
        #expect(landscape.height > sideways.height)
        #expect(near(landscape.midY, sideways.midY))
    }

    @Test func sidewaysCameraOnAnUprightViewerIsWholeWithBarsAboveAndBelow() {
        let frame = VideoFit.frame(video: wide, in: upright)
        #expect(frame.width == 390)
        #expect(near(frame.height, 390 * 1080 / 1920))
        #expect(near(frame.midY, upright.midY))
        #expect(whole(frame, in: upright))
    }

    @Test func uprightCameraOnASidewaysViewerIsWholeWithBarsAtTheSides() {
        let frame = VideoFit.frame(video: tall, in: sideways)
        #expect(frame.height == 390)
        #expect(near(frame.width, 390 * 1080 / 1920))
        #expect(near(frame.midX, sideways.midX))
        #expect(whole(frame, in: sideways))
    }

    @Test func keepsThePicturesShape() {
        let video = CGSize(width: 1280, height: 720)
        for bounds in [upright, sideways, CGRect(x: 0, y: 0, width: 1024, height: 768)] {
            let frame = VideoFit.frame(video: video, in: bounds)
            #expect(abs(frame.width / frame.height - video.width / video.height) < 0.0001)
        }
    }

    @Test func aSquarePictureOrASquareScreenShowsItWhole() {
        let square = CGRect(x: 0, y: 0, width: 500, height: 500)
        #expect(whole(VideoFit.frame(video: wide, in: square), in: square))
        #expect(whole(VideoFit.frame(video: tall, in: square), in: square))
        #expect(VideoFit.frame(video: CGSize(width: 720, height: 720), in: upright) == CGRect(x: 0, y: 227, width: 390, height: 390))
    }

    @Test func followsBoundsThatDoNotStartAtZero() {
        let bounds = CGRect(x: 100, y: 50, width: 400, height: 300)
        #expect(VideoFit.frame(video: CGSize(width: 800, height: 400), in: bounds) == CGRect(x: 0, y: 50, width: 600, height: 300))
        #expect(VideoFit.frame(video: CGSize(width: 400, height: 800), in: bounds) == CGRect(x: 225, y: 50, width: 150, height: 300))
    }

    @Test func withNoPictureYetItTakesTheWholeSpace() {
        #expect(VideoFit.frame(video: nil, in: upright) == upright)
        #expect(VideoFit.frame(video: .zero, in: upright) == upright)
    }
}
