import Combine
import Foundation
import UIKit

final class NativeImageCache {
    static let shared = NativeImageCache()

    private let cache = NSCache<NSURL, UIImage>()

    private init() {
        cache.countLimit = 120
        cache.totalCostLimit = 96 * 1024 * 1024
    }

    func image(at url: URL) -> UIImage? {
        let key = url as NSURL
        if let cached = cache.object(forKey: key) { return cached }
        guard let image = UIImage(contentsOfFile: url.path) else { return nil }
        cache.setObject(image, forKey: key, cost: image.pixelCost)
        return image
    }

    func store(_ image: UIImage, at url: URL) {
        cache.setObject(image, forKey: url as NSURL, cost: image.pixelCost)
    }

    func remove(_ url: URL) {
        cache.removeObject(forKey: url as NSURL)
    }

    func removeAll() {
        cache.removeAllObjects()
    }
}

private extension UIImage {
    var pixelCost: Int {
        guard let cgImage else { return 0 }
        return cgImage.bytesPerRow * cgImage.height
    }
}

@MainActor
final class LifeScribeStore: ObservableObject {
    @Published private(set) var customThemes: [LifeScribeTheme] = []
    @Published private(set) var assetRevision = UUID()
    @Published private(set) var hiddenBuiltInThemeIDs: Set<String> = []
    @Published private(set) var builtInNameOverrides: [String: String] = [:]
    @Published var activeThemeID: String {
        didSet { defaults.set(activeThemeID, forKey: Keys.activeThemeID) }
    }

    private let defaults: UserDefaults
    private var randomFoldersByLetter: [String: [String]] = [:]
    private var primaryImageSelections: [String: String] = [:]

    var themes: [LifeScribeTheme] {
        let builtIns = [LifeScribeTheme.random, LifeScribeTheme.home]
            .filter { !hiddenBuiltInThemeIDs.contains($0.id) }
            .map { theme in
                var theme = theme
                if let name = builtInNameOverrides[theme.id] { theme.name = name }
                return theme
            }
        return builtIns + customThemes
    }

    var activeTheme: LifeScribeTheme {
        themes.first(where: { $0.id == activeThemeID }) ?? .home
    }

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        let hasInstalledHomeLayout = defaults.bool(forKey: Keys.hasInstalledHomeLayout)
        self.activeThemeID = hasInstalledHomeLayout
            ? (defaults.string(forKey: Keys.activeThemeID) ?? LifeScribeTheme.home.id)
            : LifeScribeTheme.home.id
        self.customThemes = Self.loadCustomThemes(from: defaults)
        self.hiddenBuiltInThemeIDs = Set(defaults.stringArray(forKey: Keys.hiddenBuiltInThemeIDs) ?? [])
        self.builtInNameOverrides = defaults.dictionary(forKey: Keys.builtInNameOverrides) as? [String: String] ?? [:]
        self.primaryImageSelections = defaults.dictionary(forKey: Keys.primaryImageSelections) as? [String: String] ?? [:]
        if !themes.contains(where: { $0.id == activeThemeID }) {
            activeThemeID = themes.first?.id ?? LifeScribeTheme.home.id
        }
        defaults.set(true, forKey: Keys.hasInstalledHomeLayout)
        reshuffleRandomTheme()
    }

    func select(_ theme: LifeScribeTheme) {
        activeThemeID = theme.id
    }

    func createTheme(named rawName: String) {
        let name = rawName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }

        let theme = LifeScribeTheme(
            id: "custom_\(UUID().uuidString.lowercased())",
            name: name,
            kind: .custom,
            assetFolder: nil
        )
        customThemes.append(theme)
        activeThemeID = theme.id
        saveCustomThemes()
    }

    func renameTheme(_ theme: LifeScribeTheme, to rawName: String) {
        let name = rawName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        if let index = customThemes.firstIndex(where: { $0.id == theme.id }) {
            customThemes[index].name = name
            saveCustomThemes()
        } else {
            builtInNameOverrides[theme.id] = name
            defaults.set(builtInNameOverrides, forKey: Keys.builtInNameOverrides)
        }
    }

    func deleteTheme(_ theme: LifeScribeTheme) {
        guard themes.count > 1 else { return }
        if theme.kind == .custom {
            customThemes.removeAll(where: { $0.id == theme.id })
            saveCustomThemes()
        } else {
            hiddenBuiltInThemeIDs.insert(theme.id)
            defaults.set(Array(hiddenBuiltInThemeIDs), forKey: Keys.hiddenBuiltInThemeIDs)
        }
        try? FileManager.default.removeItem(at: themeDirectory(for: theme.id))
        NativeImageCache.shared.removeAll()
        if activeThemeID == theme.id {
            activeThemeID = themes.first?.id ?? LifeScribeTheme.home.id
        }
    }

    func imageURL(for letter: String, theme: LifeScribeTheme) -> URL? {
        let normalizedLetter = letter.uppercased()
        let urls = imageURLs(for: normalizedLetter, theme: theme)
        let key = primarySelectionKey(themeID: theme.id, letter: normalizedLetter)
        if let selectedValue = primaryImageSelections[key],
           let selected = urls.first(where: { $0.absoluteString == selectedValue }) {
            return selected
        }
        return urls.first
    }

    func imageURLs(for letter: String, theme: LifeScribeTheme) -> [URL] {
        _ = assetRevision
        let normalizedLetter = letter.uppercased()
        let saved = storedImageURLs(for: normalizedLetter, themeID: theme.id)

        let urls: [URL]
        if theme.kind == .random {
            let bundled = (randomFoldersByLetter[normalizedLetter] ?? [])
                .compactMap { NativeLetterLibrary.imageURL(for: normalizedLetter, folder: $0) }
            urls = saved + bundled
        } else {
            urls = saved
        }

        return urls
    }

    @discardableResult
    func saveImage(
        _ image: UIImage,
        for letter: String,
        themeID: String,
        replacing existingURL: URL? = nil
    ) throws -> URL {
        let directory = themeDirectory(for: themeID)
            .appendingPathComponent(letter.uppercased(), isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)

        guard let data = image.pngData() else { throw AssetError.cannotEncodeImage }
        let url = existingURL ?? directory.appendingPathComponent("\(UUID().uuidString.lowercased()).png")
        if let existingURL { NativeImageCache.shared.remove(existingURL) }
        try data.write(to: url, options: .atomic)
        NativeImageCache.shared.store(image, at: url)
        primaryImageSelections[primarySelectionKey(themeID: themeID, letter: letter)] = url.absoluteString
        defaults.set(primaryImageSelections, forKey: Keys.primaryImageSelections)
        assetRevision = UUID()
        return url
    }

    func selectPrimaryImage(_ url: URL, for letter: String, themeID: String) {
        primaryImageSelections[primarySelectionKey(themeID: themeID, letter: letter)] = url.absoluteString
        defaults.set(primaryImageSelections, forKey: Keys.primaryImageSelections)
        assetRevision = UUID()
    }

    func deleteImage(at url: URL) throws {
        NativeImageCache.shared.remove(url)
        try FileManager.default.removeItem(at: url)
        primaryImageSelections = primaryImageSelections.filter { $0.value != url.absoluteString }
        defaults.set(primaryImageSelections, forKey: Keys.primaryImageSelections)
        assetRevision = UUID()
    }

    func canDeleteImage(at url: URL, themeID: String) -> Bool {
        let themePath = themeDirectory(for: themeID).standardizedFileURL.path
        return url.standardizedFileURL.path.hasPrefix(themePath + "/")
    }

    func storedImageURLs(for letter: String, themeID: String) -> [URL] {
        _ = assetRevision
        let directory = themeDirectory(for: themeID)
            .appendingPathComponent(letter.uppercased(), isDirectory: true)
        let keys: Set<URLResourceKey> = [.contentModificationDateKey]
        let urls = (try? FileManager.default.contentsOfDirectory(
            at: directory,
            includingPropertiesForKeys: Array(keys),
            options: [.skipsHiddenFiles]
        )) ?? []
        return urls.sorted { lhs, rhs in
            let leftDate = try? lhs.resourceValues(forKeys: keys).contentModificationDate
            let rightDate = try? rhs.resourceValues(forKeys: keys).contentModificationDate
            return (leftDate ?? .distantPast) > (rightDate ?? .distantPast)
        }
    }

    private func saveCustomThemes() {
        guard let data = try? JSONEncoder().encode(customThemes) else { return }
        defaults.set(data, forKey: Keys.customThemes)
    }

    private static func loadCustomThemes(from defaults: UserDefaults) -> [LifeScribeTheme] {
        guard let data = defaults.data(forKey: Keys.customThemes),
              let themes = try? JSONDecoder().decode([LifeScribeTheme].self, from: data) else {
            return []
        }
        return themes
    }

    private func themeDirectory(for themeID: String) -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return base
            .appendingPathComponent("LifeScribe", isDirectory: true)
            .appendingPathComponent("Themes", isDirectory: true)
            .appendingPathComponent(themeID, isDirectory: true)
    }

    private func primarySelectionKey(themeID: String, letter: String) -> String {
        "\(themeID)|\(letter.uppercased())"
    }

    private func reshuffleRandomTheme() {
        let folders = NativeLetterLibrary.presetFolders
        guard !folders.isEmpty else {
            randomFoldersByLetter = [:]
            return
        }
        randomFoldersByLetter = Dictionary(uniqueKeysWithValues: (65...90).compactMap { value in
            guard let scalar = UnicodeScalar(value) else { return nil }
            return (String(scalar), folders.shuffled())
        })
        assetRevision = UUID()
    }

    enum AssetError: LocalizedError {
        case cannotEncodeImage

        var errorDescription: String? {
            "无法保存这张图片"
        }
    }

    private enum Keys {
        static let activeThemeID = "native.activeThemeID.v1"
        static let customThemes = "native.customThemes.v1"
        static let hasInstalledHomeLayout = "native.hasInstalledHomeLayout.v1"
        static let hiddenBuiltInThemeIDs = "native.hiddenBuiltInThemeIDs.v1"
        static let builtInNameOverrides = "native.builtInNameOverrides.v1"
        static let primaryImageSelections = "native.primaryImageSelections.v1"
    }
}
