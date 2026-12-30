import CoreGraphics
import CoreText
import Foundation

enum PDFFixtures {
    enum Style {
        case illustrated, searchableScan, textOnly
    }

    static func tempDirectory() throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("PlumaTests-\(UUID())")
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: false)
        return url
    }

    static func minimalVectorPDF() -> Data {
        let stream = "0 0 0 rg 10 10 30 30 re f\n"
        let objects = [
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>",
            "<< /Length \(stream.utf8.count) >>\nstream\n\(stream)endstream",
        ]
        var pdf = "%PDF-1.4\n"
        var offsets: [Int] = []
        for (index, object) in objects.enumerated() {
            offsets.append(pdf.utf8.count)
            pdf += "\(index + 1) 0 obj\n\(object)\nendobj\n"
        }
        let xref = pdf.utf8.count
        pdf += "xref\n0 5\n0000000000 65535 f \n"
        for offset in offsets { pdf += String(format: "%010d 00000 n \n", offset) }
        pdf += "trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n\(xref)\n%%EOF\n"
        return Data(pdf.utf8)
    }

    static func make(_ url: URL, style: Style = .illustrated, options: CFDictionary? = nil) throws {
        var box = CGRect(x: 0, y: 0, width: 612, height: 792)
        guard let context = CGContext(url as CFURL, mediaBox: &box, options) else {
            throw CocoaError(.fileWriteUnknown)
        }
        let pages = style == .textOnly ? 1 : 2
        let photo = style == .textOnly ? nil : try image(style: style)
        for index in 1...pages {
            context.beginPDFPage(nil)
            if let photo {
                let rect = style == .searchableScan ? box.insetBy(dx: 20, dy: 20)
                    : CGRect(x: 36, y: 150, width: 540, height: 360)
                context.draw(photo, in: rect)
            }
            context.textMatrix = .identity
            context.textPosition = CGPoint(x: 58, y: 680)
            context.setTextDrawingMode(style == .searchableScan ? .invisible : .fill)
            let font = CTFontCreateWithName("Helvetica" as CFString, 24, nil)
            let specimen = NSAttributedString(
                string: "Pluma selectable text — page \(index)",
                attributes: [NSAttributedString.Key(kCTFontAttributeName as String): font]
            )
            CTLineDraw(CTLineCreateWithAttributedString(specimen), context)
            context.endPDFPage()
        }
        context.closePDF()
    }

    private static func image(style: Style) throws -> CGImage {
        let width = style == .searchableScan ? 2200 : 2400
        let height = style == .searchableScan ? 2880 : 1600
        var pixels = Data(count: width * height * 3)
        pixels.withUnsafeMutableBytes { rawBuffer in
            let bytes = rawBuffer.bindMemory(to: UInt8.self)
            var noise: UInt32 = 19
            for y in 0..<height {
                for x in 0..<width {
                    noise = 1_664_525 &* noise &+ 1_013_904_223
                    let grain = Int(noise >> 27)
                    let offset = (y * width + x) * 3
                    if style == .searchableScan {
                        let ink = y % 92 < 9 && x % 164 < 132 && x > 110 && x < width - 190
                        let value = UInt8(ink ? 48 + grain : 218 + grain)
                        bytes[offset] = value
                        bytes[offset + 1] = value
                        bytes[offset + 2] = value - 8
                    } else {
                        bytes[offset] = UInt8(25 + 175 * x / width + grain)
                        bytes[offset + 1] = UInt8(40 + 140 * y / height + grain)
                        bytes[offset + 2] = UInt8(75 + 110 * (x + y) / (width + height) + grain)
                    }
                }
            }
        }
        guard let provider = CGDataProvider(data: pixels as CFData),
              let image = CGImage(
                width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 24,
                bytesPerRow: width * 3, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
                provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent
              ) else { throw CocoaError(.fileWriteUnknown) }
        return image
    }
}
