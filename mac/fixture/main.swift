// FixtureApp: a small AppKit app for DeskAuto's end-to-end runs. It never activates itself, so Background-mode tests
// can check that the front app and the pointer are left alone. Every control logs what happened to stdout.
// Build: swiftc -O -o FixtureApp main.swift
import AppKit

final class Rows: NSObject, NSTableViewDataSource, NSTableViewDelegate {
    func numberOfRows(in tableView: NSTableView) -> Int { 50 }
    func tableView(_ tableView: NSTableView, objectValueFor tableColumn: NSTableColumn?, row: Int) -> Any? { "Row \(row + 1)" }
}

final class Fixture: NSObject, NSApplicationDelegate {
    var window: NSWindow!
    let rows = Rows()
    let search = NSSearchField(frame: NSRect(x: 20, y: 540, width: 300, height: 24))
    let password = NSSecureTextField(frame: NSRect(x: 20, y: 500, width: 300, height: 24))
    let notes = NSTextView(frame: NSRect(x: 0, y: 0, width: 400, height: 120))

    func applicationDidFinishLaunching(_ n: Notification) {
        window = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 900, height: 600), styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
        window.title = "FixtureApp"
        let v = window.contentView!
        search.placeholderString = "Search"
        search.setAccessibilityLabel("Search")
        v.addSubview(search)
        v.addSubview(button("Search", x: 330, y: 540, action: #selector(doSearch)))
        let send = button("Send", x: 420, y: 540, action: #selector(doSend))
        send.setAccessibilityIdentifier("fixture.send")
        v.addSubview(send)
        v.addSubview(button("More…", x: 510, y: 540, action: #selector(showPopover(_:))))
        password.placeholderString = "Password"
        password.setAccessibilityLabel("Password")
        v.addSubview(password)
        let scrollNotes = NSScrollView(frame: NSRect(x: 360, y: 380, width: 400, height: 120))
        notes.setAccessibilityLabel("Notes")
        scrollNotes.documentView = notes
        v.addSubview(scrollNotes)
        let table = NSTableView(frame: .zero)
        let col = NSTableColumn(identifier: NSUserInterfaceItemIdentifier("item"))
        col.title = "Item"
        col.width = 280
        table.addTableColumn(col)
        table.dataSource = rows
        table.delegate = rows
        table.setAccessibilityLabel("Items")
        let scroll = NSScrollView(frame: NSRect(x: 20, y: 20, width: 300, height: 460))
        scroll.documentView = table
        v.addSubview(scroll)
        window.orderFront(nil) // shown, never made key or front by itself
        buildMenu()
    }

    func button(_ title: String, x: CGFloat, y: CGFloat, action: Selector) -> NSButton {
        let b = NSButton(title: title, target: self, action: action)
        b.frame = NSRect(x: x, y: y, width: 80, height: 24)
        return b
    }

    func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem()
        appItem.submenu = NSMenu(title: "FixtureApp")
        appItem.submenu!.addItem(withTitle: "Quit FixtureApp", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        main.addItem(appItem)
        let fixture = NSMenuItem()
        let menu = NSMenu(title: "Fixture")
        let export = NSMenuItem(title: "Export", action: nil, keyEquivalent: "")
        export.submenu = NSMenu(title: "Export")
        export.submenu!.addItem(withTitle: "PDF…", action: #selector(doExport), keyEquivalent: "")
        menu.addItem(export)
        fixture.submenu = menu
        main.addItem(fixture)
        NSApp.mainMenu = main
    }

    @objc func doSearch() { print("SEARCH \(search.stringValue)"); fflush(stdout) }
    @objc func doSend() { print("SENT"); fflush(stdout) }
    @objc func doExport() { print("EXPORT PDF"); fflush(stdout) }
    @objc func showPopover(_ sender: NSButton) {
        let p = NSPopover()
        let vc = NSViewController()
        vc.view = NSView(frame: NSRect(x: 0, y: 0, width: 200, height: 80))
        let ok = NSButton(title: "Confirm", target: self, action: #selector(doConfirm))
        ok.frame = NSRect(x: 60, y: 25, width: 80, height: 24)
        vc.view.addSubview(ok)
        p.contentViewController = vc
        p.behavior = .transient
        p.show(relativeTo: sender.bounds, of: sender, preferredEdge: .maxY)
    }
    @objc func doConfirm() { print("CONFIRMED"); fflush(stdout) }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = Fixture()
app.delegate = delegate
app.run()
