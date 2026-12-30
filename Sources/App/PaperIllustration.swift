import SwiftUI

struct PaperIllustration: View {
    let compact: Bool
    let moving: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: !moving || reduceMotion)) { tick in
            let phase = moving && !reduceMotion ? sin(tick.date.timeIntervalSinceReferenceDate * 1.65) : 0
            artwork(phase: phase)
        }
        .frame(width: compact ? 130 : 324, height: compact ? 94 : 259)
    }

    private func artwork(phase: Double) -> some View {
        let dark = colorScheme == .dark
        let rust = Color(hex: dark ? 0xf6a188 : 0xb95148)
        return ZStack {
            Ellipse()
                .fill(RadialGradient(colors: [rust.opacity(0.20), .clear], center: .center, startRadius: 8, endRadius: 127))
                .frame(width: 290, height: 224)
                .offset(y: -14)
            Circle()
                .strokeBorder(rust.opacity(0.21), style: StrokeStyle(lineWidth: 0.8, dash: [2, 5]))
                .frame(width: 224, height: 224)
                .offset(y: -13)
            Circle()
                .strokeBorder(rust.opacity(0.13), lineWidth: 1)
                .frame(width: 191, height: 191)
                .offset(y: -13)
            Ellipse()
                .fill((dark ? Color.black : Color(hex: 0xae5548)).opacity(0.27))
                .frame(width: 108 - phase * 7, height: 13)
                .blur(radius: 9)
                .offset(y: 103)

            HStack(spacing: 156 - phase * 8) {
                Image(systemName: "arrow.right")
                Image(systemName: "arrow.left")
            }
            .font(.system(size: 19, weight: .medium))
            .foregroundStyle(rust)
            .offset(y: -6)

            ZStack {
                RoundedRectangle(cornerRadius: 17)
                    .fill(LinearGradient(colors: [Color(hex: 0xf58873), Color(hex: 0xb74a48)],
                                         startPoint: .topLeading, endPoint: .bottomTrailing))
                    .frame(width: 104, height: 140)
                    .rotationEffect(.degrees(11))
                    .offset(x: 10, y: 7)
                FrontSheet()
                    .frame(width: 112, height: 147)
                    .rotationEffect(.degrees(-8))
            }
            .shadow(color: Color(hex: 0x6a2d32).opacity(dark ? 0.55 : 0.25), radius: 11, x: 2, y: 11)
            .rotationEffect(.degrees(phase * 2))
            .offset(y: -13 + phase * 6)

            Circle().fill(rust.opacity(0.58)).frame(width: 6, height: 6).offset(x: -74, y: -96)
            Circle().fill(rust.opacity(0.62)).frame(width: 4, height: 4).offset(x: 89, y: 57)
            Image(systemName: "plus")
                .font(.system(size: 10, weight: .medium))
                .foregroundStyle(rust.opacity(0.8))
                .offset(x: 94, y: -65)
        }
        .frame(width: 324, height: 259)
        .scaleEffect(compact ? 0.37 : 1)
    }
}

private struct FrontSheet: View {
    var body: some View {
        ZStack {
            SheetOutline()
                .fill(LinearGradient(colors: [Color(hex: 0xfffff7), Color(hex: 0xffddc6)],
                                     startPoint: .topLeading, endPoint: .bottomTrailing))
            SheetOutline()
                .strokeBorder(Color(hex: 0xd78070).opacity(0.38))
            Path { p in
                p.move(to: CGPoint(x: 77, y: 0))
                p.addLine(to: CGPoint(x: 77, y: 26))
                p.addQuadCurve(to: CGPoint(x: 86, y: 35), control: CGPoint(x: 77, y: 35))
                p.addLine(to: CGPoint(x: 112, y: 35))
                p.closeSubpath()
            }
            .fill(Color(hex: 0xffc7b1))
            Path { p in
                p.move(to: CGPoint(x: 85, y: 48))
                p.addCurve(to: CGPoint(x: 48, y: 102), control1: CGPoint(x: 83, y: 79),
                           control2: CGPoint(x: 74, y: 99))
                p.addLine(to: CGPoint(x: 42, y: 91))
                p.addCurve(to: CGPoint(x: 85, y: 48), control1: CGPoint(x: 49, y: 71),
                           control2: CGPoint(x: 67, y: 54))
            }
            .fill(LinearGradient(colors: [Color(hex: 0xf5816b), Color(hex: 0xa43d40)],
                                 startPoint: .topLeading, endPoint: .bottomTrailing))
            Path { p in
                p.move(to: CGPoint(x: 36, y: 112))
                p.addQuadCurve(to: CGPoint(x: 73, y: 65), control: CGPoint(x: 50, y: 89))
            }
            .stroke(Color(hex: 0x8c333a), style: StrokeStyle(lineWidth: 3.2, lineCap: .round))
            Path { p in
                p.move(to: CGPoint(x: 16, y: 122))
                p.addLine(to: CGPoint(x: 60, y: 122))
                p.move(to: CGPoint(x: 16, y: 130))
                p.addLine(to: CGPoint(x: 47, y: 130))
            }
            .stroke(Color(hex: 0xca8071).opacity(0.5), style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
        }
    }
}

private struct SheetOutline: InsettableShape {
    var insetAmount = 0.0
    func path(in rect: CGRect) -> Path {
        let r = rect.insetBy(dx: insetAmount, dy: insetAmount)
        return Path { p in
            p.move(to: CGPoint(x: r.minX + 14, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX - 35, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX, y: r.minY + 35))
            p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - 14))
            p.addQuadCurve(to: CGPoint(x: r.maxX - 14, y: r.maxY), control: CGPoint(x: r.maxX, y: r.maxY))
            p.addLine(to: CGPoint(x: r.minX + 14, y: r.maxY))
            p.addQuadCurve(to: CGPoint(x: r.minX, y: r.maxY - 14), control: CGPoint(x: r.minX, y: r.maxY))
            p.addLine(to: CGPoint(x: r.minX, y: r.minY + 14))
            p.addQuadCurve(to: CGPoint(x: r.minX + 14, y: r.minY), control: CGPoint(x: r.minX, y: r.minY))
            p.closeSubpath()
        }
    }

    func inset(by amount: CGFloat) -> SheetOutline {
        SheetOutline(insetAmount: insetAmount + amount)
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(
            red: Double((hex >> 16) & 255) / 255,
            green: Double((hex >> 8) & 255) / 255,
            blue: Double(hex & 255) / 255
        )
    }
}
