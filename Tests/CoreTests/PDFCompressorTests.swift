import CoreGraphics
import Foundation
import PDFKit
import Testing
@testable import PlumaCore

@Test func invalidInputAndMissingFile() throws {
    let folder = try PDFFixtures.tempDirectory()
    defer { try? FileManager.default.removeItem(at: folder) }
    let invalid = folder.appendingPathComponent("invalid.pdf")
    try Data("not a PDF".utf8).write(to: invalid)
    let empty = folder.appendingPathComponent("empty.pdf")
    try Data().write(to: empty)
    let compressor = PDFCompressor()
    #expect(throws: CompressionError.invalidPDF) { try compressor.compress(invalid, level: .balanced) }
    #expect(throws: CompressionError.invalidPDF) { try compressor.compress(empty, level: .balanced) }
    #expect(throws: CompressionError.unreadable) {
        try compressor.compress(folder.appendingPathComponent("missing.pdf"), level: .balanced)
    }
    #expect(try filenames(folder) == ["invalid.pdf", "empty.pdf"])
}

@Test(arguments: [true, false])
func refusesBothLockedAndOwnerOnlyEncryption(hasUserPassword: Bool) throws {
    let folder = try PDFFixtures.tempDirectory()
    defer { try? FileManager.default.removeItem(at: folder) }
    let input = folder.appendingPathComponent("private.pdf")
    var options = [kCGPDFContextOwnerPassword as String: "test-owner-secret"]
    if hasUserPassword { options[kCGPDFContextUserPassword as String] = "test-user-secret" }
    try PDFFixtures.make(input, style: .textOnly, options: options as CFDictionary)
    let document = try #require(PDFDocument(url: input))
    #expect(document.isEncrypted)
    #expect(document.isLocked == hasUserPassword)
    let before = try Data(contentsOf: input)
    #expect(throws: CompressionError.encryptedPDF) { try PDFCompressor().compress(input, level: .balanced) }
    #expect(try Data(contentsOf: input) == before)
    #expect(try filenames(folder) == ["private.pdf"])
}

@Test(arguments: CompressionLevel.allCases)
func skipsOutputForAlreadyCompactPDF(level: CompressionLevel) throws {
    let folder = try PDFFixtures.tempDirectory()
    defer { try? FileManager.default.removeItem(at: folder) }
    let input = folder.appendingPathComponent("compact.pdf")
    let data = PDFFixtures.minimalVectorPDF()
    try data.write(to: input)
    let compact = try #require(PDFDocument(url: input))
    #expect(compact.pageCount == 1)
    #expect(try PDFCompressor().compress(input, level: level) == .noReduction(originalBytes: Int64(data.count)))
    #expect(try filenames(folder) == ["compact.pdf"])
    #expect(try Data(contentsOf: input) == data)
}

@Test func concurrentJobsNeverOverwriteExistingFileOrDanglingSymlink() async throws {
    let folder = try PDFFixtures.tempDirectory()
    defer { try? FileManager.default.removeItem(at: folder) }
    let input = folder.appendingPathComponent("diseño.pdf")
    let occupied = folder.appendingPathComponent("diseño-pluma.pdf")
    let dangling = folder.appendingPathComponent("diseño-pluma-2.pdf")
    let marker = Data("existing".utf8)
    try PDFFixtures.make(input)
    try marker.write(to: occupied)
    try FileManager.default.createSymbolicLink(atPath: dangling.path, withDestinationPath: "no-such-file.pdf")
    async let first = Task.detached { try PDFCompressor().compress(input, level: .balanced) }.value
    async let second = Task.detached { try PDFCompressor().compress(input, level: .smallest) }.value
    let outcomes = try await [first, second]
    let results = outcomes.compactMap { outcome -> String? in
        if case let .saved(result) = outcome { result.url.lastPathComponent } else { nil }
    }
    #expect(Set(results) == ["diseño-pluma-3.pdf", "diseño-pluma-4.pdf"])
    #expect(try Data(contentsOf: occupied) == marker)
    #expect(try FileManager.default.destinationOfSymbolicLink(atPath: dangling.path) == "no-such-file.pdf")
    #expect(try filenames(folder) == Set(results + [input.lastPathComponent, occupied.lastPathComponent, dangling.lastPathComponent]))
}

@Test func batchContinuesAfterErrorsAndCancellationKeepsOnlyFinishedOutputs() async throws {
    let folder = try PDFFixtures.tempDirectory()
    defer { try? FileManager.default.removeItem(at: folder) }
    let missing = folder.appendingPathComponent("missing.pdf")
    let first = folder.appendingPathComponent("finished.pdf")
    let pending = folder.appendingPathComponent("pending.pdf")
    try PDFFixtures.make(first)
    try Data(contentsOf: first).write(to: pending)
    let report = await Task.detached {
        await PDFCompressor().compressBatch([missing, first, pending], level: .smallest) { result in
            if case .success(.saved) = result.outcome {
                withUnsafeCurrentTask { $0?.cancel() }
            }
        }
    }.value
    #expect(report.cancelledCount == 1)
    #expect(report.results.map(\.input) == [missing, first])
    #expect(report.results.first?.outcome == .failure(.unreadable))
    if case .success(.saved) = report.results.last?.outcome {} else {
        Issue.record("Expected to keep the PDF completed before cancellation")
    }
    #expect(try filenames(folder) == ["finished.pdf", "pending.pdf", "finished-pluma.pdf"])
}

@Test func cancellationBeforeFirstFileDoesNotOpenSource() async {
    let missing = URL(fileURLWithPath: "/nonexistent-pluma-test.pdf")
    let report = await Task.detached {
        withUnsafeCurrentTask { $0?.cancel() }
        return await PDFCompressor().compressBatch([missing], level: .balanced)
    }.value
    #expect(report.cancelledCount == 1)
    #expect(report.results.isEmpty)
}

private func filenames(_ folder: URL) throws -> Set<String> {
    try Set(FileManager.default.contentsOfDirectory(atPath: folder.path))
}
