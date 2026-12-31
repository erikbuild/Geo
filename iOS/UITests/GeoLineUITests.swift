import XCTest

@MainActor
final class GeoLineUITests: XCTestCase {
    func testClockAndSatellites() {
        continueAfterFailure = false
        let device = XCUIDevice.shared
        device.orientation = .portrait
        defer { device.orientation = .portrait }
        let app = XCUIApplication()
        app.launch()
        let clock = app.webViews.firstMatch
        let satellites = clock.buttons["Ham satellites"]
        XCTAssertTrue(satellites.waitForExistence(timeout: 15))
        let zoomOut = clock.buttons["Zoom out"]
        XCTAssertTrue(zoomOut.wait(for: \.isEnabled, toEqual: false, timeout: 5))
        clock.buttons["Zoom in"].tap()
        XCTAssertTrue(zoomOut.wait(for: \.isEnabled, toEqual: true, timeout: 5))
        clock.buttons["Reset map"].tap()
        XCTAssertTrue(zoomOut.wait(for: \.isEnabled, toEqual: false, timeout: 5))
        capture("Portrait")
        satellites.tap()
        let iss = clock.buttons.matching(NSPredicate(format: "label BEGINSWITH 'ISS'")).firstMatch
        XCTAssertTrue(iss.waitForExistence(timeout: 5))
        iss.tap()
        XCTAssertTrue(clock.buttons["All satellites"].waitForExistence(timeout: 5))
        capture("ISS")
        clock.buttons["Close"].tap()
        device.orientation = .landscapeLeft
        let expand = clock.buttons["Full screen"]
        XCTAssertTrue(expand.isHittable)
        expand.tap()
        let contract = clock.buttons["Exit full screen"]
        XCTAssertTrue(contract.waitForExistence(timeout: 5))
        XCTAssertGreaterThan(clock.frame.width, clock.frame.height)
        XCTAssertTrue(satellites.isHittable)
        capture("Landscape")
        contract.tap()
        XCTAssertTrue(expand.waitForExistence(timeout: 5))
    }

    private func capture(_ name: String) {
        let screen = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screen.name = name
        screen.lifetime = .keepAlways
        add(screen)
    }
}
