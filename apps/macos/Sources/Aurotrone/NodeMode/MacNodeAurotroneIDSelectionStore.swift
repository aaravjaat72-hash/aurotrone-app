import Foundation
import AurotroneKit

/// Profile preferences select an enrollment; the native trust store and Keychain retain authority and W.
@MainActor
final class MacNodeAurotroneIDSelectionStore {
    static let shared = MacNodeAurotroneIDSelectionStore(
        defaults: AppDefaults.standard,
        databaseURL: AppProfile.current.stateDirectoryURL().appendingPathComponent("node-enrollment.sqlite"))

    enum LoadError: Error { case invalidSelection }

    private let defaults: UserDefaults
    private let key = "aurotrone.mac.node.aurotroneID.target"
    let databaseURL: URL

    init(defaults: UserDefaults, databaseURL: URL) {
        self.defaults = defaults
        self.databaseURL = databaseURL
    }

    func load() throws -> MacNodeAurotroneIDTarget? {
        guard let stored = self.defaults.object(forKey: self.key) else { return nil }
        guard let fields = stored as? [String: String],
              let hostname = fields["hostname"], !hostname.isEmpty,
              let rawID = fields["enrollmentID"], let enrollmentID = UUID(uuidString: rawID)
        else { throw LoadError.invalidSelection }
        return MacNodeAurotroneIDTarget(
            hostname: hostname,
            enrollmentID: enrollmentID,
            databaseURL: self.databaseURL,
            identityStore: AurotroneIDNodeIdentityKeychainStore(enrollmentID: enrollmentID))
    }

    func save(_ target: MacNodeAurotroneIDTarget?) {
        guard let target else {
            self.defaults.removeObject(forKey: self.key)
            return
        }
        self.defaults.set([
            "hostname": target.hostname,
            "enrollmentID": target.enrollmentID.uuidString,
        ], forKey: self.key)
    }
}
