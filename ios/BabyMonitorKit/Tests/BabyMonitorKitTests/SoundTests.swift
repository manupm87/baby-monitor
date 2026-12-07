import Foundation
import Testing
@testable import BabyMonitorKit

/// Feeds a detector 100 ms windows and collects the alerts.
private struct Room {
    var detector: SoundDetector
    var time: TimeInterval = 0
    var alerts: [(time: TimeInterval, alert: SoundDetector.Alert)] = []

    init(_ sensitivity: SoundSensitivity = .normal) {
        detector = SoundDetector(sensitivity: sensitivity)
        detector.restart(at: 0)
    }

    mutating func play(_ level: Float?, for seconds: TimeInterval, suppressed: Bool = false) {
        for _ in 0..<Int((seconds / SoundDetector.window).rounded()) {
            if let alert = detector.feed(level, at: time, suppressed: suppressed) { alerts.append((time, alert)) }
            time += SoundDetector.window
        }
    }

    /// A quiet nursery, past the first 10 s.
    static func settled(_ sensitivity: SoundSensitivity = .normal) -> Room {
        var room = Room(sensitivity)
        room.play(-70, for: 15)
        return room
    }
}

@Suite struct SoundDetectorTests {
    @Test func sustainedCryingAlerts() throws {
        var room = Room.settled()
        room.play(-25, for: 3)
        let first = try #require(room.alerts.first)
        #expect(room.alerts.count == 1)
        #expect(first.alert.peak == -25)
        #expect(first.alert.aboveFloor == 45)
        // About 1.5 s after it started.
        #expect(first.time >= 15 + 1.3 && first.time <= 15 + 1.6)
    }

    @Test func cryingWithGapsAlerts() {
        var room = Room.settled()
        for _ in 0..<4 {
            room.play(-25, for: 0.5)
            room.play(-70, for: 0.3)
        }
        #expect(room.alerts.count == 1)
    }

    @Test func shortClicksDont() {
        var room = Room.settled()
        for _ in 0..<20 {
            room.play(-10, for: 0.2)
            room.play(-70, for: 1.5)
        }
        #expect(room.alerts.isEmpty)
    }

    @Test func steadyFanDoesnt() {
        var room = Room()
        room.play(-40, for: 120)
        #expect(room.alerts.isEmpty)
        #expect(room.detector.floor == -40)
        // Crying over the fan still does.
        room.play(-20, for: 3)
        #expect(room.alerts.count == 1)
    }

    @Test func fanSwitchedOnAdaptsWithinAMinute() {
        var room = Room.settled()
        room.play(-40, for: 180)
        // A new, loud fan is a sound at first, but becomes the background: once, not every minute.
        #expect(room.alerts.count == 1)
        #expect(room.detector.floor == -40)
    }

    @Test func cooldown() {
        var room = Room.settled()
        room.play(-25, for: 3)
        room.play(-70, for: 5)
        room.play(-25, for: 3)
        #expect(room.alerts.count == 1)
        room.play(-70, for: 60)
        room.play(-25, for: 3)
        #expect(room.alerts.count == 2)
        #expect(room.alerts[1].time - room.alerts[0].time >= SoundDetector.cooldown)
    }

    @Test func nothingWhileWarmingUp() {
        var room = Room()
        room.play(-70, for: 3)
        room.play(-25, for: 5)
        #expect(room.alerts.isEmpty)
        room.detector.restart(at: room.time)
        room.play(-70, for: 6)
        room.play(-25, for: 3)
        #expect(room.alerts.isEmpty)
        // Still crying once the 10 s are up: now it's told.
        room.play(-25, for: 2)
        #expect(room.alerts.count == 1)
    }

    @Test func lullabySuppresses() {
        var room = Room.settled()
        room.play(-25, for: 60, suppressed: true)
        #expect(room.alerts.isEmpty)
        // It didn't become the background either: crying right after it stops is still heard.
        #expect(room.detector.floor == -70)
        room.play(-25, for: 3)
        #expect(room.alerts.count == 1)
    }

    @Test func talkingIsIgnored() {
        var room = Room.settled()
        // Echo of the viewer's own voice comes in as nil windows, breaking up any streak.
        for _ in 0..<10 {
            room.play(-25, for: 1)
            room.play(nil, for: 1)
        }
        #expect(room.alerts.isEmpty)
    }

    @Test func sensitivity() {
        // Fussing 15 dB over a quiet room: Normal and Sensitive hear it, Loud only doesn't.
        func alerts(_ sensitivity: SoundSensitivity, level: Float) -> Int {
            var room = Room.settled(sensitivity)
            room.play(level, for: 3)
            return room.alerts.count
        }
        #expect(alerts(.sensitive, level: -44) == 1)
        #expect(alerts(.normal, level: -44) == 1)
        #expect(alerts(.loud, level: -44) == 0)
        #expect(alerts(.loud, level: -25) == 1)
        #expect(alerts(.off, level: -10) == 0)
        // Whimpering in a quiet room: only Sensitive.
        #expect(alerts(.sensitive, level: -52) == 1)
        #expect(alerts(.normal, level: -52) == 0)
    }

    @Test func faintSoundsInASilentRoomDont() {
        var room = Room(.normal)
        room.play(-90, for: 15)
        room.play(-60, for: 3)  // 30 dB over the background, but still very faint
        #expect(room.alerts.isEmpty)
    }

    @Test func extremesAreSafe() {
        var room = Room.settled()
        room.play(-.infinity, for: 1)
        room.play(.nan, for: 1)
        room.play(.infinity, for: 3)
        #expect(room.alerts.count == 1)
    }

    @Test func meter() {
        #expect(SoundLevel.of(-70, floor: -70) == .quiet)
        #expect(SoundLevel.of(-58, floor: -70) == .some)
        #expect(SoundLevel.of(-30, floor: -70) == .loud)
        #expect(SoundLevel.bars(-30, floor: -70) == 4)
        #expect(SoundLevel.of(-38, floor: -40) == .quiet)  // a fan is quiet
        #expect(SoundLevel.of(-75, floor: -95) == .quiet)  // nearly silent, whatever the background
        #expect(SoundLevel.of(-50, floor: nil) == .loud)
    }
}

@Suite struct NightLogTests {
    @Test func newestFirstAndCapped() {
        var log = NightLog()
        let start = Date(timeIntervalSince1970: 1_000_000)
        for i in 0..<150 {
            log.add(.cameraBatteryLow(level: i), at: start.addingTimeInterval(Double(i)))
        }
        #expect(log.entries.count == NightLog.limit)
        #expect(log.entries.first?.kind == .cameraBatteryLow(level: 149))
        #expect(log.entries.last?.kind == .cameraBatteryLow(level: 50))
    }

    @Test func dropsOldEntries() {
        var log = NightLog()
        let start = Date(timeIntervalSince1970: 1_000_000)
        log.add(.signalLost(reason: "Gone"), at: start)
        log.add(.signalRestored, at: start.addingTimeInterval(60))
        log.add(.sound(peak: -20, aboveFloor: 40), at: start.addingTimeInterval(NightLog.maxAge + 30))
        #expect(log.entries.map(\.kind) == [.sound(peak: -20, aboveFloor: 40), .signalRestored])
        log.prune(now: start.addingTimeInterval(3 * NightLog.maxAge))
        #expect(log.entries.isEmpty)
    }

    @Test func roundTrips() throws {
        var log = NightLog()
        let now = Date(timeIntervalSince1970: 1_000_000)
        log.add(.sound(peak: -22.5, aboveFloor: 30), at: now)
        log.add(.signalLost(reason: "The connection to the camera was lost."), at: now)
        log.add(.signalRestored, at: now)
        log.add(.cameraBatteryLow(level: nil), at: now)
        log.add(.cameraTooHot, at: now)
        let data = try JSONEncoder().encode(log)
        #expect(try JSONDecoder().decode(NightLog.self, from: data) == log)
    }
}
