import AppKit
import Combine
import PlumaCore
import UniformTypeIdentifiers

@MainActor
final class CompressionSession: ObservableObject {
    @Published var level: CompressionLevel = .balanced
    @Published var isDropTarget = false
    @Published private(set) var inputs: [URL] = []
    @Published private(set) var results: [BatchResult] = []
    @Published private(set) var report: BatchReport?
    @Published private(set) var isCancelling = false
    @Published private(set) var isRunning = false
    private var worker: Task<BatchReport, Never>?
    private var pickerOpen = false

    func chooseFiles() {
        guard !isRunning, !pickerOpen else { return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        panel.allowsMultipleSelection = true
        panel.canChooseDirectories = false
        panel.prompt = L10n.string("action.choose")
        pickerOpen = true
        let didChoose: (NSApplication.ModalResponse) -> Void = { [weak self] response in
            guard let self else { return }
            pickerOpen = false
            if response == .OK { start(panel.urls) }
        }
        if let window = NSApp.keyWindow {
            panel.beginSheetModal(for: window, completionHandler: didChoose)
        } else {
            panel.begin(completionHandler: didChoose)
        }
    }

    @discardableResult
    func start(_ urls: [URL]) -> Bool {
        guard !isRunning, !pickerOpen else { return false }
        var seen = Set<URL>()
        let files = urls.filter(\.isFileURL).map(\.standardizedFileURL).filter { seen.insert($0).inserted }
        guard !files.isEmpty else { return false }
        isRunning = true
        isCancelling = false
        inputs = files
        results = []
        report = nil
        let selected = level
        let task = Task.detached(priority: .userInitiated) { [weak self] in
            await PDFCompressor().compressBatch(files, level: selected) { [weak self] result in
                await self?.receive(result)
            }
        }
        worker = task
        Task { [weak self] in
            let finished = await task.value
            guard let self else { return }
            report = finished
            isRunning = false
            isCancelling = false
            worker = nil
        }
        return true
    }

    func cancel() {
        guard isRunning, !isCancelling else { return }
        isCancelling = true
        worker?.cancel()
    }

    private func receive(_ result: BatchResult) {
        results.append(result)
    }
}
