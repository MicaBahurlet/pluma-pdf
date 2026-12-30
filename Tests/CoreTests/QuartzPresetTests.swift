import Foundation
import PDFKit
import Testing
@testable import PlumaCore

@Test(arguments: [PDFFixtures.Style.illustrated, .searchableScan])
func quartzPresetsPreserveTextAndYieldDistinctSizes(style: PDFFixtures.Style) throws {
    let directory = try PDFFixtures.tempDirectory()
    defer { try? FileManager.default.removeItem(at: directory) }
    let input = directory.appendingPathComponent("original.pdf")
    try PDFFixtures.make(input, style: style)
    let originalData = try Data(contentsOf: input)
    let original = try #require(PDFDocument(url: input))
    #expect(original.pageCount == 2)
    var previousSize = Int64(originalData.count)
    for level in CompressionLevel.allCases {
        let outcome = try PDFCompressor().compress(input, level: level)
        guard case let .saved(result) = outcome else {
            Issue.record("Expected a smaller output for \(style) / \(level)")
            return
        }
        let compressed = try #require(PDFDocument(url: result.url))
        #expect(result.originalBytes == originalData.count)
        #expect(result.compressedBytes < previousSize)
        #expect(try result.compressedBytes == Data(contentsOf: result.url).count)
        #expect(result.savingsPercent > 0)
        #expect(compressed.pageCount == original.pageCount)
        for index in 0..<original.pageCount {
            let before = try #require(original.page(at: index)?.string)
            #expect(before.contains("Pluma selectable text — page \(index + 1)"))
            #expect(compressed.page(at: index)?.string == before)
            #expect(compressed.page(at: index)?.selection(for: NSRange(location: 0, length: 5))?.string == "Pluma")
            #expect(compressed.page(at: index)?.bounds(for: .mediaBox) == original.page(at: index)?.bounds(for: .mediaBox))
        }
        previousSize = result.compressedBytes
    }
    #expect(try Data(contentsOf: input) == originalData)
}
