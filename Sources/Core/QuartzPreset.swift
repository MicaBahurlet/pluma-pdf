import PDFKit
import Quartz

public enum CompressionLevel: String, CaseIterable, Sendable {
    case highQuality, balanced, smallest

    private var settings: (dpi: Int, pixels: Int, quality: Double) {
        switch self {
        case .highQuality: (220, 3200, 0.88)
        case .balanced: (150, 2200, 0.73)
        case .smallest: (96, 1440, 0.52)
        }
    }

    func makeFilter() -> QuartzFilter? {
        let (dpi, pixels, quality) = settings
        // Same property structure as macOS's Reduce File Size filter. PDFKit
        // applies it to embedded images without flattening the page to a bitmap.
        return QuartzFilter(properties: [
            "Name": "Pluma \(rawValue)",
            "FilterType": 1,
            "Domains": ["Applications": true],
            "FilterData": ["ColorSettings": ["ImageSettings": [
                "ImageCompression": "ImageJPEGCompress",
                "Compression Quality": quality,
                "ImageScaleSettings": [
                    "ImageResolution": dpi,
                    "ImageSizeMax": pixels,
                    "ImageSizeMin": 0,
                    "ImageScaleInterpolate": true,
                ],
            ]]],
        ])
    }

    static let quartzFilterOption = PDFDocumentWriteOption(rawValue: "QuartzFilter")
}
