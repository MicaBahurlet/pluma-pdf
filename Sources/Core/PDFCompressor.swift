import Darwin
import Foundation
import PDFKit

public enum CompressionError: Error, Equatable, Sendable {
    case unreadable, invalidPDF, encryptedPDF, cannotSave, cannotPreservePages
}

public struct CompressedPDF: Equatable, Sendable {
    public let url: URL
    public let originalBytes: Int64
    public let compressedBytes: Int64

    public var savingsPercent: Double {
        100 * Double(originalBytes - compressedBytes) / Double(originalBytes)
    }
}

public enum CompressionOutcome: Equatable, Sendable {
    case saved(CompressedPDF)
    case noReduction(originalBytes: Int64)
}

public struct BatchResult: Sendable {
    public let input: URL
    public let outcome: Result<CompressionOutcome, CompressionError>
}

public struct BatchReport: Sendable {
    public let results: [BatchResult]
    public let cancelledCount: Int
}

public struct PDFCompressor: Sendable {
    public init() {}

    /// Compresses one PDF synchronously. Call on a background task from UI code.
    public func compress(_ input: URL, level: CompressionLevel) throws -> CompressionOutcome {
        try autoreleasepool {
            try Task.checkCancellation()
            let originalBytes: Int64
            do {
                guard input.isFileURL,
                      try input.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true,
                      FileManager.default.isReadableFile(atPath: input.path) else {
                    throw CompressionError.unreadable
                }
                originalBytes = try size(of: input)
            } catch {
                throw CompressionError.unreadable
            }
            guard originalBytes > 0, let document = PDFDocument(url: input) else {
                throw CompressionError.invalidPDF
            }
            // PDFKit opens some encrypted PDFs with an empty user password
            // automatically. Never rewrite even these as unprotected files.
            guard !document.isEncrypted, !document.isLocked else {
                throw CompressionError.encryptedPDF
            }
            guard document.pageCount > 0 else { throw CompressionError.invalidPDF }
            try Task.checkCancellation()

            let folder = input.deletingLastPathComponent()
            let staging = folder.appendingPathComponent(".pluma-\(UUID().uuidString)", isDirectory: true)
            let temporaryPDF = staging.appendingPathComponent("output.pdf")
            do {
                try FileManager.default.createDirectory(
                    at: staging, withIntermediateDirectories: false,
                    attributes: [.posixPermissions: 0o700]
                )
            } catch {
                throw CompressionError.cannotSave
            }
            defer { try? FileManager.default.removeItem(at: staging) }
            let compressedBytes: Int64
            do {
                guard let filter = level.makeFilter(),
                      document.write(to: temporaryPDF, withOptions: [CompressionLevel.quartzFilterOption: filter]) else {
                    throw CompressionError.cannotSave
                }
                compressedBytes = try size(of: temporaryPDF)
                guard compressedBytes > 0 else { throw CompressionError.cannotSave }
            } catch {
                throw CompressionError.cannotSave
            }
            try Task.checkCancellation()
            guard compressedBytes < originalBytes else {
                return .noReduction(originalBytes: originalBytes)
            }
            try confirmPreservation(original: document, output: temporaryPDF)
            let published = try publish(temporaryPDF, beside: input)
            return .saved(CompressedPDF(url: published, originalBytes: originalBytes, compressedBytes: compressedBytes))
        }
    }

    public func compressBatch(
        _ inputs: [URL], level: CompressionLevel,
        onResult: @Sendable (BatchResult) async -> Void = { _ in }
    ) async -> BatchReport {
        var results: [BatchResult] = []
        for input in inputs {
            let outcome: Result<CompressionOutcome, CompressionError>
            do {
                try Task.checkCancellation()
                outcome = .success(try compress(input, level: level))
            } catch is CancellationError {
                break
            } catch let error as CompressionError {
                outcome = .failure(error)
            } catch {
                outcome = .failure(.cannotSave)
            }
            let result = BatchResult(input: input, outcome: outcome)
            results.append(result)
            await onResult(result)
        }
        return BatchReport(results: results, cancelledCount: inputs.count - results.count)
    }

    private func confirmPreservation(original: PDFDocument, output: URL) throws {
        guard let compressed = PDFDocument(url: output), compressed.pageCount == original.pageCount else {
            throw CompressionError.cannotPreservePages
        }
        for index in 0..<original.pageCount {
            try Task.checkCancellation()
            let preserved = autoreleasepool {
                guard let before = original.page(at: index), let after = compressed.page(at: index) else {
                    return false
                }
                return before.bounds(for: .mediaBox) == after.bounds(for: .mediaBox)
                    && before.bounds(for: .cropBox) == after.bounds(for: .cropBox)
                    && before.rotation == after.rotation
                    && (before.string ?? "") == (after.string ?? "")
            }
            guard preserved else { throw CompressionError.cannotPreservePages }
        }
    }

    private func size(of url: URL) throws -> Int64 {
        let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
        guard let size = attributes[.size] as? NSNumber else { throw CompressionError.unreadable }
        return size.int64Value
    }

    private func publish(_ temporaryPDF: URL, beside input: URL) throws -> URL {
        let folder = input.deletingLastPathComponent()
        let stem = input.deletingPathExtension().lastPathComponent
        for index in 1...100_000 {
            try Task.checkCancellation()
            let suffix = index == 1 ? "-pluma.pdf" : "-pluma-\(index).pdf"
            // Keep space for the suffix on filesystems with a 255-byte name limit.
            var base = ""
            for character in stem {
                let piece = String(character)
                if base.utf8.count + piece.utf8.count + suffix.utf8.count > 240 { break }
                base += piece
            }
            let target = folder.appendingPathComponent((base.isEmpty ? "PDF" : base) + suffix)
            let writeError = temporaryPDF.withUnsafeFileSystemRepresentation { source in
                target.withUnsafeFileSystemRepresentation { destination in
                    guard let source, let destination else { return EINVAL }
                    return renamex_np(source, destination, UInt32(RENAME_EXCL)) == 0 ? 0 : errno
                }
            }
            // Atomic and exclusive: competing jobs, aliases and dangling symlinks
            // can never cause Pluma to replace an existing destination.
            if writeError == 0 { return target }
            guard writeError == EEXIST else { throw CompressionError.cannotSave }
        }
        throw CompressionError.cannotSave
    }
}
