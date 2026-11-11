import SwiftUI
import UIKit
import Photos

enum NativeCanvasRatio: String, CaseIterable, Identifiable {
    case square = "1:1"
    case portrait = "3:4"
    case story = "9:16"

    var id: String { rawValue }

    var aspectRatio: CGFloat {
        switch self {
        case .square: return 1
        case .portrait: return 3.0 / 4.0
        case .story: return 9.0 / 16.0
        }
    }

    var exportSize: CGSize {
        switch self {
        case .square: return CGSize(width: 1080, height: 1080)
        case .portrait: return CGSize(width: 1080, height: 1440)
        case .story: return CGSize(width: 1080, height: 1920)
        }
    }
}

enum NativeCollageAlignment: String, CaseIterable, Identifiable {
    case leading = "左"
    case center = "中"
    case trailing = "右"

    var id: String { rawValue }

    var systemImage: String {
        switch self {
        case .leading: return "text.alignleft"
        case .center: return "text.aligncenter"
        case .trailing: return "text.alignright"
        }
    }
}

private enum NativeComposeMode: String, CaseIterable, Identifiable {
    case direct = "原文印记"
    case poetic = "灵感成诗"

    var id: String { rawValue }

    var systemImage: String {
        switch self {
        case .direct: return "printer.fill"
        case .poetic: return "sparkles"
        }
    }
}

struct NativeComposerView: View {
    @ObservedObject var store: LifeScribeStore
    @Environment(\.dismiss) private var dismiss
    let onClose: (() -> Void)?
    @FocusState private var isInputFocused: Bool

    @State private var prompt = ""
    @State private var poem = ""
    @State private var isGenerating = false
    @State private var isInputExpanded = true
    @State private var ratio: NativeCanvasRatio = .portrait
    @State private var alignment: NativeCollageAlignment = .center
    @State private var animationID = UUID()
    @State private var sharePreview: NativeSharePreviewItem?
    @State private var errorMessage: String?
    @State private var composeMode: NativeComposeMode = .poetic

    init(store: LifeScribeStore, onClose: (() -> Void)? = nil) {
        _store = ObservedObject(wrappedValue: store)
        self.onClose = onClose
    }

    var body: some View {
        ZStack {
            Rectangle()
                .fill(.ultraThinMaterial)
                .overlay(LifeScribePalette.glassOverlay.opacity(0.28))
                .ignoresSafeArea()

            if poem.isEmpty {
                emptyState
            } else {
                resultState
            }
        }
        .navigationBarHidden(true)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            bottomComposer
        }
        .simultaneousGesture(themeSwipeGesture)
        .fullScreenCover(item: $sharePreview) { item in
            NativeSharePreviewView(image: item.image)
        }
        .alert("暂时无法完成", isPresented: Binding(
            get: { errorMessage != nil },
            set: { if !$0 { errorMessage = nil } }
        )) {
            Button("好", role: .cancel) { errorMessage = nil }
        } message: {
            Text(errorMessage ?? "请稍后再试")
        }
    }

    private var emptyState: some View {
        VStack(spacing: 0) {
            HStack {
                Button(action: closeComposer) {
                    Image(systemName: "chevron.left")
                        .font(.system(size: 16, weight: .semibold))
                        .frame(width: 44, height: 44)
                        .lifeScribeGlass(cornerRadius: 22, interactive: true)
                }
                .buttonStyle(.plain)

                Spacer()
            }
            .padding(.horizontal, 16)
            .padding(.top, 8)

            Spacer()

            NativeLetterWordmark(text: "LETS\nPRINT", store: store, theme: store.activeTheme)
                .padding(.horizontal, 26)

            Spacer()
        }
    }

    private var resultState: some View {
        GeometryReader { proxy in
            ScrollView {
                AnimatedNativeCollagePreview(
                    text: poem,
                    store: store,
                    theme: store.activeTheme,
                    ratio: ratio,
                    alignment: alignment,
                    animationID: animationID
                )
                .padding(.horizontal, 28)
                .padding(.top, 68)
                .padding(.bottom, 14)
                .frame(minHeight: proxy.size.height, alignment: .center)
            }
            .scrollIndicators(.hidden)
            .contentShape(Rectangle())
            .onTapGesture {
                guard isInputExpanded else { return }
                isInputFocused = false
                withAnimation(.snappy(duration: 0.25)) {
                    isInputExpanded = false
                }
            }
            .overlay(alignment: .top) {
                resultToolbar
                    .padding(.horizontal, 16)
                    .padding(.top, 8)
            }
        }
    }

    private var resultToolbar: some View {
        HStack(spacing: 12) {
            Button(action: clearResult) {
                Image(systemName: "xmark")
                    .font(.system(size: 15, weight: .semibold))
                    .frame(width: 44, height: 44)
                    .lifeScribeGlass(cornerRadius: 22, interactive: true)
            }
            .buttonStyle(.plain)

            Spacer(minLength: 0)

            HStack(spacing: 0) {
                Menu {
                    ForEach(NativeCanvasRatio.allCases) { option in
                        Button(option.rawValue) { ratio = option }
                    }
                } label: {
                    HStack(spacing: 5) {
                        Image(systemName: "aspectratio")
                        Text(ratio.rawValue)
                    }
                    .font(.system(size: 14, weight: .medium))
                    .frame(height: 42)
                    .padding(.horizontal, 12)
                }

                Divider()
                    .frame(height: 20)

                Menu {
                    ForEach(NativeCollageAlignment.allCases) { option in
                        Button {
                            alignment = option
                        } label: {
                            Label(option.rawValue, systemImage: option.systemImage)
                        }
                    }
                } label: {
                    Image(systemName: alignment.systemImage)
                        .font(.system(size: 15, weight: .medium))
                        .frame(width: 44, height: 42)
                }
            }
            .lifeScribeGlass(cornerRadius: 21, interactive: true)

            Spacer(minLength: 0)

            Button(action: prepareSharePreview) {
                Image(systemName: "square.and.arrow.up")
                    .font(.system(size: 16, weight: .semibold))
                    .frame(width: 44, height: 44)
                    .lifeScribeGlass(cornerRadius: 22, interactive: true)
            }
            .buttonStyle(.plain)
        }
    }

    @ViewBuilder
    private var bottomComposer: some View {
        VStack(spacing: 8) {
            LifeScribeThemeIndicator(
                themes: store.themes,
                activeThemeID: store.activeThemeID
            )

            if !poem.isEmpty && !isInputExpanded {
                Button {
                    withAnimation(.snappy(duration: 0.28)) {
                        isInputExpanded = true
                    }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.18) {
                        isInputFocused = true
                    }
                } label: {
                    HStack(spacing: 9) {
                        Image(systemName: "pencil")
                            .font(.system(size: 15, weight: .semibold))
                        Text(prompt.isEmpty ? "今天有什么想说的？" : prompt)
                            .font(.system(size: 16))
                            .lineLimit(1)
                        Spacer(minLength: 0)
                    }
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 16)
                    .frame(height: 50)
                    .lifeScribeGlass(cornerRadius: 25, interactive: true)
                }
                .buttonStyle(.plain)
            } else {
                HStack(alignment: .bottom, spacing: 10) {
                    ZStack(alignment: .leading) {
                        if prompt.isEmpty {
                            Text("今天有什么想说的？")
                                .font(.system(size: 16))
                                .foregroundStyle(.secondary)
                                .frame(minHeight: 36, alignment: .center)
                                .allowsHitTesting(false)
                        }

                        TextField("", text: $prompt, axis: .vertical)
                            .focused($isInputFocused)
                            .font(.system(size: 16))
                            .lineLimit(1...5)
                            .frame(minHeight: 36, alignment: .center)
                    }
                    .frame(minHeight: 36, alignment: .center)
                    .padding(.leading, 5)

                    sendButton
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .frame(minHeight: 50)
                .lifeScribeGlass(cornerRadius: 25, interactive: false)
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .padding(.bottom, 2)
    }

    private var sendButton: some View {
        Button(action: send) {
            Group {
                if isGenerating {
                    ProgressView()
                        .tint(LifeScribePalette.actionForeground)
                } else {
                    Image(systemName: composeMode.systemImage)
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(LifeScribePalette.actionForeground)
                }
            }
            .frame(width: 36, height: 36)
            .background(
                LifeScribePalette.actionBackground.opacity(canGenerate ? 1 : 0.28),
                in: Circle()
            )
        }
        .buttonStyle(.plain)
        .disabled(isGenerating)
        .contextMenu {
            ForEach(NativeComposeMode.allCases) { mode in
                Button {
                    composeMode = mode
                } label: {
                    Label(mode.rawValue, systemImage: mode.systemImage)
                }
            }
        }
        .accessibilityHint("长按切换原文印记或灵感成诗")
    }

    private var canGenerate: Bool {
        !prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private func clearResult() {
        poem = ""
        isInputExpanded = true
        isInputFocused = false
    }

    private func closeComposer() {
        isInputFocused = false
        if let onClose {
            onClose()
        } else {
            dismiss()
        }
    }

    private func send() {
        guard canGenerate else { return }
        switch composeMode {
        case .direct:
            typesetDirectly()
        case .poetic:
            generatePoem()
        }
    }

    private func typesetDirectly() {
        let clean = NativePoemService.sanitizeForCollage(prompt)
        guard !clean.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            errorMessage = "原文印记目前使用英文字母排版；请输入英文，中文内容请切换到灵感成诗。"
            return
        }
        poem = clean
        animationID = UUID()
        isInputExpanded = false
        isInputFocused = false
    }

    private func generatePoem() {
        guard canGenerate, !isGenerating else { return }
        isGenerating = true
        isInputFocused = false

        Task {
            do {
                let generated = try await NativePoemService.generate(prompt: prompt)
                let clean = NativePoemService.sanitizeForCollage(generated)
                guard !clean.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                    throw NativeComposerError.emptyPoem
                }
                await MainActor.run {
                    poem = clean
                    animationID = UUID()
                    isInputExpanded = false
                    isGenerating = false
                }
            } catch {
                await MainActor.run {
                    isGenerating = false
                    errorMessage = error.localizedDescription
                }
            }
        }
    }

    private func prepareSharePreview() {
        let image = NativeCollageRenderer.render(
            text: poem,
            ratio: ratio,
            alignment: alignment,
            imageForLetter: { letter in
                guard let url = store.imageURL(for: letter, theme: store.activeTheme) else { return nil }
                return NativeImageCache.shared.image(at: url)
            }
        )
        sharePreview = NativeSharePreviewItem(image: image)
    }

    private var themeSwipeGesture: some Gesture {
        DragGesture(minimumDistance: 32)
            .onEnded { value in
                guard abs(value.translation.width) > abs(value.translation.height),
                      abs(value.translation.width) > 64,
                      let index = store.themes.firstIndex(where: { $0.id == store.activeThemeID }) else { return }

                let target = value.translation.width < 0 ? index + 1 : index - 1
                guard store.themes.indices.contains(target) else { return }
                withAnimation(.easeOut(duration: 0.2)) {
                    store.select(store.themes[target])
                }
            }
    }
}

private struct NativeComposerBackdrop: View {
    @ObservedObject var store: LifeScribeStore
    let theme: LifeScribeTheme

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 12), count: 3)
    private let letters = (65...90).compactMap { UnicodeScalar($0).map(String.init) }

    var body: some View {
        ZStack {
            LifeScribeBackground()

            ScrollView {
                LazyVGrid(columns: columns, spacing: 12) {
                    ForEach(letters, id: \.self) { letter in
                        ZStack {
                            if let url = store.imageURL(for: letter, theme: theme),
                               let image = NativeImageCache.shared.image(at: url) {
                                Image(uiImage: image)
                                    .resizable()
                                    .scaledToFit()
                            } else {
                                Text(letter)
                                    .font(.system(size: 17, weight: .medium))
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .frame(maxWidth: .infinity)
                        .aspectRatio(1, contentMode: .fit)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 72)
            }
            .scrollDisabled(true)
            .blur(radius: 18)
            .scaleEffect(1.06)

            LifeScribePalette.composerVeil
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
    }
}

private struct NativeLetterWordmark: View {
    let text: String
    @ObservedObject var store: LifeScribeStore
    let theme: LifeScribeTheme

    @State private var variantByKey: [Int: Int] = [:]
    @State private var flipAngleByKey: [Int: Double] = [:]

    private var lines: [String] { text.components(separatedBy: .newlines) }

    private var switchableKeys: [Int] {
        lines.enumerated().flatMap { lineIndex, line in
            line.enumerated().compactMap { characterIndex, character in
                let value = String(character).uppercased()
                guard value.range(of: "^[A-Z]$", options: .regularExpression) != nil,
                      store.imageURLs(for: value, theme: theme).count > 1 else { return nil }
                return lineIndex * 100 + characterIndex
            }
        }
    }

    var body: some View {
        VStack(spacing: 3) {
            ForEach(Array(lines.enumerated()), id: \.offset) { lineIndex, line in
                HStack(spacing: 0) {
                    ForEach(Array(line.enumerated()), id: \.offset) { characterIndex, character in
                        let key = lineIndex * 100 + characterIndex
                        let value = String(character).uppercased()
                        let urls = store.imageURLs(for: value, theme: theme)
                        let variant = variantByKey[key, default: 0]
                        if character == " " {
                            Color.clear.frame(width: 12, height: 34)
                        } else if let url = urls.isEmpty ? nil : urls[variant % urls.count],
                                  let image = NativeImageCache.shared.image(at: url) {
                            Image(uiImage: image)
                                .resizable()
                                .scaledToFit()
                                .frame(maxWidth: 34, maxHeight: 34)
                                .rotation3DEffect(
                                    .degrees(flipAngleByKey[key, default: 0]),
                                    axis: (x: 0, y: 1, z: 0),
                                    perspective: 0.7
                                )
                        } else {
                            Text(value)
                                .font(.system(size: 18, weight: .semibold, design: .rounded))
                                .foregroundStyle(.secondary)
                                .frame(width: 26, height: 34)
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity)
        .task(id: theme.id) {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                guard !Task.isCancelled, let key = switchableKeys.randomElement() else { continue }

                withAnimation(.easeIn(duration: 0.22)) {
                    flipAngleByKey[key] = 90
                }
                try? await Task.sleep(for: .milliseconds(220))
                guard !Task.isCancelled else { continue }
                var transaction = Transaction()
                transaction.disablesAnimations = true
                withTransaction(transaction) {
                    variantByKey[key, default: 0] += 1
                    flipAngleByKey[key] = -90
                }
                withAnimation(.easeOut(duration: 0.22)) {
                    flipAngleByKey[key] = 0
                }
                try? await Task.sleep(for: .milliseconds(220))
            }
        }
    }
}

private struct NativePreviewToken: Identifiable {
    let id: String
    let character: Character
    let order: Int
}

private struct AnimatedNativeCollagePreview: View {
    let text: String
    @ObservedObject var store: LifeScribeStore
    let theme: LifeScribeTheme
    let ratio: NativeCanvasRatio
    let alignment: NativeCollageAlignment
    let animationID: UUID

    @State private var isRevealed = false

    private var tokenLines: [[NativePreviewToken]] {
        var order = 0
        return text.components(separatedBy: .newlines).enumerated().map { lineIndex, line in
            line.enumerated().map { characterIndex, character in
                defer { order += 1 }
                return NativePreviewToken(
                    id: "\(lineIndex)-\(characterIndex)-\(order)",
                    character: character,
                    order: order
                )
            }
        }
    }

    private var longestLineCount: Int {
        max(tokenLines.map(\.count).max() ?? 1, 1)
    }

    var body: some View {
        GeometryReader { proxy in
            let cellWidth = min(64, max(12, (proxy.size.width - 28) / CGFloat(longestLineCount)))
            let cellHeight = cellWidth * 4 / 3
            let contentHeight = CGFloat(tokenLines.count) * cellHeight
            let contentTop = max(0, (proxy.size.height - contentHeight) / 2)
            ZStack {
                Color.white.opacity(0.75)

                Canvas { context, size in
                    let firstVisibleLine = contentTop.truncatingRemainder(dividingBy: cellHeight)
                    for y in stride(from: firstVisibleLine, through: size.height, by: cellHeight) {
                        var path = Path()
                        path.move(to: CGPoint(x: 14, y: y))
                        path.addLine(to: CGPoint(x: size.width - 14, y: y))
                        context.stroke(
                            path,
                            with: .color(Color(red: 0.67, green: 0.59, blue: 0.47).opacity(0.13)),
                            lineWidth: 1
                        )
                    }
                }
                .allowsHitTesting(false)

                ScrollView(.vertical) {
                    VStack(spacing: 0) {
                        ForEach(Array(tokenLines.enumerated()), id: \.offset) { _, line in
                            HStack(spacing: 0) {
                                ForEach(line) { token in
                                    animatedCell(token, width: cellWidth, height: cellHeight)
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: swiftUIAlignment)
                            .frame(height: cellHeight)
                        }
                    }
                    .padding(.horizontal, 14)
                    .frame(minHeight: proxy.size.height, alignment: .center)
                }
                .scrollIndicators(.hidden)
            }
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .stroke(Color.white.opacity(0.72), lineWidth: 0.75)
            }
            .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        }
        .aspectRatio(ratio.aspectRatio, contentMode: .fit)
        .frame(maxHeight: 620)
        .clipped()
        .environment(\.colorScheme, .light)
        .onAppear(perform: reveal)
        .onChange(of: animationID) { _, _ in reveal() }
    }

    @ViewBuilder
    private func animatedCell(_ token: NativePreviewToken, width: CGFloat, height: CGFloat) -> some View {
        let value = String(token.character).uppercased()
        let x = CGFloat((token.order * 73 + 41) % 161 - 80)
        let y = CGFloat((token.order * 137 + 59) % 161 - 80)
        let rotation = Double((token.order * 37 + 17) % 61 - 30)

        Group {
            if value.range(of: "^[A-Z]$", options: .regularExpression) != nil,
               let url = store.imageURL(for: value, theme: theme),
               let image = NativeImageCache.shared.image(at: url) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .frame(width: width, height: height * 0.82)
            } else {
                Text(String(token.character))
                    .font(.system(size: height * 0.46))
                    .frame(
                        minWidth: token.character == " " ? width * 0.45 : width,
                        minHeight: height * 0.82
                    )
            }
        }
        .opacity(isRevealed ? 1 : 0)
        .scaleEffect(isRevealed ? 1 : 0.72)
        .rotationEffect(.degrees(isRevealed ? 0 : rotation))
        .offset(x: isRevealed ? 0 : x, y: isRevealed ? 0 : y)
        .animation(
            .spring(response: 0.55, dampingFraction: 0.72)
                .delay(Double(token.order) * 0.015),
            value: isRevealed
        )
    }

    private func reveal() {
        isRevealed = false
        DispatchQueue.main.async {
            isRevealed = true
        }
    }

    private var swiftUIAlignment: Alignment {
        switch alignment {
        case .leading: return .leading
        case .center: return .center
        case .trailing: return .trailing
        }
    }
}

private struct NativeSharePreviewItem: Identifiable {
    let id = UUID()
    let image: UIImage
}

private struct NativeSharePreviewView: View {
    let image: UIImage
    @Environment(\.dismiss) private var dismiss
    @State private var isSharing = false
    @State private var statusMessage: String?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            VStack(spacing: 18) {
                HStack {
                    Spacer()
                    Button(action: { dismiss() }) {
                        Image(systemName: "xmark")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(.white)
                            .frame(width: 44, height: 44)
                            .background(.ultraThinMaterial, in: Circle())
                    }
                    .buttonStyle(.plain)
                }

                Spacer(minLength: 8)

                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))

                Spacer(minLength: 8)

                Text(statusMessage ?? "保存到相册，或分享给朋友")
                    .font(.system(size: 13))
                    .foregroundStyle(.white.opacity(0.64))

                HStack(spacing: 12) {
                    Button(action: saveToPhotos) {
                        Label("保存图片", systemImage: "square.and.arrow.down")
                            .frame(maxWidth: .infinity, minHeight: 50)
                            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 25, style: .continuous))
                    }
                    .buttonStyle(.plain)

                    Button { isSharing = true } label: {
                        Label("分享给好友", systemImage: "square.and.arrow.up")
                            .frame(maxWidth: .infinity, minHeight: 50)
                            .background(Color.white, in: RoundedRectangle(cornerRadius: 25, style: .continuous))
                            .foregroundStyle(.black)
                    }
                    .buttonStyle(.plain)
                }
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(.white)
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 10)
        }
        .sheet(isPresented: $isSharing) {
            NativeActivityView(items: [image])
        }
    }

    private func saveToPhotos() {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                DispatchQueue.main.async { statusMessage = "请在系统设置中允许访问照片" }
                return
            }

            PHPhotoLibrary.shared().performChanges {
                PHAssetChangeRequest.creationRequestForAsset(from: image)
            } completionHandler: { success, _ in
                DispatchQueue.main.async {
                    statusMessage = success ? "已保存到相册" : "保存失败，请重试"
                }
            }
        }
    }
}

private struct LegacyNativeComposerView: View {
    @ObservedObject var store: LifeScribeStore
    @Environment(\.dismiss) private var dismiss
    @FocusState private var isEditorFocused: Bool

    @State private var prompt = ""
    @State private var poem = ""
    @State private var isGenerating = false
    @State private var ratio: NativeCanvasRatio = .story
    @State private var alignment: NativeCollageAlignment = .center
    @State private var shareItem: NativeShareItem?
    @State private var errorMessage: String?
    @State private var isExportingSequence = false
    @State private var sequenceTemporaryDirectory: URL?

    var body: some View {
        ZStack {
            LifeScribeBackground()

            ScrollView {
                VStack(spacing: 20) {
                    nativeTopBar

                    if poem.isEmpty {
                        emptyComposer
                    } else {
                        previewComposer
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .padding(.bottom, 32)
            }
            .scrollIndicators(.hidden)
        }
        .navigationBarHidden(true)
        .sheet(item: $shareItem, onDismiss: removeTemporarySequence) { item in
            NativeActivityView(items: item.items)
                .presentationDetents([.medium, .large])
        }
        .alert("暂时无法完成", isPresented: Binding(
            get: { errorMessage != nil },
            set: { if !$0 { errorMessage = nil } }
        )) {
            Button("好", role: .cancel) { errorMessage = nil }
        } message: {
            Text(errorMessage ?? "请稍后再试")
        }
        .onAppear { isEditorFocused = true }
    }

    private var nativeTopBar: some View {
        HStack {
            Button(action: { dismiss() }) {
                Image(systemName: "chevron.left")
                    .font(.system(size: 17, weight: .semibold))
                    .frame(width: 44, height: 44)
                    .lifeScribeGlass(cornerRadius: 22, interactive: true)
            }
            .buttonStyle(.plain)

            Spacer()
            Text("生活印诗机")
                .font(.system(size: 17, weight: .semibold))
            Spacer()

            Button {
                prompt = ""
                poem = ""
                isEditorFocused = true
            } label: {
                Image(systemName: "square.and.pencil")
                    .font(.system(size: 17, weight: .semibold))
                    .frame(width: 44, height: 44)
                    .lifeScribeGlass(cornerRadius: 22, interactive: true)
            }
            .buttonStyle(.plain)
        }
    }

    private var emptyComposer: some View {
        VStack(spacing: 18) {
            VStack(spacing: 8) {
                Image(systemName: "sparkles")
                    .font(.system(size: 30))
                Text("将生活碎片演变成诗")
                    .font(.system(size: 16))
            }
            .foregroundStyle(.secondary)
            .padding(.top, 42)

            VStack(spacing: 12) {
                ZStack(alignment: .topLeading) {
                    if prompt.isEmpty {
                        Text("写下一个主题，或者直接输入英文句子……")
                            .foregroundStyle(.tertiary)
                            .padding(.horizontal, 18)
                            .padding(.vertical, 17)
                            .allowsHitTesting(false)
                    }

                    TextEditor(text: $prompt)
                        .focused($isEditorFocused)
                        .scrollContentBackground(.hidden)
                        .font(.system(size: 18))
                        .padding(12)
                }
                .frame(minHeight: 164)

                HStack(spacing: 10) {
                    themeMenu

                    Spacer()

                    Button("直接排版") { typesetPrompt() }
                        .font(.system(size: 14, weight: .medium))
                        .buttonStyle(.plain)
                        .disabled(prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                    Button(action: generatePoem) {
                        Group {
                            if isGenerating {
                                ProgressView()
                            } else {
                                Image(systemName: "sparkles")
                                    .font(.system(size: 17, weight: .bold))
                            }
                        }
                        .frame(width: 42, height: 42)
                        .lifeScribeGlass(cornerRadius: 21, interactive: true)
                    }
                    .buttonStyle(.plain)
                    .disabled(prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || isGenerating)
                }
                .padding(.horizontal, 14)
                .padding(.bottom, 14)
            }
            .lifeScribeGlass(cornerRadius: 28, interactive: false)

            Text("闪光按钮会根据中文或英文主题生成一首英文拼贴诗")
                .font(.system(size: 12))
                .foregroundStyle(.tertiary)
        }
    }

    private var previewComposer: some View {
        VStack(spacing: 14) {
            HStack(spacing: 10) {
                themeMenu

                Menu {
                    ForEach(NativeCanvasRatio.allCases) { option in
                        Button(option.rawValue) { ratio = option }
                    }
                } label: {
                    Label(ratio.rawValue, systemImage: "aspectratio")
                        .font(.system(size: 14))
                        .padding(.horizontal, 12)
                        .frame(height: 40)
                        .lifeScribeGlass(cornerRadius: 20, interactive: true)
                }

                Menu {
                    ForEach(NativeCollageAlignment.allCases) { option in
                        Button(option.rawValue) { alignment = option }
                    }
                } label: {
                    Image(systemName: alignment.systemImage)
                        .frame(width: 40, height: 40)
                        .lifeScribeGlass(cornerRadius: 20, interactive: true)
                }

                Spacer(minLength: 0)
            }

            NativeCollagePreview(
                text: poem,
                store: store,
                theme: store.activeTheme,
                ratio: ratio,
                alignment: alignment
            )

            HStack(spacing: 12) {
                Button {
                    poem = ""
                    isEditorFocused = true
                } label: {
                    Label("修改文字", systemImage: "pencil")
                        .frame(maxWidth: .infinity, minHeight: 48)
                        .lifeScribeGlass(cornerRadius: 24, interactive: true)
                }
                .buttonStyle(.plain)

                Button(action: exportAndShare) {
                    Label("导出分享", systemImage: "square.and.arrow.up")
                        .fontWeight(.semibold)
                        .frame(maxWidth: .infinity, minHeight: 48)
                        .lifeScribeGlass(cornerRadius: 24, interactive: true)
                }
                .buttonStyle(.plain)
            }

            Button(action: exportSequence) {
                HStack(spacing: 8) {
                    if isExportingSequence {
                        ProgressView()
                    } else {
                        Image(systemName: "square.stack.3d.forward.dottedline")
                    }
                    Text(isExportingSequence ? "正在生成逐帧图片…" : "导出逐帧图片序列")
                }
                .font(.system(size: 14, weight: .medium))
                .frame(maxWidth: .infinity, minHeight: 46)
                .lifeScribeGlass(cornerRadius: 23, interactive: true)
            }
            .buttonStyle(.plain)
            .disabled(isExportingSequence)
        }
    }

    private var themeMenu: some View {
        Menu {
            ForEach(store.themes) { theme in
                Button(theme.name) { store.select(theme) }
            }
        } label: {
            HStack(spacing: 5) {
                Text(store.activeTheme.name)
                    .lineLimit(1)
                Image(systemName: "chevron.down")
                    .font(.system(size: 11, weight: .semibold))
            }
            .font(.system(size: 14))
            .padding(.horizontal, 12)
            .frame(height: 40)
            .lifeScribeGlass(cornerRadius: 20, interactive: true)
        }
    }

    private func typesetPrompt() {
        let clean = NativePoemService.sanitizeForCollage(prompt)
        guard !clean.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            errorMessage = "直接排版目前只保留英文字母、空格和换行；中文主题请使用闪光按钮生成诗。"
            return
        }
        poem = clean
        isEditorFocused = false
    }

    private func generatePoem() {
        guard !isGenerating else { return }
        isGenerating = true
        isEditorFocused = false
        Task {
            do {
                let generated = try await NativePoemService.generate(prompt: prompt)
                await MainActor.run {
                    poem = NativePoemService.sanitizeForCollage(generated)
                    isGenerating = false
                }
            } catch {
                await MainActor.run {
                    isGenerating = false
                    errorMessage = error.localizedDescription
                }
            }
        }
    }

    private func exportAndShare() {
        let image = NativeCollageRenderer.render(
            text: poem,
            ratio: ratio,
            alignment: alignment,
            imageForLetter: { letter in
                guard let url = store.imageURL(for: letter, theme: store.activeTheme) else { return nil }
                return NativeImageCache.shared.image(at: url)
            }
        )
        shareItem = NativeShareItem(items: [image])
    }

    private func exportSequence() {
        guard !isExportingSequence else { return }
        isExportingSequence = true

        var imageCache: [String: UIImage] = [:]
        for scalar in 65...90 {
            guard let unicode = UnicodeScalar(scalar) else { continue }
            let letter = String(unicode)
            if let url = store.imageURL(for: letter, theme: store.activeTheme),
               let image = NativeImageCache.shared.image(at: url) {
                imageCache[letter] = image
            }
        }

        Task {
            do {
                let result = try await NativeCollageRenderer.renderSequence(
                    text: poem,
                    ratio: ratio,
                    alignment: alignment,
                    images: imageCache
                )
                await MainActor.run {
                    isExportingSequence = false
                    sequenceTemporaryDirectory = result.directory
                    shareItem = NativeShareItem(items: result.files)
                }
            } catch {
                await MainActor.run {
                    isExportingSequence = false
                    errorMessage = "逐帧图片生成失败，请缩短文字后重试。"
                }
            }
        }
    }

    private func removeTemporarySequence() {
        guard let directory = sequenceTemporaryDirectory else { return }
        try? FileManager.default.removeItem(at: directory)
        sequenceTemporaryDirectory = nil
    }
}

private struct NativeCollagePreview: View {
    let text: String
    @ObservedObject var store: LifeScribeStore
    let theme: LifeScribeTheme
    let ratio: NativeCanvasRatio
    let alignment: NativeCollageAlignment

    private var lines: [String] { text.components(separatedBy: .newlines) }

    var body: some View {
        GeometryReader { proxy in
            let rowHeight = max(34, min(58, proxy.size.width / 7.2))
            ScrollView(.vertical) {
                VStack(spacing: 0) {
                    ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                        HStack(spacing: 4) {
                            ForEach(Array(line.enumerated()), id: \.offset) { _, character in
                                previewCell(character, height: rowHeight * 0.72)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: swiftUIAlignment)
                        .frame(height: rowHeight)
                        .overlay(alignment: .bottom) {
                            Rectangle()
                                .fill(Color(red: 0.67, green: 0.59, blue: 0.47).opacity(0.14))
                                .frame(height: 1)
                        }
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 22)
            }
            .scrollIndicators(.hidden)
            .background(Color(red: 0.98, green: 0.976, blue: 0.945))
            .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .stroke(Color.white.opacity(0.75), lineWidth: 0.75)
            }
        }
        .aspectRatio(ratio.aspectRatio, contentMode: .fit)
        .frame(maxHeight: 570)
        .environment(\.colorScheme, .light)
    }

    @ViewBuilder
    private func previewCell(_ character: Character, height: CGFloat) -> some View {
        let value = String(character).uppercased()
        if value.range(of: "^[A-Z]$", options: .regularExpression) != nil,
           let url = store.imageURL(for: value, theme: theme),
           let image = NativeImageCache.shared.image(at: url) {
            Image(uiImage: image)
                .resizable()
                .scaledToFit()
                .frame(width: height, height: height)
        } else {
            Text(String(character))
                .font(.system(size: height * 0.45))
                .frame(minWidth: character == " " ? height * 0.42 : height * 0.62, minHeight: height)
        }
    }

    private var swiftUIAlignment: Alignment {
        switch alignment {
        case .leading: return .leading
        case .center: return .center
        case .trailing: return .trailing
        }
    }
}

enum NativePoemService {
    static func generate(prompt: String) async throws -> String {
        guard let url = URL(string: "https://lifescribe-beta.vercel.app/api/generate-poem") else {
            throw NativeComposerError.invalidServerURL
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = 30
        request.httpBody = try JSONEncoder().encode(PromptRequest(prompt: prompt))

        let (data, response) = try await URLSession.shared.data(for: request)
        guard let httpResponse = response as? HTTPURLResponse,
              (200..<300).contains(httpResponse.statusCode) else {
            throw NativeComposerError.serverUnavailable
        }
        let result = try JSONDecoder().decode(PoemResponse.self, from: data)
        guard !result.poem.isEmpty else { throw NativeComposerError.emptyPoem }
        return result.poem
    }

    static func sanitizeForCollage(_ value: String) -> String {
        value
            .uppercased()
            .unicodeScalars
            .filter { scalar in
                (scalar.value >= 65 && scalar.value <= 90) || scalar == " " || scalar == "\n"
            }
            .map(String.init)
            .joined()
    }

    private struct PromptRequest: Encodable { let prompt: String }
    private struct PoemResponse: Decodable { let poem: String }
}

enum NativeCollageRenderer {
    static func render(
        text: String,
        ratio: NativeCanvasRatio,
        alignment: NativeCollageAlignment,
        visibleCharacterCount: Int? = nil,
        imageForLetter: (String) -> UIImage?
    ) -> UIImage {
        let canvasSize = ratio.exportSize
        let horizontalPadding: CGFloat = 72
        let rowHeight: CGFloat = 140
        let tileWidth: CGFloat = 105
        let tileHeight: CGFloat = 140
        let spaceWidth: CGFloat = 54
        let letterSpacing: CGFloat = 0
        let lines = text.components(separatedBy: .newlines)

        let lineWidths = lines.map { line in
            line.reduce(CGFloat.zero) { partial, character in
                let value = String(character).uppercased()
                let width = value.range(of: "^[A-Z]$", options: .regularExpression) != nil ? tileWidth : spaceWidth
                return partial + width + letterSpacing
            }
        }
        let widestLine = max(lineWidths.max() ?? 0, 1)
        let naturalHeight = max(CGFloat(lines.count) * rowHeight, rowHeight)
        let scale = min(
            1,
            (canvasSize.width - horizontalPadding * 2) / widestLine,
            (canvasSize.height - 120) / naturalHeight
        )
        let scaledRowHeight = rowHeight * scale
        let contentHeight = CGFloat(lines.count) * scaledRowHeight
        let startY = max(60, (canvasSize.height - contentHeight) / 2)

        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: canvasSize, format: format).image { rendererContext in
            let context = rendererContext.cgContext
            UIColor(red: 0.98, green: 0.976, blue: 0.945, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: canvasSize))

            context.setStrokeColor(UIColor(red: 0.67, green: 0.59, blue: 0.47, alpha: 0.15).cgColor)
            context.setLineWidth(2)
            var lineY = startY.truncatingRemainder(dividingBy: scaledRowHeight)
            while lineY <= canvasSize.height {
                context.move(to: CGPoint(x: 0, y: lineY))
                context.addLine(to: CGPoint(x: canvasSize.width, y: lineY))
                context.strokePath()
                lineY += scaledRowHeight
            }

            var flattenedCharacterIndex = 0
            for (lineIndex, line) in lines.enumerated() {
                let scaledLineWidth = (lineWidths[lineIndex] - letterSpacing) * scale
                let startX: CGFloat
                switch alignment {
                case .leading: startX = horizontalPadding
                case .center: startX = (canvasSize.width - scaledLineWidth) / 2
                case .trailing: startX = canvasSize.width - horizontalPadding - scaledLineWidth
                }

                var x = startX
                let y = startY + CGFloat(lineIndex) * scaledRowHeight + (scaledRowHeight - tileHeight * scale) / 2
                for character in line {
                    flattenedCharacterIndex += 1
                    let isVisible = visibleCharacterCount.map { flattenedCharacterIndex <= $0 } ?? true
                    let value = String(character).uppercased()
                    let isLetter = value.range(of: "^[A-Z]$", options: .regularExpression) != nil
                    let width = (isLetter ? tileWidth : spaceWidth) * scale
                    let rect = CGRect(x: x, y: y, width: width, height: tileHeight * scale)

                    if isVisible, isLetter, let image = imageForLetter(value) {
                        drawAspectFit(image, in: rect)
                    } else if isVisible, isLetter {
                        UIColor.black.withAlphaComponent(0.12).setFill()
                        UIBezierPath(roundedRect: rect, cornerRadius: 12 * scale).fill()
                        let attributes: [NSAttributedString.Key: Any] = [
                            .font: UIFont.monospacedSystemFont(ofSize: 50 * scale, weight: .bold),
                            .foregroundColor: UIColor.white,
                        ]
                        let string = NSString(string: value)
                        let size = string.size(withAttributes: attributes)
                        string.draw(
                            at: CGPoint(x: rect.midX - size.width / 2, y: rect.midY - size.height / 2),
                            withAttributes: attributes
                        )
                    }
                    x += width + letterSpacing * scale
                }
            }
        }
    }

    static func renderSequence(
        text: String,
        ratio: NativeCanvasRatio,
        alignment: NativeCollageAlignment,
        images: [String: UIImage]
    ) async throws -> (files: [URL], directory: URL) {
        try await Task.detached(priority: .userInitiated) {
            let totalCharacters = text.reduce(into: 0) { count, character in
                if character != "\n" { count += 1 }
            }
            guard totalCharacters > 0 else { throw NativeComposerError.emptyPoem }

            let directory = FileManager.default.temporaryDirectory
                .appendingPathComponent("LifeScribeSequence", isDirectory: true)
                .appendingPathComponent(UUID().uuidString.lowercased(), isDirectory: true)
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)

            var files: [URL] = []
            for index in 1...totalCharacters {
                try autoreleasepool {
                    let image = render(
                        text: text,
                        ratio: ratio,
                        alignment: alignment,
                        visibleCharacterCount: index,
                        imageForLetter: { images[$0] }
                    )
                    guard let data = image.pngData() else {
                        throw NativeComposerError.cannotEncodeExport
                    }
                    let url = directory.appendingPathComponent(String(format: "%03d.png", index))
                    try data.write(to: url, options: .atomic)
                    files.append(url)
                }
            }
            return (files, directory)
        }.value
    }

    private static func drawAspectFit(_ image: UIImage, in rect: CGRect) {
        let size = image.size
        guard size.width > 0, size.height > 0 else { return }
        let scale = min(rect.width / size.width, rect.height / size.height)
        let target = CGSize(width: size.width * scale, height: size.height * scale)
        image.draw(in: CGRect(
            x: rect.midX - target.width / 2,
            y: rect.midY - target.height / 2,
            width: target.width,
            height: target.height
        ))
    }
}

struct NativeShareItem: Identifiable {
    let id = UUID()
    let items: [Any]
}

struct NativeActivityView: UIViewControllerRepresentable {
    let items: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ uiViewController: UIActivityViewController, context: Context) {}
}

enum NativeComposerError: LocalizedError {
    case invalidServerURL
    case serverUnavailable
    case emptyPoem
    case cannotEncodeExport

    var errorDescription: String? {
        switch self {
        case .invalidServerURL:
            return "服务器地址无效"
        case .serverUnavailable:
            return "诗歌服务暂时无法连接，请稍后重试"
        case .emptyPoem:
            return "没有生成内容，请换一个主题重试"
        case .cannotEncodeExport:
            return "无法生成导出图片"
        }
    }
}
