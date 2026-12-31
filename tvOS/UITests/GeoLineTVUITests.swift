import XCTest

@MainActor
final class GeoLineTVUITests: XCTestCase {
    private let app = XCUIApplication()
    private let remote = XCUIRemote.shared

    private func focus(_ name: String, _ direction: XCUIRemote.Button, attempts: Int = 10) {
        let target = app.buttons[name]
        for _ in 0..<attempts {
            if target.exists && target.hasFocus { return }
            remote.press(direction)
        }
        if target.exists && target.hasFocus { return }
        capture("unfocused")
        XCTAssertTrue(
            target.exists && target.hasFocus,
            "Focus missed " + name + " at "
                + app.buttons.allElementsBoundByIndex.filter(\.hasFocus).map(\.identifier).description)
    }

    private func select(_ name: String) {
        let target = app.buttons[name]
        XCTAssertTrue(target.waitForExistence(timeout: 4), "Missing " + name)
        XCTAssertTrue(target.hasFocus, "No focus on " + name)
        remote.press(.select)
    }

    private func capture(_ name: String) {
        let scene = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        scene.name = name
        scene.lifetime = .keepAlways
        add(scene)
    }

    func testProjectionAndIdleSetting() {
        continueAfterFailure = false
        let projection = "Gall–Peters (experimental)"
        let awake = "Keep display awake"
        func controls() {
            XCTAssertTrue(app.buttons["controls"].waitForExistence(timeout: 12))
            focus("controls", .right, attempts: 3)
            select("controls")
            XCTAssertTrue(app.buttons["time"].waitForExistence(timeout: 5))
        }
        func layers() {
            focus("layers", .down, attempts: 3)
            select("layers")
            XCTAssertTrue(app.buttons["Ham satellites"].waitForExistence(timeout: 5))
            focus(projection, .down, attempts: 2)
        }
        app.launch()
        controls()
        focus(awake, .down)
        XCTAssertEqual(app.buttons[awake].value as? String, "On")
        focus("About GeoLine", .down, attempts: 2)
        select("About GeoLine")
        select("privacy")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Brewed3D'"))
            .firstMatch.waitForExistence(timeout: 5))
        capture("Privacy")
        remote.press(.menu)
        remote.press(.menu)
        focus(awake, .down)
        select(awake)
        XCTAssertEqual(app.buttons[awake].value as? String, "Off")
        focus("time", .up)
        layers()
        XCTAssertEqual(app.buttons[projection].value as? String, "Off")
        select(projection)
        remote.press(.menu)
        remote.press(.menu)
        XCTAssertTrue(app.buttons["dial-5"].waitForExistence(timeout: 5))
        XCTAssertLessThan(app.buttons["dial-0"].frame.maxY, app.buttons["dial-2"].frame.minY)
        capture("Gall-Peters")
        app.terminate()
        app.launch()
        controls()
        focus(awake, .down)
        XCTAssertEqual(app.buttons[awake].value as? String, "Off")
        select(awake)
        focus("time", .up)
        layers()
        XCTAssertEqual(app.buttons[projection].value as? String, "On")
        select(projection)
        remote.press(.menu)
        remote.press(.menu)
        XCTAssertTrue(app.buttons["dial-5"].waitForExistence(timeout: 5))
        XCTAssertLessThan(app.buttons["dial-0"].frame.maxX, app.buttons["dial-2"].frame.minX)
    }

    func testRemote() {
        continueAfterFailure = false
        app.launch()
        XCTAssertTrue(app.buttons["satellites"].waitForExistence(timeout: 12))
        XCTAssertTrue(app.staticTexts["GeoLine"].exists)
        capture("clock")
        focus("satellites", .up, attempts: 2)
        select("satellites")
        XCTAssertTrue(app.buttons["sat-25544"].waitForExistence(timeout: 5))
        capture("satellites")
        focus("alerts", .down, attempts: 2)
        select("alerts")
        XCTAssertTrue(app.buttons["hams-local"].waitForExistence(timeout: 5))
        let alert = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'activation-'")).firstMatch
        if alert.waitForExistence(timeout: 4) {
            capture("Activations")
            remote.press(.down)
            remote.press(.select)
            XCTAssertTrue(app.buttons["alert-back"].waitForExistence(timeout: 5))
            capture("Activation preview")
            select("alert-back")
        }
        select("hams-local")
        XCTAssertEqual(app.buttons["hams-local"].value as? String, "On")
        select("hams-local")
        remote.press(.menu)
        XCTAssertTrue(app.buttons["sat-layer"].waitForExistence(timeout: 5))
        focus("sat-25544", .down, attempts: 2)
        select("sat-25544")
        XCTAssertTrue(app.buttons["sat-visible"].waitForExistence(timeout: 5))
        capture("ISS")
        if app.buttons["peak"].exists {
            focus("peak", .up, attempts: 3)
            select("peak")
            XCTAssertTrue(app.staticTexts["Above horizon"].waitForExistence(timeout: 5))
            capture("peak")
            select("peak")
        }
        remote.press(.menu)
        XCTAssertTrue(app.buttons["sat-layer"].waitForExistence(timeout: 4))
        remote.press(.menu)
        XCTAssertTrue(app.buttons["controls"].waitForExistence(timeout: 4))
        capture("restored")
        focus("satellites", .up, attempts: 2)
        focus("controls", .right, attempts: 2)
        select("controls")
        XCTAssertTrue(app.buttons["time"].waitForExistence(timeout: 4))
        capture("controls")
        focus("time", .up, attempts: 4)
        select("time")
        XCTAssertTrue(app.buttons["lapse"].waitForExistence(timeout: 4))
        focus("lapse", .up, attempts: 3)
        select("lapse")
        capture("time")
        XCTAssertTrue(app.buttons["lapse"].label.contains("Pause"))
        focus("live", .down, attempts: 2)
        select("live")
        remote.press(.menu)
        focus("layers", .down, attempts: 3)
        select("layers")
        XCTAssertTrue(app.buttons["City names"].waitForExistence(timeout: 5))
        capture("layers")
        remote.press(.menu)
        remote.press(.menu)
        XCTAssertTrue(app.buttons["dial-5"].waitForExistence(timeout: 5))
        remote.press(.down)
        focus("dial-5", .right, attempts: 6)
        select("dial-5")
        XCTAssertTrue(app.buttons["replace"].waitForExistence(timeout: 5))
        capture("city")
        focus("replace", .down, attempts: 3)
        select("replace")
        XCTAssertTrue(app.textFields["query"].waitForExistence(timeout: 5))
        capture("picker")
        focus("pick-Los Angeles", .down, attempts: 2)
        remote.press(.menu)
        XCTAssertTrue(app.buttons["replace"].waitForExistence(timeout: 5))
        remote.press(.menu)
        XCTAssertTrue(app.buttons["satellites"].waitForExistence(timeout: 5))
    }
}
