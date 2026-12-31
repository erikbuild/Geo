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
        func rotate(landscape: Bool) {
            device.orientation = landscape ? .landscapeLeft : .portrait
            // The device can report rotation before WebKit has laid out the new viewport.
            let laidOut = NSPredicate { element, _ in
                guard let view = element as? XCUIElement else { return false }
                let frame = view.frame
                return !frame.isEmpty && (frame.width > frame.height) == landscape
            }
            wait(for: [XCTNSPredicateExpectation(predicate: laidOut, object: clock)], timeout: 5)
        }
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
        let elements = clock.descendants(matching: .any)
        let hams = elements.matching(NSPredicate(format: "label BEGINSWITH 'Hams.at'")).firstMatch
        XCTAssertTrue(hams.waitForExistence(timeout: 5))
        hams.tap()
        XCTAssertTrue(elements.matching(NSPredicate(format: "label ==[c] 'Upcoming activations'"))
            .firstMatch.waitForExistence(timeout: 5))
        let preview = clock.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Preview '")).firstMatch
        if preview.waitForExistence(timeout: 4) {
            capture("Activations")
            preview.tap()
            XCTAssertTrue(clock.links.matching(NSPredicate(format: "label BEGINSWITH 'Open alert'"))
                .firstMatch.waitForExistence(timeout: 4))
            capture("Activation preview")
            clock.buttons["All satellites"].tap()
        }
        elements["Tracking"].tap()
        let iss = clock.buttons.matching(NSPredicate(format: "label BEGINSWITH 'ISS'")).firstMatch
        XCTAssertTrue(iss.waitForExistence(timeout: 5))
        iss.tap()
        XCTAssertTrue(clock.buttons["All satellites"].waitForExistence(timeout: 5))
        capture("ISS")
        clock.buttons["Close"].tap()
        rotate(landscape: true)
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

        let standardEdge = clock.buttons["Zoom in"].frame.midX
        func toggleProjection() {
            rotate(landscape: false)
            clock.buttons["Map layers"].tap()
            let option = clock.descendants(matching: .any)
                .matching(NSPredicate(format: "label BEGINSWITH 'Gall–Peters'")).firstMatch
            XCTAssertTrue(option.waitForExistence(timeout: 5))
            option.tap()
            clock.buttons["Close"].tap()
            rotate(landscape: true)
        }
        toggleProjection()
        XCTAssertLessThan(clock.buttons["Zoom in"].frame.midX, standardEdge - 30)
        capture("Gall-Peters")
        toggleProjection()
        XCTAssertEqual(clock.buttons["Zoom in"].frame.midX, standardEdge, accuracy: 2)
    }

    private func capture(_ name: String) {
        let screen = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screen.name = name
        screen.lifetime = .keepAlways
        add(screen)
    }
}
