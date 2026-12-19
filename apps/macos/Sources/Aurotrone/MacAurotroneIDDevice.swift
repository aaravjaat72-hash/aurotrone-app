import Foundation
import AurotroneKit

/// This Mac as an Aurotrone ID device of one auro. Preferences select it; D, W and W_node live in
/// their own Keychain items and the pin and restart inputs in the native trust store.
struct MacAurotroneIDDevice: Equatable {
    enum Approval: String { case device, recoveryKit, invite }

    let hostname: String
    let auroID: String
    let discoveryOrigin: URL
    /// Selects D, W and the device's trust row.
    let deviceEnrollmentID: UUID
    /// Selects W_node and its trust row while this Mac runs tools for the auro.
    var nodeEnrollmentID: UUID?
    let approvedWith: Approval
    /// The invite's role when this Mac joined as a member; nil for an owner device. Members have
    /// no node and none of the owner's device actions.
    var memberRole: String?
    /// The Aurotrone ID account a member device joined for. Only its Discovery session can tell that
    /// the auro no longer lists this member; another account's session is asked to sign in again.
    var memberAccountID: String?

    var admission: AurotroneIDAdmission {
        self.memberRole == nil ? .owner : .member
    }
}

enum MacAurotroneIDSignInAgainError: Error, Equatable {
    /// The person signed in with another account than the member device joined with.
    case differentAccount(auro: String)
}

/// A member join waiting for an owner's approval. D and W are already in the Keychain under
/// `deviceEnrollmentID`; the redemption is with the auro's Gateway.
struct MacAurotroneIDPendingJoin: Equatable {
    let hostname: String
    let auroID: String
    let rootFingerprint: String
    let discoveryOrigin: URL
    let deviceEnrollmentID: UUID
    /// The Aurotrone ID account the request was sent for; another account's sign-in does not resume it.
    let accountID: String
    let requestedAt: Date

    /// A redemption no owner decided on expires at the Gateway after seven days.
    func expired(now: Date = Date()) -> Bool {
        now.timeIntervalSince(self.requestedAt) >= 7 * 86400
    }
}

/// Owns which auro this Mac is an owner or member device of, its Discovery session and the Keychain keys.
/// The node worker only ever receives W_node through the node coordinator's selection.
@MainActor
final class MacAurotroneIDDeviceStore {
    static let shared = MacAurotroneIDDeviceStore(
        defaults: AppDefaults.standard,
        databaseURL: MacNodeAurotroneIDSelectionStore.shared.databaseURL)

    private var localRemoval: UUID?
    private var signingIn: Task<Void, Error>?
    private var rejectedAccount = false
    private let defaults: UserDefaults
    private let removalKey = "aurotrone.mac.aurotroneID.lastRemoval"
    private let pendingKey = "aurotrone.mac.aurotroneID.pendingJoin"
    private let key = "aurotrone.mac.aurotroneID.device"
    let databaseURL: URL

    init(defaults: UserDefaults, databaseURL: URL) {
        self.defaults = defaults
        self.databaseURL = databaseURL
    }

    func load() -> MacAurotroneIDDevice? {
        guard let fields = self.defaults.dictionary(forKey: self.key) as? [String: String],
              let hostname = fields["hostname"], let auroID = fields["auroID"],
              let origin = fields["discoveryOrigin"].flatMap(URL.init(string:)),
              let device = fields["deviceEnrollmentID"].flatMap(UUID.init(uuidString:)),
              let approval = fields["approvedWith"].flatMap(MacAurotroneIDDevice.Approval.init(rawValue:))
        else { return nil }
        return .init(
            hostname: hostname,
            auroID: auroID,
            discoveryOrigin: origin,
            deviceEnrollmentID: device,
            nodeEnrollmentID: fields["nodeEnrollmentID"].flatMap(UUID.init(uuidString:)),
            approvedWith: approval,
            memberRole: fields["memberRole"],
            memberAccountID: fields["memberAccountID"])
    }

    func save(_ device: MacAurotroneIDDevice?) {
        guard let device else {
            self.defaults.removeObject(forKey: self.key)
            return
        }
        var fields = [
            "hostname": device.hostname,
            "auroID": device.auroID,
            "discoveryOrigin": device.discoveryOrigin.absoluteString,
            "deviceEnrollmentID": device.deviceEnrollmentID.uuidString,
            "approvedWith": device.approvedWith.rawValue,
        ]
        fields["nodeEnrollmentID"] = device.nodeEnrollmentID?.uuidString
        fields["memberRole"] = device.memberRole
        fields["memberAccountID"] = device.memberAccountID
        self.defaults.set(fields, forKey: self.key)
        self.clearRemoval()
    }

    func pendingJoin() -> MacAurotroneIDPendingJoin? {
        guard let fields = self.defaults.dictionary(forKey: self.pendingKey),
              let hostname = fields["hostname"] as? String, let auroID = fields["auroID"] as? String,
              let root = fields["rootFingerprint"] as? String,
              let origin = (fields["discoveryOrigin"] as? String).flatMap(URL.init(string:)),
              let device = (fields["deviceEnrollmentID"] as? String).flatMap(UUID.init(uuidString:)),
              let account = fields["accountID"] as? String, let requested = fields["requestedAt"] as? Double
        else { return nil }
        return .init(
            hostname: hostname,
            auroID: auroID,
            rootFingerprint: root,
            discoveryOrigin: origin,
            deviceEnrollmentID: device,
            accountID: account,
            requestedAt: Date(timeIntervalSince1970: requested))
    }

    func savePendingJoin(_ join: MacAurotroneIDPendingJoin?) {
        guard let join else {
            self.defaults.removeObject(forKey: self.pendingKey)
            return
        }
        self.defaults.set([
            "hostname": join.hostname, "auroID": join.auroID, "rootFingerprint": join.rootFingerprint,
            "discoveryOrigin": join.discoveryOrigin.absoluteString,
            "deviceEnrollmentID": join.deviceEnrollmentID.uuidString, "accountID": join.accountID,
            "requestedAt": join.requestedAt.timeIntervalSince1970,
        ], forKey: self.pendingKey)
    }

    func lastRemoval() -> MacAurotroneIDRemoval? {
        guard let fields = self.defaults.dictionary(forKey: self.removalKey),
              let hostname = fields["hostname"] as? String,
              let timestamp = fields["timestamp"] as? Double,
              let origin = (fields["origin"] as? String).flatMap(MacAurotroneIDRemoval.Origin.init(rawValue:))
        else { return nil }
        return .init(
            hostname: hostname,
            date: Date(timeIntervalSince1970: timestamp),
            origin: origin,
            member: fields["member"] as? Bool ?? false)
    }

    func clearRemoval() {
        self.defaults.removeObject(forKey: self.removalKey)
    }

    /// Retain the local intent while the signed revocation and its lost-response verification run.
    func beginLocalRemoval(_ device: MacAurotroneIDDevice) {
        self.localRemoval = device.deviceEnrollmentID
    }

    func endLocalRemoval(_ device: MacAurotroneIDDevice) {
        if self.localRemoval == device.deviceEnrollmentID { self.localRemoval = nil }
    }

    /// Both local removal and a verified remote removal retire the same device-local state.
    func remove(
        _ device: MacAurotroneIDDevice,
        origin: MacAurotroneIDRemoval.Origin,
        now: Date = Date(),
        stopRoute: () -> Void = { MacAurotroneIDOperatorRoute.shared.stop() },
        deselectNode: (() -> Void)? = nil,
        forgetKeys: ((MacAurotroneIDDevice) async -> Void)? = nil,
        clearPrimary: () -> Void = { try? AppStateStore.shared.setPrimaryGateway(.clear) }) async
    {
        guard let current = self.load(), current.deviceEnrollmentID == device.deviceEnrollmentID else { return }
        let device = current
        let removal = MacAurotroneIDRemoval(
            hostname: device.hostname,
            date: now,
            origin: self.localRemoval == device.deviceEnrollmentID ? .here : origin,
            member: device.memberRole != nil)
        self.defaults.set([
            "hostname": removal.hostname, "shortName": removal.shortName,
            "timestamp": removal.date.timeIntervalSince1970, "origin": removal.origin.rawValue,
            "member": removal.member,
        ], forKey: self.removalKey)
        stopRoute()
        if let deselectNode {
            deselectNode()
        } else if let nodeID = device.nodeEnrollmentID {
            MacNodeModeCoordinator.shared.deselectAurotroneIDTarget(enrollmentID: nodeID)
        }
        self.save(nil)
        clearPrimary()
        if let forgetKeys {
            await forgetKeys(device)
        } else {
            await self.signOut()
            await self.forgetKeys(device)
        }
    }

    /// The node coordinator's selection for this device's W_node, if it runs tools.
    func nodeTarget(_ device: MacAurotroneIDDevice) -> MacNodeAurotroneIDTarget? {
        device.nodeEnrollmentID.map {
            MacNodeAurotroneIDTarget(
                hostname: device.hostname,
                enrollmentID: $0,
                databaseURL: self.databaseURL,
                identityStore: AurotroneIDNodeIdentityKeychainStore(enrollmentID: $0, purpose: .node))
        }
    }

    /// What the operator route dials with: W, re-verified against the pin before every dial. The
    /// node key and Discovery session are read again for each verification, so turning tools on or
    /// off, or signing in again, takes effect without replacing the route.
    func operatorEnrollment() -> MacAurotroneIDOperatorEnrollment? {
        guard let device = self.load() else { return nil }
        let databaseURL = self.databaseURL
        return .init(id: device.deviceEnrollmentID, hostname: device.hostname) {
            let peer = try await AurotroneIDNodeIdentity.loadOrCreate(store: AurotroneIDNodeIdentityKeychainStore(
                enrollmentID: device.deviceEnrollmentID, purpose: .devicePeer))
            let store = AurotroneIDNodeNativeTrustStore(
                databaseURL: databaseURL, enrollmentID: device.deviceEnrollmentID, assertCurrent: {})
            return MacAurotroneIDOperatorCredential(
                identity: peer,
                verifiedTarget: {
                    let nodeID = await MainActor.run { self.load()?.nodeEnrollmentID }
                    let node = try await nodeID.asyncMap {
                        try await AurotroneIDNodeIdentity.loadOrCreate(
                            store: AurotroneIDNodeIdentityKeychainStore(enrollmentID: $0, purpose: .node))
                    }
                    var used: AurotroneIDDiscoverySession?
                    do {
                        let target = try await AurotroneIDDeviceRoute.refresh(
                            hostname: device.hostname,
                            discoveryOrigin: device.discoveryOrigin,
                            peer: peer,
                            admission: device.admission,
                            node: node,
                            session: {
                                used = try await self.renewedSession(for: device)
                                return used
                            },
                            store: store)
                        return (target.serverKey, target.relayURL)
                    } catch let error as AurotroneIDNodeEnrollmentError
                        where error == .notAdmitted || error == .ownerReset
                    {
                        await self.remove(device, origin: .elsewhere)
                        throw error
                    } catch AurotroneIDNodeEnrollmentError.discoveryRejected(401) {
                        if let used { await self.sessionRefused(used) }
                        throw AurotroneIDNodeEnrollmentError.discoveryRejected(401)
                    }
                },
                close: { await store.close() })
        }
    }

    /// D for this device's own membership writes; it never crosses the node bridge.
    func deviceKey(_ device: MacAurotroneIDDevice) async throws -> AurotroneIDNodeIdentity {
        try await AurotroneIDNodeIdentity.loadOrCreate(store: AurotroneIDNodeIdentityKeychainStore(
            enrollmentID: device.deviceEnrollmentID, purpose: .device))
    }

    /// Deletes only the retired enrollment's keys, not a newly joined device's preferences.
    private func forgetKeys(_ device: MacAurotroneIDDevice) async {
        await Self.forgetKeys(device: device.deviceEnrollmentID, node: device.nodeEnrollmentID)
    }

    /// Deletes D and W (and W_node) of one enrollment from the Keychain.
    static func forgetKeys(device: UUID, node: UUID? = nil) async {
        var stores = [
            AurotroneIDNodeIdentityKeychainStore(enrollmentID: device, purpose: .device),
            AurotroneIDNodeIdentityKeychainStore(enrollmentID: device, purpose: .devicePeer),
        ]
        if let node {
            stores.append(AurotroneIDNodeIdentityKeychainStore(enrollmentID: node, purpose: .node))
        }
        for store in stores {
            try? await store.delete()
        }
    }

    // MARK: Discovery session (Keychain, device-only; it authenticates the person to Discovery only)

    private var sessionStorage: AurotroneIDSessionKeychainStore {
        .init(service: AppProfile.current.keychainService(base: "ai.aurotrone.aurotrone-id-session"))
    }

    /// Renews the saved session with its refresh token. Nil in a build without native sign-in.
    private lazy var renewal: AurotroneIDSessionRenewal? = MacAurotroneIDConfiguration.current().map {
        AurotroneIDSessionRenewal(
            storage: self.sessionStorage,
            issuer: AurotroneIDIssuer(issuer: $0.issuer, clientID: $0.clientID),
            discovery: AurotroneIDDiscoveryAccount(origin: $0.discoveryOrigin))
    }

    func session() -> AurotroneIDDiscoverySession? {
        guard let session = self.sessionStorage.load(), session.expiresAt > Int64(Date().timeIntervalSince1970)
        else { return nil }
        return session
    }

    /// The saved Discovery session when it may re-read this device's auro: a member device's own
    /// account only.
    func session(for device: MacAurotroneIDDevice) -> AurotroneIDDiscoverySession? {
        self.session().flatMap { Self.readable($0, by: device) }
    }

    /// Like `session(for:)`, renewing the saved session first when it is missing or about to end.
    /// Throws `renewalUnavailable` while a saved refresh token can still renew it later.
    func renewedSession(for device: MacAurotroneIDDevice) async throws -> AurotroneIDDiscoverySession? {
        guard let renewal = self.renewal else { return self.session(for: device) }
        let now = Int64(Date().timeIntervalSince1970)
        if let session = await renewal.session().flatMap({ Self.readable($0, by: device) }),
           session.expiresAt > now + AurotroneIDDeviceRoute.minimumSessionLifetime
        {
            return session
        }
        guard self.signInEnded(for: device) else { throw AurotroneIDDeviceRouteError.renewalUnavailable }
        return nil
    }

    /// Whether only a new sign-in lets `device` re-read its auro. An owner device with a node key
    /// reads the auro without a session.
    func needsSignIn(_ device: MacAurotroneIDDevice) -> Bool {
        device.nodeEnrollmentID == nil && self.signInEnded(for: device)
    }

    private func signInEnded(for device: MacAurotroneIDDevice) -> Bool {
        Self.signInEnded(saved: self.sessionStorage.load(), device: device, now: Int64(Date().timeIntervalSince1970))
    }

    /// Renewal deletes the saved session once the issuer refuses its refresh token and keeps it
    /// through an outage, so a saved refresh token means the sign-in has not ended.
    nonisolated static func signInEnded(
        saved: AurotroneIDDiscoverySession?,
        device: MacAurotroneIDDevice,
        now: Int64) -> Bool
    {
        guard let saved = saved.flatMap({ Self.readable($0, by: device) }) else { return true }
        return saved.refreshToken == nil && saved.expiresAt <= now + AurotroneIDDeviceRoute.minimumSessionLifetime
    }

    /// Signs the person in again for this device's auro and reconnects. A sign-in already running
    /// is joined rather than started twice.
    func signInAgain() async throws {
        if let signingIn = self.signingIn { return try await signingIn.value }
        let task = Task { @MainActor in
            defer { self.signingIn = nil }
            guard let configuration = MacAurotroneIDConfiguration.current() else {
                throw AurotroneIDDeviceRouteError.signInRequired
            }
            // After another account was rejected, ask the issuer for a fresh login rather than its
            // browser session, which would return the same account.
            let tokens = try await MacAurotroneIDSignIn(configuration: configuration)
                .signIn(freshLogin: self.rejectedAccount)
            let session = try await AurotroneIDDiscoveryAccount(origin: configuration.discoveryOrigin)
                .createSession(idToken: tokens.idToken, refreshToken: tokens.refreshToken)
            if let device = self.load(), Self.readable(session, by: device) == nil {
                self.rejectedAccount = true
                throw MacAurotroneIDSignInAgainError.differentAccount(auro: device.hostname)
            }
            self.rejectedAccount = false
            self.saveSession(session)
            MacAurotroneIDOperatorRoute.shared.stop()
            await GatewayEndpointStore.shared.refresh()
        }
        self.signingIn = task
        try await task.value
    }

    /// Discovery refused `session`, for example after a sign-out at the issuer ended it: renew it
    /// now, or delete it when it cannot be renewed, so the next verification sees the outcome.
    func sessionRefused(_ session: AurotroneIDDiscoverySession) async {
        _ = await self.renewal?.refused(session)
    }

    private nonisolated static func readable(
        _ session: AurotroneIDDiscoverySession,
        by device: MacAurotroneIDDevice) -> AurotroneIDDiscoverySession?
    {
        if let account = device.memberAccountID, account != session.accountID { return nil }
        return session
    }

    /// Saves a newly signed-in session with its refresh token, replacing any earlier one. A
    /// replaced refresh token is revoked at the issuer in the background.
    func saveSession(_ session: AurotroneIDDiscoverySession?) {
        guard let renewal = self.renewal else { return self.sessionStorage.save(session) }
        renewal.replace(with: session)
    }

    /// Revokes the refresh token at the issuer, then deletes it and the session.
    func signOut() async {
        guard let renewal = self.renewal else { return self.saveSession(nil) }
        await renewal.signOut()
    }
}

extension Optional {
    fileprivate func asyncMap<T>(_ transform: (Wrapped) async throws -> T) async rethrows -> T? {
        guard let self else { return nil }
        return try await transform(self)
    }
}
