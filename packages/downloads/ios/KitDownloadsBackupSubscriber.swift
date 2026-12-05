import ExpoModulesCore
import Foundation

/**
 Keeps the kit's offline downloads out of iCloud and device backups (Sentio 505; Apple's data storage guideline:
 content the app can download again must not be backed up). The downloads live in `Documents/kit-downloads`
 (`FileSystemStorage`'s ROOT); excluding the directory excludes everything in it. The flag is set at every launch,
 before any JavaScript runs, so a directory the storage recreates is excluded again.
 */
public class KitDownloadsBackupSubscriber: ExpoAppDelegateSubscriber {
  /// Must equal ROOT in packages/downloads/src/storage/FileSystemStorage.ts.
  static let directoryName = "kit-downloads"

  @MainActor
  public func subscriberDidRegister() {
    KitDownloadsBackupSubscriber.excludeFromBackup()
  }

  static func excludeFromBackup() {
    let fileManager = FileManager.default
    guard let documents = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
    var directory = documents.appendingPathComponent(directoryName, isDirectory: true)
    do {
      try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try directory.setResourceValues(values)
    } catch {
      NSLog("[kit-downloads] could not exclude downloads from backup: \(error.localizedDescription)")
    }
  }
}
