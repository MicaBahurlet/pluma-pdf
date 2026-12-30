import AppKit
import SwiftUI

@main
struct PlumaApp: App {
    @Environment(\.openWindow) private var openWindow

    var body: some Scene {
        Window("Pluma", id: "main") {
            CompressionView()
        }
        .defaultPosition(.center)
        .defaultSize(width: 584, height: 680)
        .windowResizability(.contentSize)
        .commands {
            CommandGroup(replacing: .appInfo) {
                Button(L10n.string("about.title")) {
                    openWindow(id: "about")
                }
            }
        }

        Window(L10n.string("about.title"), id: "about") {
            AboutView()
        }
        .windowResizability(.contentSize)
        .defaultPosition(.center)
        .commandsRemoved()
    }
}

enum L10n {
    // The packaged .app places the SwiftPM bundle in Contents/Resources.
    static let bundle = Bundle.main.url(forResource: "Pluma_PlumaApp", withExtension: "bundle")
        .flatMap { Bundle(url: $0) } ?? Bundle.module
    static let portfolio = URL(string: "https://micaela-bahurlet.vercel.app/")!

    static func text(_ key: LocalizedStringKey) -> Text {
        Text(key, bundle: bundle)
    }

    static func string(_ key: String, _ arguments: CVarArg...) -> String {
        let format = bundle.localizedString(forKey: key, value: nil, table: nil)
        return arguments.isEmpty ? format : String(format: format, locale: .current, arguments: arguments)
    }
}

private struct AboutView: View {
    private var version: String {
        Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.1.1"
    }

    var body: some View {
        VStack(spacing: 12) {
            if Bundle.main.infoDictionary?["CFBundleIconFile"] != nil {
                Image(nsImage: NSApp.applicationIconImage)
                    .resizable()
                    .frame(width: 88, height: 88)
                    .accessibilityHidden(true)
            } else {
                PaperIllustration(compact: true, moving: false)
                    .accessibilityHidden(true)
            }
            Text("Pluma").font(.system(.largeTitle, design: .serif).bold())
            Text(L10n.string("about.version", version))
                .font(.subheadline)
                .foregroundStyle(.secondary)
            L10n.text("about.description")
                .multilineTextAlignment(.center)
            AuthorLink()
                .padding(.top, 8)
        }
        .padding(28)
        .frame(width: 344)
    }
}

struct AuthorLink: View {
    var body: some View {
        Link(destination: L10n.portfolio) {
            HStack(spacing: 5) {
                L10n.text("credit.author")
                Image(systemName: "arrow.up.right")
                    .font(.system(size: 8, weight: .semibold))
                    .accessibilityHidden(true)
            }
        }
        .font(.footnote)
    }
}
