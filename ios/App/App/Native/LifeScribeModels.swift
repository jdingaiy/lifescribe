import Foundation

enum LifeScribeThemeKind: String, Codable {
    case random
    case preset
    case home
    case custom
}

struct LifeScribeTheme: Identifiable, Codable, Hashable {
    let id: String
    var name: String
    let kind: LifeScribeThemeKind
    let assetFolder: String?

    static let random = LifeScribeTheme(
        id: "random",
        name: "示范字母",
        kind: .random,
        assetFolder: nil
    )

    static let home = LifeScribeTheme(
        id: "home",
        name: "我的字母",
        kind: .home,
        assetFolder: nil
    )

    static let presets: [LifeScribeTheme] = [
        .init(id: "tool", name: "工具主题", kind: .preset, assetFolder: "example_tool"),
        .init(id: "scarp", name: "裂缝主题", kind: .preset, assetFolder: "example_scarp"),
        .init(id: "garbage2", name: "铁器主题", kind: .preset, assetFolder: "example_garbage2"),
        .init(id: "garbage", name: "垃圾堆主题", kind: .preset, assetFolder: "example_garbage"),
        .init(id: "architecture", name: "建筑主题", kind: .preset, assetFolder: "example_architecture"),
    ]
}

enum LifeScribeRoute: Hashable {
    case compose
}

enum NativeLetterLibrary {
    static let presetFolders = LifeScribeTheme.presets.compactMap(\.assetFolder)

    static func imageURL(for letter: String, theme: LifeScribeTheme) -> URL? {
        guard let folder = theme.assetFolder else { return nil }
        return imageURL(for: letter, folder: folder)
    }

    static func imageURL(for letter: String, folder: String) -> URL? {
        return Bundle.main.url(
            forResource: letter.uppercased(),
            withExtension: "png",
            subdirectory: "example/\(folder)"
        )
    }
}
