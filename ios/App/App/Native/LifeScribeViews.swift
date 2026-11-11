import SwiftUI
import UIKit

enum LifeScribePalette {
    static let background = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(red: 0.12, green: 0.114, blue: 0.11, alpha: 1)
            : UIColor(red: 0.984, green: 0.98, blue: 0.95, alpha: 1)
    })

    static let glassOverlay = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 0.12, alpha: 0.72)
            : UIColor(white: 1, alpha: 0.75)
    })

    static let glassStroke = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 1, alpha: 0.18)
            : UIColor(white: 1, alpha: 0.9)
    })

    static let subtleSurface = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 1, alpha: 0.06)
            : UIColor(white: 1, alpha: 0.12)
    })

    static let editorSurface = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 0.11, alpha: 1)
            : UIColor(white: 1, alpha: 0.62)
    })

    static let editorProgressVeil = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 0.08, alpha: 0.78)
            : UIColor(white: 1, alpha: 0.72)
    })

    static let actionBackground = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 0.94, alpha: 1)
            : UIColor(white: 0.04, alpha: 1)
    })

    static let actionForeground = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 0.04, alpha: 1)
            : UIColor(white: 1, alpha: 1)
    })

    static let composerVeil = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 0, alpha: 0.36)
            : UIColor(white: 1, alpha: 0.38)
    })

    static let dot = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 1, alpha: 0.15)
            : UIColor(white: 0, alpha: 0.045)
    })

    static let topGlassStrong = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 0, alpha: 0.62)
            : UIColor(white: 1, alpha: 0.58)
    })

    static let topGlassMedium = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 0, alpha: 0.38)
            : UIColor(white: 1, alpha: 0.34)
    })

    static let topGlassWeak = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark
            ? UIColor(white: 0, alpha: 0.12)
            : UIColor(white: 1, alpha: 0.1)
    })
}

struct LifeScribeRootView: View {
    @StateObject private var store = LifeScribeStore()
    @State private var isShowingLaunchSequence = true

    var body: some View {
        ZStack {
            NavigationStack {
                LifeScribeHomeView(store: store)
                    .navigationDestination(for: LifeScribeRoute.self) { route in
                        switch route {
                        case .compose:
                            NativeComposerView(store: store)
                        }
                    }
            }
            .tint(.primary)

            if isShowingLaunchSequence {
                NativeLaunchLetterSequence(store: store) {
                    withAnimation(.easeOut(duration: 0.18)) {
                        isShowingLaunchSequence = false
                    }
                }
                .transition(.opacity)
                .zIndex(100)
            }
        }
    }
}

private struct NativeLaunchLetterItem: Identifiable {
    let id: String
    let image: UIImage
}

private struct NativeLaunchLetterSequence: View {
    @ObservedObject var store: LifeScribeStore
    let onComplete: () -> Void

    @State private var currentIndex = 0
    @State private var launchItems: [NativeLaunchLetterItem] = []

    private var launchTheme: LifeScribeTheme {
        if isCompleteCollectedTheme(store.activeTheme) {
            return store.activeTheme
        }
        if let completedTheme = store.themes.first(where: isCompleteCollectedTheme) {
            return completedTheme
        }
        return .random
    }

    private func prepareLaunchItems() -> [NativeLaunchLetterItem] {
        (65...90).compactMap { value in
            guard let scalar = UnicodeScalar(value) else { return nil }
            let letter = String(scalar)

            var candidateURLs: [URL] = []
            if let selectedURL = store.imageURL(for: letter, theme: launchTheme) {
                candidateURLs.append(selectedURL)
            }
            candidateURLs.append(contentsOf: NativeLetterLibrary.presetFolders.compactMap {
                NativeLetterLibrary.imageURL(for: letter, folder: $0)
            })

            guard let image = candidateURLs.lazy.compactMap({
                NativeImageCache.shared.image(at: $0)
            }).first else { return nil }
            return NativeLaunchLetterItem(id: letter, image: image)
        }
    }

    private func isCompleteCollectedTheme(_ theme: LifeScribeTheme) -> Bool {
        (65...90).allSatisfy { value in
            guard let scalar = UnicodeScalar(value) else { return false }
            return !store.storedImageURLs(for: String(scalar), themeID: theme.id).isEmpty
        }
    }

    var body: some View {
        ZStack {
            LifeScribeBackground()

            if launchItems.indices.contains(currentIndex) {
                Image(uiImage: launchItems[currentIndex].image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: 184, maxHeight: 62)
                    .id(launchItems[currentIndex].id)
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(true)
        .task {
            // Take one complete snapshot before playback. Loading images while advancing the
            // index made slow devices and the simulator skip most of the alphabet.
            launchItems = prepareLaunchItems()
            currentIndex = 0

            let count = launchItems.count
            guard count > 0 else {
                try? await Task.sleep(for: .milliseconds(420))
                guard !Task.isCancelled else { return }
                onComplete()
                return
            }

            // Hold A long enough for the launch view to render, then use clean cuts instead of
            // overlapping transitions. The full A-Z sequence now lasts about 3.7 seconds.
            try? await Task.sleep(for: .milliseconds(240))
            for index in 1..<count {
                guard !Task.isCancelled else { return }
                currentIndex = index
                try? await Task.sleep(for: .milliseconds(130))
            }
            try? await Task.sleep(for: .milliseconds(220))
            guard !Task.isCancelled else { return }
            onComplete()
        }
    }
}

private struct NativePhotoTarget {
    let themeID: String
    let letter: String
}

private struct NativeLetterFramePreferenceKey: PreferenceKey {
    static var defaultValue: [String: CGRect] = [:]

    static func reduce(value: inout [String: CGRect], nextValue: () -> [String: CGRect]) {
        value.merge(nextValue(), uniquingKeysWith: { _, new in new })
    }
}

private func nativeSelectedRotation(for letter: String) -> CGFloat {
    guard let scalar = letter.unicodeScalars.first else { return -5.5 }
    return scalar.value.isMultiple(of: 2) ? -5.5 : 5.5
}

@MainActor
private enum NativePhotoFlightAnimator {
    static func animate(
        image: UIImage,
        from sourceFrame: CGRect,
        to targetFrame: CGRect,
        finalRotation: CGFloat,
        completion: @escaping () -> Void
    ) {
        guard let window = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .flatMap(\.windows)
            .first(where: \.isKeyWindow) else {
            completion()
            return
        }

        let flyingImage = UIImageView(image: image)
        flyingImage.contentMode = .scaleAspectFit
        flyingImage.frame = sourceFrame
        flyingImage.layer.shadowColor = UIColor.black.cgColor
        flyingImage.layer.shadowOpacity = 0.08
        flyingImage.layer.shadowRadius = 4
        flyingImage.layer.shadowOffset = CGSize(width: 0, height: 2)
        window.addSubview(flyingImage)

        let animator = UIViewPropertyAnimator(duration: 0.68, dampingRatio: 0.88) {
            flyingImage.frame = targetFrame
            flyingImage.transform = CGAffineTransform(rotationAngle: finalRotation * .pi / 180)
                .scaledBy(x: 1.16, y: 1.16)
            flyingImage.layer.shadowOpacity = 0.18
            flyingImage.layer.shadowRadius = 8
            flyingImage.layer.shadowOffset = CGSize(width: 0, height: 5)
        }
        animator.addCompletion { _ in
            completion()
            UIView.animate(
                withDuration: 0.12,
                delay: 0,
                options: [.curveEaseOut, .allowUserInteraction]
            ) {
                flyingImage.alpha = 0
            } completion: { _ in
                flyingImage.removeFromSuperview()
            }
        }
        animator.startAnimation()
    }
}

struct LifeScribeHomeView: View {
    @ObservedObject var store: LifeScribeStore

    private let createThemePageID = "__create_theme__"

    @State private var tabSelection = LifeScribeTheme.home.id
    @State private var expandedLetterByTheme: [String: String] = [:]
    @State private var isCreatingTheme = false
    @State private var newThemeName = ""
    @State private var isShowingThemeOverview = false
    @State private var renamingTheme: LifeScribeTheme?
    @State private var renameText = ""
    @State private var deletingTheme: LifeScribeTheme?
    @State private var photoTarget: NativePhotoTarget?
    @State private var isPhotoSourcePresented = false
    @State private var isCameraPresented = false
    @State private var editableImage: NativeEditableImage?
    @State private var saveErrorMessage: String?
    @State private var isThemeTagVisible = true
    @State private var themeTagTask: Task<Void, Never>?
    @State private var scrollOffsetByTheme: [String: CGFloat] = [:]
    @State private var isComposerPresented = false
    @State private var letterFrames: [String: CGRect] = [:]

    private var shouldShowTopGlass: Bool {
        (scrollOffsetByTheme[store.activeThemeID] ?? 0) > 2
    }

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .top) {
                LifeScribeBackground()

                TabView(selection: $tabSelection) {
                    ForEach(store.themes) { theme in
                        NativeThemePage(
                            store: store,
                            theme: theme,
                            topInset: proxy.safeAreaInsets.top,
                            bottomInset: proxy.safeAreaInsets.bottom + 86,
                            expandedLetter: expandedLetterBinding(for: theme.id),
                            onAdd: { letter in presentPhotoSource(for: letter, theme: theme) },
                            onDelete: { url, letter in deleteImage(url, for: letter, theme: theme) },
                            onScrollOffsetChange: { scrollOffsetByTheme[theme.id] = $0 }
                        )
                        .tag(theme.id)
                    }

                    NativeCreateThemePage()
                        .tag(createThemePageID)
                }
                .tabViewStyle(.page(indexDisplayMode: .never))
                .ignoresSafeArea(.container, edges: [.top, .bottom])

                NativeTopGlassTransition()
                    .frame(height: proxy.safeAreaInsets.top + 96)
                    .opacity(shouldShowTopGlass ? 1 : 0)
                    .animation(.easeOut(duration: 0.22), value: shouldShowTopGlass)
                    .ignoresSafeArea(.container, edges: .top)

                NativeBottomBar(
                    store: store,
                    isThemeTagVisible: isThemeTagVisible,
                    onCompose: {
                        withAnimation(.easeOut(duration: 0.22)) {
                            isComposerPresented = true
                        }
                    },
                    onThemeOverview: { isShowingThemeOverview = true },
                    onRenameTheme: beginRenamingTheme,
                    onDeleteTheme: { deletingTheme = $0 }
                )
                .padding(.horizontal, 16)
                .padding(.bottom, 2)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)

                if isComposerPresented {
                    NativeComposerView(
                        store: store,
                        onClose: {
                            withAnimation(.easeIn(duration: 0.2)) {
                                isComposerPresented = false
                            }
                        }
                    )
                    .transition(.opacity)
                    .zIndex(20)
                }

            }
            .coordinateSpace(name: "lifeScribeHome")
            .onPreferenceChange(NativeLetterFramePreferenceKey.self) { letterFrames = $0 }
        }
        .navigationBarHidden(true)
        .onAppear {
            tabSelection = store.activeThemeID
            showThemeTag()
        }
        .onChange(of: tabSelection) { oldValue, newValue in
            if newValue == createThemePageID {
                tabSelection = oldValue == createThemePageID ? store.activeThemeID : oldValue
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.18) {
                    beginCreatingTheme()
                }
                return
            }
            guard store.themes.contains(where: { $0.id == newValue }) else { return }
            store.activeThemeID = newValue
            showThemeTag()
        }
        .onChange(of: store.activeThemeID) { _, newValue in
            if tabSelection != newValue { tabSelection = newValue }
            showThemeTag()
        }
        .sheet(isPresented: $isCreatingTheme) {
            CreateThemeSheet(
                name: $newThemeName,
                onCancel: { isCreatingTheme = false },
                onCreate: createTheme
            )
            .presentationDetents([.height(230)])
            .presentationDragIndicator(.visible)
        }
        .sheet(isPresented: $isShowingThemeOverview) {
            NativeThemeOverviewSheet(
                store: store,
                onSelect: { theme in
                    store.select(theme)
                    isShowingThemeOverview = false
                },
                onCreate: {
                    isShowingThemeOverview = false
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                        beginCreatingTheme()
                    }
                }
            )
            .presentationDetents([.medium, .large])
            .presentationDragIndicator(.visible)
        }
        .alert("编辑主题", isPresented: Binding(
            get: { renamingTheme != nil },
            set: { if !$0 { renamingTheme = nil } }
        )) {
            TextField("主题名称", text: $renameText)
            Button("取消", role: .cancel) { renamingTheme = nil }
            Button("保存") {
                if let theme = renamingTheme {
                    store.renameTheme(theme, to: renameText)
                }
                renamingTheme = nil
            }
        }
        .confirmationDialog(
            "删除这个主题？",
            isPresented: Binding(
                get: { deletingTheme != nil },
                set: { if !$0 { deletingTheme = nil } }
            ),
            titleVisibility: .visible
        ) {
            Button("删除主题", role: .destructive) {
                if let theme = deletingTheme { store.deleteTheme(theme) }
                deletingTheme = nil
            }
            Button("取消", role: .cancel) { deletingTheme = nil }
        } message: {
            Text("这个主题和其中收集的图片都会被删除。")
        }
        .sheet(isPresented: $isPhotoSourcePresented) {
            NativePhotoSourceSheet(
                onImage: beginEditing,
                onCamera: { isCameraPresented = true }
            )
            .presentationDetents([.height(260)])
            .presentationDragIndicator(.hidden)
        }
        .fullScreenCover(isPresented: $isCameraPresented) {
            NativeCameraPicker(onImage: beginEditing)
                .ignoresSafeArea()
        }
        .sheet(item: $editableImage) { item in
            NativeImageEditor(
                item: item,
                onCancel: { editableImage = nil },
                onSave: { image, sourceFrame in
                    save(image, sourceFrame: sourceFrame, for: item)
                }
            )
            .presentationDetents([.fraction(0.58)])
            .presentationDragIndicator(.visible)
        }
        .alert("无法保存图片", isPresented: Binding(
            get: { saveErrorMessage != nil },
            set: { if !$0 { saveErrorMessage = nil } }
        )) {
            Button("好", role: .cancel) { saveErrorMessage = nil }
        } message: {
            Text(saveErrorMessage ?? "请重试")
        }
    }

    private func expandedLetterBinding(for themeID: String) -> Binding<String?> {
        Binding(
            get: { expandedLetterByTheme[themeID] },
            set: { letter in
                if let letter {
                    expandedLetterByTheme[themeID] = letter
                } else {
                    expandedLetterByTheme.removeValue(forKey: themeID)
                }
            }
        )
    }

    private func presentPhotoSource(for letter: String, theme: LifeScribeTheme) {
        photoTarget = NativePhotoTarget(themeID: theme.id, letter: letter)
        isPhotoSourcePresented = true
    }

    private func beginEditing(_ image: UIImage) {
        guard let target = photoTarget else { return }
        editableImage = NativeEditableImage(
            themeID: target.themeID,
            letter: target.letter,
            image: image,
            existingURL: nil
        )
    }

    private func save(_ image: UIImage, sourceFrame: CGRect, for item: NativeEditableImage) {
        let frameKey = "\(item.themeID)|\(item.letter)"
        let targetFrame = letterFrames[frameKey]
        editableImage = nil
        photoTarget = nil

        guard let targetFrame, sourceFrame.width > 0, sourceFrame.height > 0 else {
            persistPhoto(
                image,
                letter: item.letter,
                themeID: item.themeID,
                replacing: item.existingURL
            )
            return
        }

        NativePhotoFlightAnimator.animate(
            image: image,
            from: sourceFrame,
            to: targetFrame.insetBy(dx: 5, dy: 5),
            finalRotation: nativeSelectedRotation(for: item.letter)
        ) {
            persistPhoto(
                image,
                letter: item.letter,
                themeID: item.themeID,
                replacing: item.existingURL
            )
        }
    }

    private func persistPhoto(
        _ image: UIImage,
        letter: String,
        themeID: String,
        replacing existingURL: URL?
    ) {
        do {
            try store.saveImage(
                image,
                for: letter,
                themeID: themeID,
                replacing: existingURL
            )
            expandedLetterByTheme[themeID] = letter
        } catch {
            saveErrorMessage = error.localizedDescription
        }
    }

    private func deleteImage(_ url: URL, for letter: String, theme: LifeScribeTheme) {
        do {
            try store.deleteImage(at: url)
            if store.imageURLs(for: letter, theme: theme).isEmpty {
                expandedLetterByTheme.removeValue(forKey: theme.id)
            }
        } catch {
            saveErrorMessage = error.localizedDescription
        }
    }

    private func beginCreatingTheme() {
        newThemeName = ""
        isCreatingTheme = true
    }

    private func createTheme() {
        guard !newThemeName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        store.createTheme(named: newThemeName)
        isCreatingTheme = false
        showThemeTag()
    }

    private func beginRenamingTheme(_ theme: LifeScribeTheme) {
        renameText = theme.name
        renamingTheme = theme
    }

    private func showThemeTag(hideAfterDelay: Bool = true) {
        themeTagTask?.cancel()
        withAnimation(.easeOut(duration: 0.18)) {
            isThemeTagVisible = true
        }
        guard hideAfterDelay else { return }
        themeTagTask = Task {
            try? await Task.sleep(for: .seconds(1.15))
            guard !Task.isCancelled else { return }
            await MainActor.run {
                withAnimation(.easeIn(duration: 0.24)) {
                    isThemeTagVisible = false
                }
            }
        }
    }
}

private struct NativeThemePage: View {
    @ObservedObject var store: LifeScribeStore
    let theme: LifeScribeTheme
    let topInset: CGFloat
    let bottomInset: CGFloat
    @Binding var expandedLetter: String?
    let onAdd: (String) -> Void
    let onDelete: (URL, String) -> Void
    let onScrollOffsetChange: (CGFloat) -> Void

    private let letters = (65...90).compactMap { UnicodeScalar($0).map(String.init) }

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 12) {
                ForEach(0..<9, id: \.self) { rowIndex in
                    let rowLetters = Array(letters.dropFirst(rowIndex * 3).prefix(3))

                    HStack(spacing: 12) {
                        ForEach(rowLetters, id: \.self) { letter in
                            let urls = store.imageURLs(for: letter, theme: theme)
                            Button {
                                handleLetterTap(letter, urls: urls)
                            } label: {
                                NativeLetterCell(
                                    letter: letter,
                                    imageURL: store.imageURL(for: letter, theme: theme),
                                    isSelected: expandedLetter == letter
                                )
                            }
                            .buttonStyle(.plain)
                            .background {
                                GeometryReader { geometry in
                                    Color.clear.preference(
                                        key: NativeLetterFramePreferenceKey.self,
                                        value: ["\(theme.id)|\(letter)": geometry.frame(in: .global)]
                                    )
                                }
                            }
                        }

                        if rowLetters.count < 3 {
                            ForEach(rowLetters.count..<3, id: \.self) { _ in
                                Color.clear
                                    .frame(maxWidth: .infinity)
                                    .aspectRatio(1, contentMode: .fit)
                            }
                        }
                    }

                    if let letter = expandedLetter,
                       rowLetters.contains(letter) {
                        let urls = store.imageURLs(for: letter, theme: theme)
                        NativeLetterExpansionRail(
                            letter: letter,
                            imageURLs: urls,
                            selectedURL: store.imageURL(for: letter, theme: theme),
                            canDelete: { store.canDeleteImage(at: $0, themeID: theme.id) },
                            onSelect: { url in
                                withAnimation(.snappy(duration: 0.26)) {
                                    store.selectPrimaryImage(url, for: letter, themeID: theme.id)
                                }
                            },
                            onAdd: { onAdd(letter) },
                            onDelete: { onDelete($0, letter) }
                        )
                        .transition(.opacity.combined(with: .move(edge: .top)))
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, topInset + 10)
            .padding(.bottom, bottomInset)
        }
        .scrollIndicators(.hidden)
        .onScrollGeometryChange(for: CGFloat.self) { geometry in
            geometry.contentOffset.y + geometry.contentInsets.top
        } action: { _, offset in
            onScrollOffsetChange(max(0, offset))
        }
        .contentMargins(.top, 0, for: .scrollContent)
    }

    private func handleLetterTap(_ letter: String, urls: [URL]) {
        if urls.isEmpty {
            onAdd(letter)
            return
        }

        withAnimation(.snappy(duration: 0.28)) {
            expandedLetter = expandedLetter == letter ? nil : letter
        }
    }
}

private struct NativeCreateThemePage: View {
    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: "plus")
                .font(.system(size: 24, weight: .medium))
                .frame(width: 56, height: 56)
                .lifeScribeGlass(cornerRadius: 28, interactive: false)
            Text("新建主题")
                .font(.system(size: 15, weight: .medium))
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

private struct NativeLetterCell: View {
    let letter: String
    let imageURL: URL?
    let isSelected: Bool

    var body: some View {
        ZStack {
            if imageURL == nil {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(LifeScribePalette.subtleSurface)
                    .lifeScribeGlass(cornerRadius: 12, interactive: true)
            }

            if let imageURL {
                NativeDeckLetterImage(imageURL: imageURL, isSelected: isSelected)
            } else {
                Text(letter)
                    .font(.system(size: 17, weight: .medium, design: .rounded))
                    .foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity)
        .aspectRatio(1, contentMode: .fit)
        .contentShape(Rectangle())
    }

}

private func nativeCardRotation(for url: URL) -> Double {
    let checksum = url.absoluteString.unicodeScalars.reduce(UInt64(0)) {
        ($0 &* 31) &+ UInt64($1.value)
    }
    let value = Double(Int(checksum % 13) - 6)
    return abs(value) < 1 ? 0 : value
}

private struct NativeDeckLetterImage: View {
    let imageURL: URL
    let isSelected: Bool

    @State private var visibleURL: URL
    @State private var outgoingURL: URL?
    @State private var isSwapComplete = true
    @State private var swapID = UUID()

    init(imageURL: URL, isSelected: Bool) {
        self.imageURL = imageURL
        self.isSelected = isSelected
        _visibleURL = State(initialValue: imageURL)
    }

    var body: some View {
        ZStack {
            if let outgoingURL {
                cardImage(outgoingURL, isOutgoing: true)
                    .zIndex(0)
            }

            cardImage(visibleURL, isOutgoing: false)
                .zIndex(1)
        }
        .onChange(of: imageURL) { _, newURL in
            guard newURL != visibleURL else { return }
            let currentSwapID = UUID()
            swapID = currentSwapID
            outgoingURL = visibleURL
            visibleURL = newURL
            isSwapComplete = false

            DispatchQueue.main.async {
                withAnimation(.timingCurve(0.2, 0.75, 0.25, 1, duration: 0.5)) {
                    isSwapComplete = true
                }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.56) {
                guard swapID == currentSwapID else { return }
                outgoingURL = nil
            }
        }
    }

    @ViewBuilder
    private func cardImage(_ url: URL, isOutgoing: Bool) -> some View {
        if let image = NativeImageCache.shared.image(at: url) {
            let baseScale: CGFloat = isSelected ? 1.16 : 1
            Image(uiImage: image)
                .resizable()
                .scaledToFit()
                .padding(5)
                .scaleEffect(
                    isOutgoing
                        ? baseScale * (isSwapComplete ? 0.82 : 1)
                        : baseScale * (isSwapComplete ? 1 : 0.88)
                )
                .rotationEffect(.degrees(
                    isSelected
                        ? nativeCardRotation(for: url) + (isOutgoing && isSwapComplete ? 7 : 0)
                        : 0
                ))
                .offset(y: isOutgoing ? (isSwapComplete ? 30 : 0) : (isSwapComplete ? 0 : 22))
                .opacity(isOutgoing ? (isSwapComplete ? 0 : 1) : 1)
                .shadow(
                    color: isSelected ? Color.black.opacity(0.18) : .clear,
                    radius: isSelected ? 8 : 0,
                    x: 0,
                    y: isSelected ? 5 : 0
                )
                .animation(.snappy(duration: 0.28), value: isSelected)
        }
    }
}

private struct NativeLetterExpansionRail: View {
    let letter: String
    let imageURLs: [URL]
    let selectedURL: URL?
    let canDelete: (URL) -> Bool
    let onSelect: (URL) -> Void
    let onAdd: () -> Void
    let onDelete: (URL) -> Void

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 8), count: 6)

    var body: some View {
        LazyVGrid(columns: columns, spacing: 8) {
            ForEach(imageURLs, id: \.self) { url in
                if let image = NativeImageCache.shared.image(at: url) {
                    Button {
                        onSelect(url)
                    } label: {
                        ZStack {
                            if selectedURL == url {
                                RoundedRectangle(cornerRadius: 9, style: .continuous)
                                    .fill(.ultraThinMaterial)
                                    .overlay {
                                        RoundedRectangle(cornerRadius: 9, style: .continuous)
                                            .fill(LifeScribePalette.glassOverlay)
                                    }
                            }

                            Image(uiImage: image)
                                .resizable()
                                .scaledToFit()
                                .padding(4)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .aspectRatio(1, contentMode: .fit)
                        .contentShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
                        .scaleEffect(selectedURL == url ? 1.08 : 1)
                        .overlay {
                            if selectedURL == url {
                                RoundedRectangle(cornerRadius: 9, style: .continuous)
                                    .stroke(LifeScribePalette.glassStroke, lineWidth: 0.7)
                            }
                        }
                    }
                    .buttonStyle(.plain)
                    .zIndex(selectedURL == url ? 1 : 0)
                    .animation(.snappy(duration: 0.26), value: selectedURL)
                    .contextMenu {
                        if canDelete(url) {
                            Button(role: .destructive) {
                                onDelete(url)
                            } label: {
                                Label("删除照片", systemImage: "trash")
                            }
                        }
                    }
                    .accessibilityHint(canDelete(url) ? "点击设为首图，长按可以删除" : "点击设为首图")
                }
            }

            Button(action: onAdd) {
                Image(systemName: "plus")
                    .font(.system(size: 17, weight: .medium))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .lifeScribeGlass(cornerRadius: 10, interactive: true)
                    .opacity(0.58)
            }
            .buttonStyle(.plain)
            .frame(maxWidth: .infinity)
            .aspectRatio(1, contentMode: .fit)
            .accessibilityLabel("继续收集字母 \(letter)")
        }
        .padding(.horizontal, 5)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity)
    }
}

private struct NativeTopGlassTransition: View {
    private var fadeMask: LinearGradient {
        LinearGradient(
            stops: [
                .init(color: .black, location: 0),
                .init(color: .black.opacity(0.98), location: 0.34),
                .init(color: .black.opacity(0.8), location: 0.53),
                .init(color: .black.opacity(0.48), location: 0.7),
                .init(color: .black.opacity(0.16), location: 0.88),
                .init(color: .clear, location: 1),
            ],
            startPoint: .top,
            endPoint: .bottom
        )
    }

    var body: some View {
        ZStack {
            Rectangle()
                .fill(.ultraThinMaterial)

            LinearGradient(
                stops: [
                    .init(color: LifeScribePalette.topGlassStrong, location: 0),
                    .init(color: LifeScribePalette.topGlassMedium, location: 0.4),
                    .init(color: LifeScribePalette.topGlassWeak, location: 0.75),
                    .init(color: .clear, location: 1),
                ],
                startPoint: .top,
                endPoint: .bottom
            )
        }
        .mask(fadeMask)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

private struct NativeBottomBar: View {
    @ObservedObject var store: LifeScribeStore
    let isThemeTagVisible: Bool
    let onCompose: () -> Void
    let onThemeOverview: () -> Void
    let onRenameTheme: (LifeScribeTheme) -> Void
    let onDeleteTheme: (LifeScribeTheme) -> Void

    var body: some View {
        ZStack(alignment: .bottom) {
            HStack(spacing: 10) {
                Button(action: onCompose) {
                    HStack(spacing: 8) {
                        Image(systemName: "pencil")
                            .font(.system(size: 15, weight: .semibold))
                        Text("今天有什么想说的？")
                            .font(.system(size: 16))
                            .lineLimit(1)
                    }
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, minHeight: 50, alignment: .leading)
                    .padding(.horizontal, 16)
                    .lifeScribeGlass(cornerRadius: 25, interactive: true)
                }
                .buttonStyle(.plain)

                Button(action: onThemeOverview) {
                    Image(systemName: "rectangle.grid.3x2")
                        .font(.system(size: 18, weight: .medium))
                        .frame(width: 50, height: 50)
                        .lifeScribeGlass(cornerRadius: 25, interactive: true)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("查看全部主题")

                themeAction
            }

            if isThemeTagVisible {
                LifeScribeThemeIndicator(
                    themes: store.themes,
                    activeThemeID: store.activeThemeID
                )
                    .offset(y: -62)
                    .transition(.opacity.combined(with: .scale(scale: 0.92)))
                    .allowsHitTesting(false)
            }
        }
        .padding(.top, 26)
    }

    @ViewBuilder
    private var themeAction: some View {
        Menu {
            Button { onRenameTheme(store.activeTheme) } label: {
                Label("编辑主题", systemImage: "rectangle.and.pencil.and.ellipsis")
            }
            Divider()
            Button(role: .destructive) { onDeleteTheme(store.activeTheme) } label: {
                Label("删除主题", systemImage: "trash")
            }
        } label: {
            Image(systemName: "ellipsis")
                .font(.system(size: 18, weight: .semibold))
                .frame(width: 50, height: 50)
                .lifeScribeGlass(cornerRadius: 25, interactive: true)
        }
        .accessibilityLabel("主题菜单")
    }
}

struct LifeScribeThemeIndicator: View {
    let themes: [LifeScribeTheme]
    let activeThemeID: String

    private var activeIndex: Int {
        themes.firstIndex(where: { $0.id == activeThemeID }) ?? 0
    }

    var body: some View {
        VStack(spacing: 5) {
            Text(themes.indices.contains(activeIndex) ? themes[activeIndex].name : "主题")
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(.white)
                .blendMode(.difference)

            HStack(spacing: 5) {
                ForEach(Array(themes.enumerated()), id: \.element.id) { index, _ in
                    Circle()
                        .fill(Color.white.opacity(index == activeIndex ? 0.9 : 0.38))
                        .frame(width: index == activeIndex ? 6 : 5, height: index == activeIndex ? 6 : 5)
                        .blendMode(.difference)
                }
            }
        }
        .padding(.horizontal, 13)
        .padding(.vertical, 8)
    }
}

private struct NativeThemeOverviewSheet: View {
    @ObservedObject var store: LifeScribeStore
    let onSelect: (LifeScribeTheme) -> Void
    let onCreate: () -> Void

    var body: some View {
        NavigationStack {
            List {
                ForEach(store.themes) { theme in
                    Button { onSelect(theme) } label: {
                        HStack {
                            Text(theme.name)
                                .foregroundStyle(.primary)
                            Spacer()
                            if store.activeThemeID == theme.id {
                                Image(systemName: "checkmark")
                                    .fontWeight(.semibold)
                            }
                        }
                    }
                }
            }
            .navigationTitle("主题")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button(action: onCreate) {
                        Image(systemName: "plus")
                    }
                }
            }
        }
    }
}

private struct CreateThemeSheet: View {
    @Binding var name: String
    let onCancel: () -> Void
    let onCreate: () -> Void

    var body: some View {
        NavigationStack {
            VStack(spacing: 18) {
                TextField("例如：街边字母", text: $name)
                    .textInputAutocapitalization(.never)
                    .submitLabel(.done)
                    .padding(.horizontal, 14)
                    .frame(height: 48)
                    .lifeScribeGlass(cornerRadius: 14, interactive: true)
                    .onSubmit(onCreate)

                Button("创建", action: onCreate)
                    .buttonStyle(.borderedProminent)
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .frame(maxWidth: .infinity)
            }
            .padding(20)
            .navigationTitle("创建新主题")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消", action: onCancel)
                }
            }
        }
    }
}

struct LifeScribeBackground: View {
    @Environment(\.colorScheme) private var colorScheme

    private var isDark: Bool { colorScheme == .dark }

    private var gradientColors: [Color] {
        if isDark {
            return [
                Color(red: 0.54, green: 0.39, blue: 0.41),
                Color(red: 0.56, green: 0.47, blue: 0.37),
                Color(red: 0.48, green: 0.35, blue: 0.41),
                Color(red: 0.4, green: 0.34, blue: 0.42),
                Color(red: 0.51, green: 0.45, blue: 0.37),
            ]
        }

        return [
            Color(red: 1, green: 0.58, blue: 0.38),
            Color(red: 0.98, green: 0.76, blue: 0.34),
            Color(red: 0.96, green: 0.39, blue: 0.47),
            Color(red: 0.66, green: 0.36, blue: 0.62),
            Color(red: 0.96, green: 0.54, blue: 0.3),
        ]
    }

    var body: some View {
        GeometryReader { proxy in
            let width = proxy.size.width
            let height = proxy.size.height
            let spread = max(width, height)

            ZStack {
                LifeScribePalette.background

                TimelineView(.animation(minimumInterval: 1.0 / 30.0)) { timeline in
                    let time = timeline.date.timeIntervalSinceReferenceDate

                    ZStack {
                        diffuseOrb(
                            color: gradientColors[0],
                            strength: isDark ? 0.3 : 0.18,
                            diameter: spread * 1.02,
                            x: width * (0.12 + 0.25 * sin(time * 0.46)),
                            y: height * (0.2 + 0.18 * cos(time * 0.39)),
                            scale: 0.92 + 0.2 * sin(time * 0.31)
                        )

                        diffuseOrb(
                            color: gradientColors[1],
                            strength: isDark ? 0.27 : 0.14,
                            diameter: spread * 0.94,
                            x: width * (0.86 + 0.22 * cos(time * 0.52 + 0.8)),
                            y: height * (0.3 + 0.24 * sin(time * 0.37 + 1.1)),
                            scale: 0.86 + 0.22 * cos(time * 0.42)
                        )

                        diffuseOrb(
                            color: gradientColors[2],
                            strength: isDark ? 0.29 : 0.15,
                            diameter: spread * 1.08,
                            x: width * (0.28 + 0.28 * sin(time * 0.34 + 2.2)),
                            y: height * (0.82 + 0.2 * cos(time * 0.49 + 0.5)),
                            scale: 0.9 + 0.18 * sin(time * 0.57 + 1.3)
                        )

                        diffuseOrb(
                            color: gradientColors[3],
                            strength: isDark ? 0.26 : 0.085,
                            diameter: spread * 0.88,
                            x: width * (0.78 + 0.27 * cos(time * 0.41 + 2.7)),
                            y: height * (0.76 + 0.22 * sin(time * 0.56 + 1.9)),
                            scale: 0.82 + 0.24 * cos(time * 0.35 + 0.4)
                        )

                        diffuseOrb(
                            color: gradientColors[4],
                            strength: isDark ? 0.21 : 0.09,
                            diameter: spread * 0.66,
                            x: width * (0.5 + 0.2 * sin(time * 0.63 + 0.3)),
                            y: height * (0.52 + 0.3 * cos(time * 0.44 + 2.1)),
                            scale: 0.8 + 0.25 * sin(time * 0.48 + 1.7)
                        )
                    }
                    .blur(radius: isDark ? 28 : 30)
                    .blendMode(isDark ? .screen : .normal)
                }

                LinearGradient(
                    colors: isDark
                        ? [.white.opacity(0.035), .clear, gradientColors[3].opacity(0.055)]
                        : [.white.opacity(0.14), .clear, gradientColors[2].opacity(0.035)],
                    startPoint: .top,
                    endPoint: .bottom
                )

                Canvas { context, size in
                    for x in stride(from: 8.0, through: size.width, by: 24.0) {
                        for y in stride(from: 8.0, through: size.height, by: 24.0) {
                            let rect = CGRect(x: x, y: y, width: 3, height: 3)
                            context.fill(Path(ellipseIn: rect), with: .color(LifeScribePalette.dot))
                        }
                    }
                }
            }
        }
        .ignoresSafeArea()
    }

    private func diffuseOrb(
        color: Color,
        strength: Double,
        diameter: CGFloat,
        x: CGFloat,
        y: CGFloat,
        scale: CGFloat
    ) -> some View {
        Circle()
            .fill(
                RadialGradient(
                    colors: [
                        color.opacity(strength),
                        color.opacity(strength * 0.48),
                        color.opacity(strength * 0.12),
                        .clear,
                    ],
                    center: .center,
                    startRadius: 4,
                    endRadius: diameter * 0.5
                )
            )
            .frame(width: diameter, height: diameter)
            .scaleEffect(scale)
            .position(x: x, y: y)
            .allowsHitTesting(false)
    }
}

extension View {
    @ViewBuilder
    func lifeScribeGlass(cornerRadius: CGFloat, interactive: Bool) -> some View {
        background {
            RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                .fill(.ultraThinMaterial)
                .overlay {
                    RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                        .fill(LifeScribePalette.glassOverlay)
                }
        }
        .overlay {
            RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                .stroke(LifeScribePalette.glassStroke, lineWidth: 0.65)
        }
    }
}
