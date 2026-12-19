import Foundation
import AurotroneKit
import Synchronization

/// Restart inputs select the existing enrollment and identity, never grant a dial.
struct MacNodeAurotroneIDTarget: Sendable {
    let hostname: String
    let enrollmentID: UUID
    let databaseURL: URL
    let identityStore: any AurotroneIDNodeIdentityStore
}

/// Synchronous guard shared with SQLite while the coordinator retires a route.
final class MacNodeAurotroneIDRouteAuthority: Sendable {
    private let current = Mutex(true)

    func revoke() {
        self.current.withLock { $0 = false }
    }

    func check() throws {
        try Task.checkCancellation()
        guard self.current.withLock({ $0 }) else { throw CancellationError() }
    }
}

/// Resources for one node route. The node coordinator owns their lifetime; operator
/// connections never receive this session or the node's identity.
final class MacNodeAurotroneIDTransport: Sendable {
    let logicalOrigin: URL
    let auroID: String
    let sessionBox: WebSocketSessionBox
    let workerGatewayURL: String
    private let tunnel: AurotroneIDNodeTunnel
    private let bridge: MacNodeAurotroneIDBridge
    private let trustStore: AurotroneIDNodeNativeTrustStore

    private init(
        logicalOrigin: URL,
        auroID: String,
        tunnel: AurotroneIDNodeTunnel,
        bridge: MacNodeAurotroneIDBridge,
        trustStore: AurotroneIDNodeNativeTrustStore)
    {
        self.logicalOrigin = logicalOrigin
        self.auroID = auroID
        self.trustStore = trustStore
        self.tunnel = tunnel
        self.bridge = bridge
        self.workerGatewayURL = bridge.gatewayURL
        self.sessionBox = WebSocketSessionBox(session: AurotroneIDNodeWebSocketSession(
            tunnel: tunnel, logicalOrigin: logicalOrigin))
    }

    /// Saved enrollment selects W and its pinned target, but is not dialing authority.
    /// The store's lifecycle guard remains authoritative throughout preparation.
    static func prepare(
        selection: MacNodeAurotroneIDTarget,
        authority: MacNodeAurotroneIDRouteAuthority,
        onInvalidated: @escaping @Sendable () -> Void,
        onOwnerReset: @escaping @Sendable () -> Void) async throws -> MacNodeAurotroneIDTransport
    {
        let store = AurotroneIDNodeNativeTrustStore(
            databaseURL: selection.databaseURL,
            enrollmentID: selection.enrollmentID,
            assertCurrent: { try authority.check() })
        do {
            return try await self.prepare(
                selection: selection, trustStore: store, onInvalidated: onInvalidated, onOwnerReset: onOwnerReset)
        } catch {
            await store.close()
            if error as? AurotroneIDNodeEnrollmentError == .ownerReset { onOwnerReset() }
            throw error
        }
    }

    private static func prepare(
        selection: MacNodeAurotroneIDTarget,
        trustStore: AurotroneIDNodeNativeTrustStore,
        onInvalidated: @escaping @Sendable () -> Void,
        onOwnerReset: @escaping @Sendable () -> Void) async throws -> MacNodeAurotroneIDTransport
    {
        let hostname = selection.hostname
        guard let enrollment = try await trustStore.savedEnrollment(hostname: hostname),
              enrollment.enrollmentID == selection.enrollmentID
        else {
            throw AurotroneIDNodeEnrollmentError.notAdmitted
        }
        let identity = try await AurotroneIDNodeIdentity.loadOrCreate(store: selection.identityStore)
        let client = AurotroneIDNodeEnrollmentClient(trustStore: trustStore)
        let target = try await client.refresh(hostname: hostname, enrollment: enrollment, identity: identity)
        guard let origin = URL(string: "wss://\(target.hostname)/") else {
            throw AurotroneIDNodeEnrollmentError.wrongHost
        }
        try Task.checkCancellation()
        let endpoint = try await AurotroneIDNodeNativeEndpoint.bind(identity: identity, relayURL: target.relayURL)
        let tunnel = self.makeTunnel(
            endpoint: endpoint,
            relayURL: target.relayURL,
            verifiedTarget: {
                let refreshed = try await client.refresh(hostname: hostname, enrollment: enrollment, identity: identity)
                return (refreshed.serverKey, refreshed.relayURL)
            },
            onInvalidated: onInvalidated,
            onOwnerReset: onOwnerReset)
        do {
            let bridge = try await MacNodeAurotroneIDBridge.start(
                tunnel: tunnel,
                logicalOrigin: origin,
                onUnexpectedStop: onInvalidated)
            do {
                try Task.checkCancellation()
                return MacNodeAurotroneIDTransport(
                    logicalOrigin: origin,
                    auroID: target.state.auroID,
                    tunnel: tunnel,
                    bridge: bridge,
                    trustStore: trustStore)
            } catch {
                await bridge.shutdown()
                throw error
            }
        } catch {
            await tunnel.shutdown()
            throw error
        }
    }

    static func makeTunnel(
        endpoint: any AurotroneIDNodeEndpoint,
        relayURL: URL,
        verifiedTarget: @escaping @Sendable () async throws -> (serverKey: String, relayURL: URL),
        onInvalidated: @escaping @Sendable () -> Void,
        onOwnerReset: @escaping @Sendable () -> Void = {}) -> AurotroneIDNodeTunnel
    {
        AurotroneIDNodeTunnel(
            endpoint: endpoint,
            verifiedServerKey: {
                let refreshed: (serverKey: String, relayURL: URL)
                do { refreshed = try await verifiedTarget() } catch {
                    if error as? AurotroneIDNodeEnrollmentError == .ownerReset { onOwnerReset() }
                    throw error
                }
                // The endpoint and tunnel bind one relay; the coordinator must replace both.
                guard refreshed.relayURL == relayURL else {
                    onInvalidated()
                    throw AurotroneIDNodeTransportError.closed
                }
                return refreshed.serverKey
            }, relayURL: relayURL)
    }

    func shutdown() async {
        // Release upstream reads before draining the local bridge's accepted handlers.
        await self.tunnel.shutdown()
        await self.bridge.shutdown()
        await self.trustStore.close()
    }
}
