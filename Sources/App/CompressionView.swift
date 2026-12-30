import AppKit
import PlumaCore
import SwiftUI

struct CompressionView: View {
    @StateObject private var session: CompressionSession
    @Environment(\.colorScheme) private var colorScheme

    init(session: @autoclosure @escaping () -> CompressionSession = CompressionSession()) {
        _session = StateObject(wrappedValue: session())
    }

    private var isDark: Bool { colorScheme == .dark }
    private var hasBatch: Bool { session.isRunning || session.report != nil }
    private var accent: Color { isDark ? Color(hex: 0xffae95) : Color(hex: 0x9f3c35) }

    var body: some View {
        VStack(spacing: 0) {
            header
            if hasBatch {
                batchContent
            } else {
                welcome
            }
            footer
        }
        .padding(.horizontal, 34)
        .frame(minWidth: 536, idealWidth: 584, minHeight: 610, idealHeight: 680)
        .background {
            LinearGradient(
                colors: isDark ? [Color(hex: 0x31201f), Color(hex: 0x211819)]
                    : [Color(hex: 0xfff4e8), Color(hex: 0xfffbf7)],
                startPoint: .topLeading, endPoint: .bottomTrailing
            )
        }
        .contentShape(Rectangle())
        .dropDestination(for: URL.self) { urls, _ in
            session.start(urls)
        } isTargeted: { hovering in
            session.isDropTarget = hovering
        }
        .overlay {
            if session.isDropTarget && !session.isRunning {
                RoundedRectangle(cornerRadius: 16)
                    .strokeBorder(accent, style: StrokeStyle(lineWidth: 2, dash: [7, 5]))
                    .background(accent.opacity(0.06), in: RoundedRectangle(cornerRadius: 16))
                    .padding(8)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
        .onDisappear { session.cancel() }
    }

    private var header: some View {
        HStack {
            HStack(spacing: 8) {
                Image(systemName: "arrow.down.right.and.arrow.up.left")
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(accent)
                    .frame(width: 26, height: 26)
                    .background(accent.opacity(0.11), in: RoundedRectangle(cornerRadius: 8))
                    .accessibilityHidden(true)
                Text("Pluma")
                    .font(.system(size: 20, weight: .semibold, design: .serif))
            }
            Spacer()
            L10n.text("app.category")
                .font(.system(size: 10, weight: .semibold, design: .monospaced))
                .tracking(1.7)
                .foregroundStyle(accent)
        }
        .padding(.top, 19)
        .padding(.bottom, 14)
    }

    private var welcome: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 4)
            PaperIllustration(compact: false, moving: true)
                .accessibilityHidden(true)
            L10n.text(session.isDropTarget ? "home.dropNow" : "home.title")
                .font(.system(size: 45, weight: .regular, design: .serif))
                .tracking(-1.6)
                .accessibilityAddTraits(.isHeader)
            L10n.text("home.subtitle")
                .font(.system(size: 14))
                .foregroundStyle(.secondary)
                .padding(.top, 8)
            chooseButton(key: "action.choose")
                .padding(.top, 25)
            levelPicker
                .padding(.top, 25)
            Spacer(minLength: 14)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var levelPicker: some View {
        VStack(spacing: 8) {
            HStack(spacing: 2) {
                ForEach(CompressionLevel.allCases, id: \.self) { option in
                    let selected = session.level == option
                    Button {
                        session.level = option
                    } label: {
                        L10n.text(option.titleKey)
                            .font(.system(size: 12, weight: selected ? .semibold : .medium))
                            .foregroundStyle(selected ? accent : .secondary)
                            .padding(.horizontal, 13)
                            .padding(.vertical, 8)
                            .background {
                                if selected {
                                    Capsule().fill(accent.opacity(0.14))
                                }
                            }
                            .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selected ? .isSelected : [])
                    .help(L10n.string(option.detailKey))
                }
            }
            .padding(4)
            .background(.primary.opacity(0.04), in: Capsule())
            .overlay { Capsule().strokeBorder(.primary.opacity(0.08)) }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(L10n.string("level.title"))
            Text(L10n.string(session.level.detailKey))
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }

    private func chooseButton(key: LocalizedStringKey) -> some View {
        Button(action: session.chooseFiles) {
            Label {
                L10n.text(key)
            } icon: {
                Image(systemName: "plus")
                    .font(.system(size: 12, weight: .semibold))
            }
        }
        .buttonStyle(PlumaButtonStyle(dark: isDark))
        .keyboardShortcut(.defaultAction)
    }

    private var batchContent: some View {
        VStack(spacing: 14) {
            VStack(spacing: 5) {
                PaperIllustration(compact: true, moving: session.isRunning)
                    .accessibilityHidden(true)
                L10n.text(session.isRunning ? "batch.processing" : "batch.done")
                    .font(.system(size: 32, design: .serif))
                    .accessibilityAddTraits(.isHeader)
                Text(batchSummary)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)

            if session.isRunning {
                VStack(spacing: 7) {
                    ProgressView(value: Double(session.results.count), total: Double(session.inputs.count))
                        .tint(accent)
                        .accessibilityLabel(batchSummary)
                    if let current = session.inputs.dropFirst(session.results.count).first {
                        Text(current.lastPathComponent)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                }
            }

            if !session.results.isEmpty {
                ScrollView {
                    LazyVStack(spacing: 7) {
                        ForEach(session.results, id: \.input) { result in
                            resultRow(result)
                        }
                    }
                }
                .defaultScrollAnchor(.top)
                .frame(maxHeight: .infinity)
            } else {
                Spacer(minLength: 0)
            }

            if session.isRunning {
                Button {
                    session.cancel()
                } label: {
                    L10n.text(session.isCancelling ? "action.cancelling" : "action.cancel")
                }
                .disabled(session.isCancelling)
                .keyboardShortcut(.cancelAction)
            } else {
                levelPicker
                chooseButton(key: "action.more")
            }
        }
        .padding(.bottom, 15)
    }

    private var batchSummary: String {
        if session.isRunning {
            return L10n.string("batch.progress", session.results.count, session.inputs.count)
        }
        if let report = session.report, report.cancelledCount > 0 {
            return L10n.string("batch.cancelled", report.cancelledCount)
        }
        return L10n.string("batch.review")
    }

    private func resultRow(_ result: BatchResult) -> some View {
        HStack(spacing: 10) {
            Image(systemName: result.symbol)
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(accent)
                .frame(width: 25)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(result.input.lastPathComponent)
                    .font(.system(size: 13, weight: .semibold))
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .help(result.input.lastPathComponent)
                Text(result.detail)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                    .monospacedDigit()
            }
            Spacer(minLength: 0)
            if case let .success(.saved(file)) = result.outcome {
                Button {
                    NSWorkspace.shared.activateFileViewerSelecting([file.url])
                } label: {
                    L10n.text("action.finder")
                }
                .controlSize(.small)
                .fixedSize(horizontal: true, vertical: false)
                .help(file.url.lastPathComponent)
            }
        }
        .padding(10)
        .background(.primary.opacity(0.045), in: RoundedRectangle(cornerRadius: 11))
    }

    private var footer: some View {
        VStack(spacing: 0) {
            Rectangle().fill(.primary.opacity(0.10)).frame(height: 1)
            HStack {
                Label {
                    L10n.text("privacy.local")
                } icon: {
                    Image(systemName: "lock")
                        .accessibilityHidden(true)
                }
                .font(.footnote)
                .foregroundStyle(.secondary)
                Spacer()
                AuthorLink()
                    .foregroundStyle(accent)
            }
            .padding(.vertical, 15)
        }
    }
}

private struct PlumaButtonStyle: ButtonStyle {
    let dark: Bool
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 14, weight: .semibold))
            .foregroundStyle(dark ? Color(hex: 0x2a1c1c) : .white)
            .padding(.horizontal, 23)
            .padding(.vertical, 11)
            .background(dark ? Color(hex: 0xffe6d8) : Color(hex: 0x1d1819), in: Capsule())
            .opacity(configuration.isPressed ? 0.80 : 1)
    }
}

private extension CompressionLevel {
    var titleKey: LocalizedStringKey {
        switch self {
        case .highQuality: "level.high"
        case .balanced: "level.balanced"
        case .smallest: "level.small"
        }
    }

    var detailKey: String { "level.detail.\(rawValue)" }
}

private extension BatchResult {
    var symbol: String {
        switch outcome {
        case .success(.saved): "checkmark.circle"
        case .success(.noReduction): "equal.circle"
        case .failure: "exclamationmark.circle"
        }
    }

    var detail: String {
        let bytes = { ByteCountFormatter.string(fromByteCount: $0, countStyle: .file) }
        switch outcome {
        case let .success(.saved(file)):
            let percent = (file.savingsPercent / 100).formatted(.percent.precision(.fractionLength(0...2)))
            return L10n.string("result.saved", bytes(file.originalBytes), bytes(file.compressedBytes), percent)
        case let .success(.noReduction(originalBytes)):
            return L10n.string("result.unchanged", bytes(originalBytes))
        case let .failure(error):
            switch error {
            case .unreadable: return L10n.string("error.read")
            case .invalidPDF: return L10n.string("error.invalid")
            case .encryptedPDF: return L10n.string("error.encrypted")
            case .cannotSave: return L10n.string("error.save")
            case .cannotPreservePages: return L10n.string("error.preserve")
            }
        }
    }
}
