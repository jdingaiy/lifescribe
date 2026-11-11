import CoreImage
import ImageIO
import PhotosUI
import SwiftUI
import UIKit
import Vision

struct NativeEditableImage: Identifiable {
    let id = UUID()
    let themeID: String
    let letter: String
    let image: UIImage
    let existingURL: URL?
}

struct NativePhotoSourceSheet: View {
    @Environment(\.dismiss) private var dismiss
    @State private var selectedItem: PhotosPickerItem?
    @State private var isLoading = false
    @State private var errorMessage: String?

    let onImage: (UIImage) -> Void
    let onCamera: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            Capsule()
                .fill(Color.secondary.opacity(0.35))
                .frame(width: 38, height: 5)
                .padding(.top, 10)
                .padding(.bottom, 18)

            Text("添加字母图片")
                .font(.system(size: 18, weight: .semibold))
                .padding(.bottom, 18)

            PhotosPicker(selection: $selectedItem, matching: .images) {
                Label("从相册选择", systemImage: "photo.on.rectangle")
                    .frame(maxWidth: .infinity, minHeight: 52)
            }
            .buttonStyle(.bordered)
            .disabled(isLoading)

            Button {
                dismiss()
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: onCamera)
            } label: {
                Label("拍照", systemImage: "camera")
                    .frame(maxWidth: .infinity, minHeight: 52)
            }
            .buttonStyle(.bordered)
            .disabled(!UIImagePickerController.isSourceTypeAvailable(.camera) || isLoading)
            .padding(.top, 10)

            if isLoading {
                ProgressView("正在读取照片…")
                    .padding(.top, 16)
            }

            Spacer(minLength: 12)
        }
        .padding(.horizontal, 20)
        .onChange(of: selectedItem) { _, item in
            guard let item else { return }
            isLoading = true
            Task {
                do {
                    guard let data = try await item.loadTransferable(type: Data.self),
                          let image = NativeImageProcessor.decodeForEditing(data) else {
                        throw NativeImageProcessingError.cannotReadImage
                    }
                    await MainActor.run {
                        isLoading = false
                        dismiss()
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                            onImage(image)
                        }
                    }
                } catch {
                    await MainActor.run {
                        isLoading = false
                        errorMessage = error.localizedDescription
                    }
                }
            }
        }
        .alert("无法读取照片", isPresented: Binding(
            get: { errorMessage != nil },
            set: { if !$0 { errorMessage = nil } }
        )) {
            Button("好", role: .cancel) { errorMessage = nil }
        } message: {
            Text(errorMessage ?? "请换一张照片重试")
        }
    }
}

struct NativeCameraPicker: UIViewControllerRepresentable {
    @Environment(\.dismiss) private var dismiss
    let onImage: (UIImage) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(parent: self)
    }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let controller = UIImagePickerController()
        controller.sourceType = .camera
        controller.cameraCaptureMode = .photo
        controller.delegate = context.coordinator
        return controller
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UINavigationControllerDelegate, UIImagePickerControllerDelegate {
        let parent: NativeCameraPicker

        init(parent: NativeCameraPicker) {
            self.parent = parent
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            parent.dismiss()
        }

        func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            guard let image = info[.originalImage] as? UIImage else {
                parent.dismiss()
                return
            }
            parent.dismiss()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                self.parent.onImage(image)
            }
        }
    }
}

private enum NativeBackgroundChoice {
    case keep
    case remove
}

private struct NativeImagePreviewFramePreferenceKey: PreferenceKey {
    static var defaultValue: CGRect = .zero

    static func reduce(value: inout CGRect, nextValue: () -> CGRect) {
        value = nextValue()
    }
}

struct NativeImageEditor: View {
    @State private var originalImage: UIImage
    @State private var cutoutImage: UIImage?
    @State private var backgroundChoice: NativeBackgroundChoice = .remove
    @State private var isRemovingBackground = true
    @State private var hasStartedProcessing = false
    @State private var errorMessage: String?
    @State private var previewFrame: CGRect = .zero

    let letter: String
    let onCancel: () -> Void
    let onSave: (UIImage, CGRect) -> Void

    init(
        item: NativeEditableImage,
        onCancel: @escaping () -> Void,
        onSave: @escaping (UIImage, CGRect) -> Void
    ) {
        _originalImage = State(initialValue: NativeImageProcessor.preparedForEditing(item.image))
        letter = item.letter
        self.onCancel = onCancel
        self.onSave = onSave
    }

    var body: some View {
        NavigationStack {
            ZStack {
                LifeScribePalette.background.ignoresSafeArea()

                VStack(spacing: 14) {
                    ZStack {
                        if backgroundChoice == .remove {
                            CheckerboardBackground()
                        } else {
                            LifeScribePalette.editorSurface
                        }

                        Image(uiImage: displayedImage)
                            .resizable()
                            .scaledToFit()
                            .padding(14)

                        if isRemovingBackground {
                            LifeScribePalette.editorProgressVeil
                            ProgressView("正在快速抠图…")
                                .font(.system(size: 14, weight: .medium))
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .aspectRatio(1, contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 24, style: .continuous)
                            .stroke(LifeScribePalette.glassStroke, lineWidth: 1)
                    }
                    .background {
                        GeometryReader { geometry in
                            Color.clear.preference(
                                key: NativeImagePreviewFramePreferenceKey.self,
                                value: geometry.frame(in: .global)
                            )
                        }
                    }
                    .padding(.horizontal, 16)

                    HStack(spacing: 12) {
                        Button(action: toggleBackground) {
                            Label(backgroundToggleTitle, systemImage: backgroundToggleIcon)
                                .font(.system(size: 14, weight: .medium))
                                .frame(maxWidth: .infinity, minHeight: 50)
                                .lifeScribeGlass(cornerRadius: 25, interactive: true)
                        }
                        .buttonStyle(.plain)
                        .disabled(isRemovingBackground || (backgroundChoice == .keep && cutoutImage == nil))

                        Button {
                            onSave(displayedImage, previewFrame.insetBy(dx: 14, dy: 14))
                        } label: {
                            Text("保存为 \(letter)")
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(LifeScribePalette.actionForeground)
                                .frame(maxWidth: .infinity, minHeight: 50)
                                .background(LifeScribePalette.actionBackground, in: Capsule())
                        }
                        .buttonStyle(.plain)
                        .disabled(isRemovingBackground && backgroundChoice == .remove)
                    }
                    .padding(.horizontal, 16)
                }
                .padding(.top, 6)
                .padding(.bottom, 4)
            }
            .navigationTitle("收集字母 \(letter)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消", action: onCancel)
                }
            }
        }
        .onAppear { startBackgroundRemovalIfNeeded() }
        .onPreferenceChange(NativeImagePreviewFramePreferenceKey.self) { previewFrame = $0 }
        .alert("没有识别到清晰主体", isPresented: Binding(
            get: { errorMessage != nil },
            set: { if !$0 { errorMessage = nil } }
        )) {
            Button("保留原图", role: .cancel) {
                backgroundChoice = .keep
                errorMessage = nil
            }
        } message: {
            Text(errorMessage ?? "你仍然可以保留背景并保存这张图片。")
        }
    }

    private var displayedImage: UIImage {
        if backgroundChoice == .remove, let cutoutImage {
            return cutoutImage
        }
        return originalImage
    }

    private var backgroundToggleTitle: String {
        if isRemovingBackground { return "正在抠图" }
        return backgroundChoice == .remove ? "保留背景" : "去除背景"
    }

    private var backgroundToggleIcon: String {
        backgroundChoice == .remove ? "photo" : "person.crop.rectangle"
    }

    private func toggleBackground() {
        if backgroundChoice == .remove {
            backgroundChoice = .keep
        } else if cutoutImage != nil {
            backgroundChoice = .remove
        }
    }

    private func startBackgroundRemovalIfNeeded() {
        guard !hasStartedProcessing else { return }
        hasStartedProcessing = true
        isRemovingBackground = true

        Task {
            do {
                let result = try await NativeImageProcessor.removingBackground(from: originalImage)
                await MainActor.run {
                    cutoutImage = result
                    isRemovingBackground = false
                }
            } catch {
                await MainActor.run {
                    backgroundChoice = .keep
                    isRemovingBackground = false
                    errorMessage = "这张图片暂时无法自动识别主体，你仍然可以保留原图。"
                }
            }
        }
    }
}

private struct CheckerboardBackground: View {
    var body: some View {
        Canvas { context, size in
            let tile: CGFloat = 14
            for row in 0...Int(size.height / tile) {
                for column in 0...Int(size.width / tile) {
                    let color = (row + column).isMultiple(of: 2)
                        ? LifeScribePalette.editorSurface
                        : LifeScribePalette.subtleSurface
                    context.fill(
                        Path(CGRect(x: CGFloat(column) * tile, y: CGFloat(row) * tile, width: tile, height: tile)),
                        with: .color(color)
                    )
                }
            }
        }
    }
}

private enum NativeCropRatio: String, CaseIterable, Identifiable {
    case free = "自由"
    case square = "1:1"
    case portrait = "3:4"
    case story = "9:16"

    var id: String { rawValue }

    var value: CGFloat? {
        switch self {
        case .free: return nil
        case .square: return 1
        case .portrait: return 3.0 / 4.0
        case .story: return 9.0 / 16.0
        }
    }
}

private enum NativeCropCorner: CaseIterable {
    case topLeading
    case topTrailing
    case bottomLeading
    case bottomTrailing
}

private struct NativeCropView: View {
    let image: UIImage
    let onCancel: () -> Void
    let onApply: (UIImage) -> Void

    @State private var imageRect: CGRect = .zero
    @State private var cropRect: CGRect = .zero
    @State private var gestureStartRect: CGRect?
    @State private var selectedRatio: NativeCropRatio = .free

    private let minimumCropSize: CGFloat = 72

    var body: some View {
        NavigationStack {
            GeometryReader { proxy in
                let fittedRect = NativeImageProcessor.aspectFitRect(
                    imageSize: NativeImageProcessor.normalized(image).size,
                    canvasSize: proxy.size
                )

                ZStack {
                    Color.black.ignoresSafeArea()

                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()
                        .frame(width: fittedRect.width, height: fittedRect.height)
                        .position(x: fittedRect.midX, y: fittedRect.midY)

                    NativeCropShade(cropRect: cropRect)
                        .fill(.black.opacity(0.58), style: FillStyle(eoFill: true))
                        .allowsHitTesting(false)

                    Rectangle()
                        .fill(.clear)
                        .frame(width: cropRect.width, height: cropRect.height)
                        .overlay {
                            Rectangle()
                                .stroke(.white, lineWidth: 1.5)
                        }
                        .overlay {
                            cropGrid
                        }
                        .position(x: cropRect.midX, y: cropRect.midY)
                        .contentShape(Rectangle())
                        .gesture(moveGesture)

                    ForEach(NativeCropCorner.allCases, id: \.self) { corner in
                        Circle()
                            .fill(.white)
                            .frame(width: 24, height: 24)
                            .overlay(Circle().stroke(.black.opacity(0.18), lineWidth: 1))
                            .position(handlePosition(for: corner))
                            .gesture(resizeGesture(for: corner))
                    }
                }
                .onAppear { updateGeometry(to: fittedRect, forceReset: cropRect == .zero) }
                .onChange(of: proxy.size) { _, _ in updateGeometry(to: fittedRect, forceReset: false) }
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("取消", action: onCancel)
                            .foregroundStyle(.white)
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("完成") {
                            guard let result = NativeImageProcessor.crop(
                                image,
                                displayCropRect: cropRect,
                                imageDisplayRect: imageRect
                            ) else { return }
                            onApply(result)
                        }
                        .fontWeight(.semibold)
                        .foregroundStyle(.white)
                    }
                }
            }
            .safeAreaInset(edge: .bottom) {
                Picker("裁剪比例", selection: $selectedRatio) {
                    ForEach(NativeCropRatio.allCases) { ratio in
                        Text(ratio.rawValue).tag(ratio)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .background(.ultraThinMaterial)
                .onChange(of: selectedRatio) { _, ratio in
                    applyRatio(ratio)
                }
            }
            .navigationTitle("裁剪")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(.black, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
        }
    }

    private var cropGrid: some View {
        ZStack {
            HStack(spacing: 0) {
                Spacer()
                Rectangle().fill(.white.opacity(0.5)).frame(width: 0.5)
                Spacer()
                Rectangle().fill(.white.opacity(0.5)).frame(width: 0.5)
                Spacer()
            }
            VStack(spacing: 0) {
                Spacer()
                Rectangle().fill(.white.opacity(0.5)).frame(height: 0.5)
                Spacer()
                Rectangle().fill(.white.opacity(0.5)).frame(height: 0.5)
                Spacer()
            }
        }
    }

    private var moveGesture: some Gesture {
        DragGesture()
            .onChanged { value in
                if gestureStartRect == nil { gestureStartRect = cropRect }
                guard let start = gestureStartRect else { return }
                var moved = start.offsetBy(dx: value.translation.width, dy: value.translation.height)
                moved.origin.x = min(max(moved.minX, imageRect.minX), imageRect.maxX - moved.width)
                moved.origin.y = min(max(moved.minY, imageRect.minY), imageRect.maxY - moved.height)
                cropRect = moved
            }
            .onEnded { _ in gestureStartRect = nil }
    }

    private func resizeGesture(for corner: NativeCropCorner) -> some Gesture {
        DragGesture()
            .onChanged { value in
                if gestureStartRect == nil { gestureStartRect = cropRect }
                guard let start = gestureStartRect else { return }
                selectedRatio = .free
                cropRect = resizedRect(
                    start,
                    corner: corner,
                    translation: value.translation
                )
            }
            .onEnded { _ in gestureStartRect = nil }
    }

    private func resizedRect(
        _ start: CGRect,
        corner: NativeCropCorner,
        translation: CGSize
    ) -> CGRect {
        var minX = start.minX
        var minY = start.minY
        var maxX = start.maxX
        var maxY = start.maxY

        switch corner {
        case .topLeading:
            minX = min(max(start.minX + translation.width, imageRect.minX), maxX - minimumCropSize)
            minY = min(max(start.minY + translation.height, imageRect.minY), maxY - minimumCropSize)
        case .topTrailing:
            maxX = max(min(start.maxX + translation.width, imageRect.maxX), minX + minimumCropSize)
            minY = min(max(start.minY + translation.height, imageRect.minY), maxY - minimumCropSize)
        case .bottomLeading:
            minX = min(max(start.minX + translation.width, imageRect.minX), maxX - minimumCropSize)
            maxY = max(min(start.maxY + translation.height, imageRect.maxY), minY + minimumCropSize)
        case .bottomTrailing:
            maxX = max(min(start.maxX + translation.width, imageRect.maxX), minX + minimumCropSize)
            maxY = max(min(start.maxY + translation.height, imageRect.maxY), minY + minimumCropSize)
        }
        return CGRect(x: minX, y: minY, width: maxX - minX, height: maxY - minY)
    }

    private func handlePosition(for corner: NativeCropCorner) -> CGPoint {
        switch corner {
        case .topLeading: return CGPoint(x: cropRect.minX, y: cropRect.minY)
        case .topTrailing: return CGPoint(x: cropRect.maxX, y: cropRect.minY)
        case .bottomLeading: return CGPoint(x: cropRect.minX, y: cropRect.maxY)
        case .bottomTrailing: return CGPoint(x: cropRect.maxX, y: cropRect.maxY)
        }
    }

    private func updateGeometry(to newImageRect: CGRect, forceReset: Bool) {
        let oldImageRect = imageRect
        imageRect = newImageRect
        guard newImageRect.width > 0, newImageRect.height > 0 else { return }

        if forceReset || cropRect == .zero || oldImageRect == .zero {
            cropRect = newImageRect.insetBy(dx: newImageRect.width * 0.05, dy: newImageRect.height * 0.05)
            return
        }

        let normalized = CGRect(
            x: (cropRect.minX - oldImageRect.minX) / oldImageRect.width,
            y: (cropRect.minY - oldImageRect.minY) / oldImageRect.height,
            width: cropRect.width / oldImageRect.width,
            height: cropRect.height / oldImageRect.height
        )
        cropRect = CGRect(
            x: newImageRect.minX + normalized.minX * newImageRect.width,
            y: newImageRect.minY + normalized.minY * newImageRect.height,
            width: normalized.width * newImageRect.width,
            height: normalized.height * newImageRect.height
        )
    }

    private func applyRatio(_ ratio: NativeCropRatio) {
        guard let value = ratio.value, imageRect.width > 0, imageRect.height > 0 else { return }
        let imageRatio = imageRect.width / imageRect.height
        let size: CGSize
        if imageRatio > value {
            size = CGSize(width: imageRect.height * value, height: imageRect.height)
        } else {
            size = CGSize(width: imageRect.width, height: imageRect.width / value)
        }
        cropRect = CGRect(
            x: imageRect.midX - size.width / 2,
            y: imageRect.midY - size.height / 2,
            width: size.width,
            height: size.height
        ).insetBy(dx: 8, dy: 8)
    }
}

private struct NativeCropShade: Shape {
    let cropRect: CGRect

    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.addRect(rect)
        path.addRect(cropRect)
        return path
    }
}

private struct NativeEraseStroke: Identifiable {
    let id = UUID()
    var points: [CGPoint]
}

private struct NativeEraserView: View {
    let image: UIImage
    let onCancel: () -> Void
    let onApply: (UIImage) -> Void

    @State private var strokes: [NativeEraseStroke] = []
    @State private var isDrawing = false
    @State private var brushSize: CGFloat = 28

    var body: some View {
        NavigationStack {
            GeometryReader { proxy in
                let canvasSize = proxy.size
                ZStack {
                    Color(red: 0.93, green: 0.92, blue: 0.89)
                    CheckerboardBackground()

                    Image(uiImage: image)
                        .resizable()
                        .scaledToFit()

                    Canvas { context, _ in
                        for stroke in strokes where !stroke.points.isEmpty {
                            var path = Path()
                            path.move(to: stroke.points[0])
                            for point in stroke.points.dropFirst() {
                                path.addLine(to: point)
                            }
                            context.stroke(
                                path,
                                with: .color(.white.opacity(0.78)),
                                style: StrokeStyle(lineWidth: brushSize * 2, lineCap: .round, lineJoin: .round)
                            )
                        }
                    }
                    .contentShape(Rectangle())
                    .gesture(
                        DragGesture(minimumDistance: 0)
                            .onChanged { value in
                                if !isDrawing {
                                    strokes.append(NativeEraseStroke(points: [value.location]))
                                    isDrawing = true
                                } else if !strokes.isEmpty {
                                    strokes[strokes.count - 1].points.append(value.location)
                                }
                            }
                            .onEnded { _ in isDrawing = false }
                    )
                }
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("取消", action: onCancel)
                    }
                    ToolbarItemGroup(placement: .confirmationAction) {
                        Button {
                            _ = strokes.popLast()
                        } label: {
                            Image(systemName: "arrow.uturn.backward")
                        }
                        .disabled(strokes.isEmpty)

                        Button("完成") {
                            let result = NativeImageProcessor.erasing(
                                image,
                                strokes: strokes.map(\.points),
                                brushSize: brushSize,
                                canvasSize: canvasSize
                            )
                            onApply(result)
                        }
                        .fontWeight(.semibold)
                    }
                }
            }
            .safeAreaInset(edge: .bottom) {
                HStack {
                    Image(systemName: "circle.fill").font(.system(size: 8))
                    Slider(value: $brushSize, in: 12...52)
                    Image(systemName: "circle.fill").font(.system(size: 22))
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
                .background(.ultraThinMaterial)
            }
            .navigationTitle("手动擦除")
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}

enum NativeImageProcessor {
    private static let renderContext = CIContext(options: [.cacheIntermediates: true])

    static func normalized(_ image: UIImage) -> UIImage {
        guard image.imageOrientation != .up else { return image }
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = image.scale
        format.opaque = false
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
    }

    static func decodeForEditing(_ data: Data, maxPixelDimension: CGFloat = 2048) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixelDimension,
        ]
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
            return nil
        }
        return UIImage(cgImage: cgImage, scale: 1, orientation: .up)
    }

    static func preparedForEditing(_ inputImage: UIImage, maxPixelDimension: CGFloat = 2048) -> UIImage {
        let image = normalized(inputImage)
        guard let source = image.cgImage else { return image }
        let width = CGFloat(source.width)
        let height = CGFloat(source.height)
        let longestSide = max(width, height)
        guard longestSide > maxPixelDimension else { return image }

        let scale = maxPixelDimension / longestSide
        let targetSize = CGSize(
            width: max(1, floor(width * scale)),
            height: max(1, floor(height * scale))
        )
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        format.opaque = false
        return UIGraphicsImageRenderer(size: targetSize, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: targetSize))
        }
    }

    static func removingBackground(from inputImage: UIImage) async throws -> UIImage {
        guard #available(iOS 17.0, *) else {
            throw NativeImageProcessingError.visionUnavailable
        }

        let image = normalized(inputImage)
        guard let cgImage = image.cgImage else {
            throw NativeImageProcessingError.cannotReadImage
        }

        return try await Task.detached(priority: .userInitiated) {
            let request = VNGenerateForegroundInstanceMaskRequest()
            let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
            try handler.perform([request])

            guard let observation = request.results?.first,
                  !observation.allInstances.isEmpty else {
                throw NativeImageProcessingError.noForeground
            }

            let pixelBuffer = try observation.generateMaskedImage(
                ofInstances: observation.allInstances,
                from: handler,
                croppedToInstancesExtent: true
            )
            let ciImage = CIImage(cvPixelBuffer: pixelBuffer)
            guard let result = renderContext.createCGImage(ciImage, from: ciImage.extent) else {
                throw NativeImageProcessingError.cannotEncodeImage
            }
            return UIImage(cgImage: result)
        }.value
    }

    static func centerCrop(_ inputImage: UIImage, aspectRatio: CGFloat) -> UIImage? {
        let image = normalized(inputImage)
        guard let source = image.cgImage, aspectRatio > 0 else { return nil }
        let width = CGFloat(source.width)
        let height = CGFloat(source.height)
        let currentRatio = width / height

        let cropRect: CGRect
        if currentRatio > aspectRatio {
            let cropWidth = height * aspectRatio
            cropRect = CGRect(x: (width - cropWidth) / 2, y: 0, width: cropWidth, height: height)
        } else {
            let cropHeight = width / aspectRatio
            cropRect = CGRect(x: 0, y: (height - cropHeight) / 2, width: width, height: cropHeight)
        }

        guard let cropped = source.cropping(to: cropRect.integral) else { return nil }
        return UIImage(cgImage: cropped, scale: image.scale, orientation: .up)
    }

    static func crop(
        _ inputImage: UIImage,
        displayCropRect: CGRect,
        imageDisplayRect: CGRect
    ) -> UIImage? {
        let image = normalized(inputImage)
        guard let source = image.cgImage,
              imageDisplayRect.width > 0,
              imageDisplayRect.height > 0 else { return nil }

        let scaleX = CGFloat(source.width) / imageDisplayRect.width
        let scaleY = CGFloat(source.height) / imageDisplayRect.height
        let intersection = displayCropRect.intersection(imageDisplayRect)
        guard !intersection.isNull, intersection.width > 1, intersection.height > 1 else { return nil }

        let pixelRect = CGRect(
            x: (intersection.minX - imageDisplayRect.minX) * scaleX,
            y: (intersection.minY - imageDisplayRect.minY) * scaleY,
            width: intersection.width * scaleX,
            height: intersection.height * scaleY
        ).integral.intersection(CGRect(x: 0, y: 0, width: source.width, height: source.height))

        guard let cropped = source.cropping(to: pixelRect) else { return nil }
        return UIImage(cgImage: cropped, scale: image.scale, orientation: .up)
    }

    static func erasing(
        _ inputImage: UIImage,
        strokes: [[CGPoint]],
        brushSize: CGFloat,
        canvasSize: CGSize
    ) -> UIImage {
        let image = normalized(inputImage)
        guard let source = image.cgImage,
              canvasSize.width > 0,
              canvasSize.height > 0 else { return image }

        let pixelSize = CGSize(width: source.width, height: source.height)
        let fittedRect = aspectFitRect(imageSize: pixelSize, canvasSize: canvasSize)
        guard fittedRect.width > 0, fittedRect.height > 0 else { return image }

        let scale = pixelSize.width / fittedRect.width
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        format.opaque = false

        return UIGraphicsImageRenderer(size: pixelSize, format: format).image { rendererContext in
            image.draw(in: CGRect(origin: .zero, size: pixelSize))
            let context = rendererContext.cgContext
            context.setBlendMode(.clear)
            context.setLineCap(.round)
            context.setLineJoin(.round)
            context.setLineWidth(brushSize * 2 * scale)

            for stroke in strokes {
                let mapped = stroke.compactMap { point -> CGPoint? in
                    guard fittedRect.insetBy(dx: -brushSize, dy: -brushSize).contains(point) else { return nil }
                    return CGPoint(
                        x: (point.x - fittedRect.minX) * scale,
                        y: (point.y - fittedRect.minY) * scale
                    )
                }
                guard let first = mapped.first else { continue }
                context.beginPath()
                context.move(to: first)
                for point in mapped.dropFirst() { context.addLine(to: point) }
                if mapped.count == 1 {
                    context.addLine(to: CGPoint(x: first.x + 0.1, y: first.y + 0.1))
                }
                context.strokePath()
            }
        }
    }

    static func aspectFitRect(imageSize: CGSize, canvasSize: CGSize) -> CGRect {
        let scale = min(canvasSize.width / imageSize.width, canvasSize.height / imageSize.height)
        let size = CGSize(width: imageSize.width * scale, height: imageSize.height * scale)
        return CGRect(
            x: (canvasSize.width - size.width) / 2,
            y: (canvasSize.height - size.height) / 2,
            width: size.width,
            height: size.height
        )
    }
}

enum NativeImageProcessingError: LocalizedError {
    case cannotReadImage
    case visionUnavailable
    case noForeground
    case cannotEncodeImage

    var errorDescription: String? {
        switch self {
        case .cannotReadImage:
            return "无法读取这张照片"
        case .visionUnavailable:
            return "快速抠图需要 iOS 17 或更高版本"
        case .noForeground:
            return "没有识别到清晰主体，请换一张照片重试"
        case .cannotEncodeImage:
            return "图片处理完成，但无法生成结果"
        }
    }
}
