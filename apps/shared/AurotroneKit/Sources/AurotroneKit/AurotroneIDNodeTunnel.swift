import Foundation

struct AurotroneIDNodeClock: Sendable {
    var now: @Sendable () -> TimeInterval = { ProcessInfo.processInfo.systemUptime }
    var sleep: @Sendable (Duration) async throws -> Void = { try await Task.sleep(for: $0) }
}

func aurotroneIDNodeDeadline<T: Sendable>(
    _ duration: Duration,
    clock: AurotroneIDNodeClock,
    operation: @escaping @Sendable () async throws -> T) async throws -> T
{
    try await withThrowingTaskGroup(of: T.self) { group in
        group.addTask { try await operation() }
        group.addTask {
            try await clock.sleep(duration)
            throw AurotroneIDNodeTransportError.deadline
        }
        defer { group.cancelAll() }
        guard let result = try await group.next() else { throw CancellationError() }
        return result
    }
}

public actor AurotroneIDNodeTunnel {
    private let endpoint: any AurotroneIDNodeEndpoint
    private let serverKey: @Sendable () async throws -> String
    private let relayURL: URL
    private let clock: AurotroneIDNodeClock
    private var pending: Task<Void, Error>?
    private var active: (id: UUID, connection: any AurotroneIDNodeConnection, key: String)?
    private var keyLane: Task<String, Error>?
    private var latestKey: String?
    private var closeWatcher: Task<Void, Never>?
    private var watchdog: Task<Void, Never>?
    private var probe: Task<Void, Error>?
    private var stopped = false
    private var removed = false
    private var generation: UInt64 = 0
    private var lastReceived: TimeInterval
    private var lastProbe = -Double.infinity
    private var nextDial = -Double.infinity
    private var denialBackoff: TimeInterval = 10

    public init(
        endpoint: any AurotroneIDNodeEndpoint,
        verifiedServerKey: @escaping @Sendable () async throws -> String,
        relayURL: URL)
    {
        self.init(endpoint: endpoint, verifiedServerKey: verifiedServerKey, relayURL: relayURL, clock: .init())
    }

    init(
        endpoint: any AurotroneIDNodeEndpoint,
        verifiedServerKey: @escaping @Sendable () async throws -> String,
        relayURL: URL,
        clock: AurotroneIDNodeClock)
    {
        self.endpoint = endpoint
        self.serverKey = verifiedServerKey
        self.relayURL = relayURL
        self.clock = clock
        self.lastReceived = clock.now()
    }

    public func received() {
        self.lastReceived = self.clock.now()
    }

    private func checkActive(connectionID: UUID? = nil) throws {
        if self.removed { throw AurotroneIDNodeTransportError.removed }
        if self.stopped { throw AurotroneIDNodeTransportError.closed }
        if let connectionID, self.active?.id != connectionID { throw AurotroneIDNodeTransportError.closed }
        try Task.checkCancellation()
    }

    private func verifiedKey() async throws -> String {
        let previous = self.keyLane
        let refresh = self.serverKey
        let task = Task {
            _ = try? await previous?.value
            try self.checkActive()
            let key: String
            do {
                key = try await refresh()
            } catch {
                await self.publish(nil)
                throw error
            }
            try self.checkActive()
            await self.publish(key)
            return key
        }
        self.keyLane = task
        return try await task.value
    }

    private func publish(_ key: String?) async {
        self.latestKey = key
        if let active = self.active, active.key != key {
            self.active = nil
            self.closeWatcher?.cancel()
            self.closeWatcher = nil
            await active.connection.close(code: 10)
        }
    }

    private func dial() async throws -> (connection: any AurotroneIDNodeConnection, key: String) {
        try self.checkActive()
        let delay = max(0, self.nextDial - self.clock.now())
        if delay > 0 { try await self.clock.sleep(.seconds(delay)) }
        try self.checkActive()
        let key = try await self.verifiedKey()
        try self.checkActive()
        let endpoint = self.endpoint
        let relay = self.relayURL
        let clock = self.clock
        do {
            let connection = try await aurotroneIDNodeDeadline(.seconds(5), clock: clock) {
                let connection = try await endpoint.connect(
                    serverKey: key, relayURL: relay, alpn: AurotroneIDNodeTunnelProtocol.alpn)
                if Task.isCancelled {
                    await connection.close(code: 10)
                    throw CancellationError()
                }
                return connection
            }
            do {
                let close = try await withThrowingTaskGroup(of: AurotroneIDNodeClose?.self) { group in
                    group.addTask { try await connection.closed() }
                    group.addTask { try await clock.sleep(.milliseconds(500))
                        return nil
                    }
                    defer { group.cancelAll() }
                    return try await group.next().flatMap(\.self)
                }
                if let close {
                    if close.requiresReenrollment, key == self.latestKey, await self.verifyRemoval() {
                        throw AurotroneIDNodeTransportError.removed
                    }
                    throw AurotroneIDNodeTransportError.closed
                }
                try self.checkActive()
                self.denialBackoff = 10
                self.nextDial = -Double.infinity
                return (connection, key)
            } catch {
                await connection.close(code: 0)
                throw error
            }
        } catch {
            if !self.stopped, !self.removed,
               await endpoint.relayStatus().contains(where: \.admissionDenied)
            {
                self.nextDial = self.clock.now() + self.denialBackoff
                self.denialBackoff = min(120, self.denialBackoff * 2)
            }
            throw error
        }
    }

    private func connection() async throws -> (id: UUID, connection: any AurotroneIDNodeConnection, key: String) {
        try self.checkActive()
        if let active = self.active { return active }
        let task: Task<Void, Error>
        if let pending = self.pending {
            task = pending
        } else {
            task = Task { try await self.installConnection() }
            self.pending = task
        }
        try await task.value
        try self.checkActive()
        guard let active = self.active else { throw AurotroneIDNodeTransportError.closed }
        return active
    }

    private func installConnection() async throws {
        defer { self.pending = nil }
        let generation = self.generation
        let (connection, key) = try await self.dial()
        guard generation == self.generation, !self.stopped, !self.removed else {
            await connection.close(code: 0)
            try self.checkActive()
            throw CancellationError()
        }
        guard key == self.latestKey else {
            await connection.close(code: 0)
            throw AurotroneIDNodeTransportError.closed
        }
        let id = UUID()
        self.active = (id, connection, key)
        self.lastReceived = self.clock.now()
        self.closeWatcher = Task { [weak self] in
            do {
                let close = try await connection.closed()
                await self?.didClose(id: id, close: close)
            } catch {
                if !Task.isCancelled { await self?.didClose(id: id, close: .init(code: nil, kind: .transport)) }
            }
        }
        if self.watchdog == nil {
            let clock = self.clock
            self.watchdog = Task { [weak self] in
                while !Task.isCancelled {
                    do { try await clock.sleep(.seconds(3)) } catch { return }
                    await self?.checkSilence()
                }
            }
        }
    }

    private func didClose(id: UUID, close: AurotroneIDNodeClose) async {
        guard self.active?.id == id else { return }
        self.active = nil
        if close.requiresReenrollment { _ = await self.verifyRemoval() }
    }

    private func verifyRemoval() async -> Bool {
        do {
            _ = try await self.verifiedKey()
        } catch let error as AurotroneIDNodeEnrollmentError where error == .notAdmitted || error == .ownerReset {
            self.removed = true
            await self.shutdown()
            return true
        } catch {}
        return false
    }

    public func openStream() async throws -> any AurotroneIDNodeStream {
        let active = try await self.connection()
        try self.checkActive(connectionID: active.id)
        let stream = try await active.connection.openBi()
        do { try self.checkActive(connectionID: active.id) } catch {
            await stream.reset(code: 4)
            await stream.stop(code: 4)
            throw error
        }
        return stream
    }

    private func checkSilence() async {
        guard self.active != nil, self.clock.now() - self.lastReceived >= 3,
              self.clock.now() - self.lastProbe >= 5 else { return }
        try? await self.checkLiveness()
    }

    public func checkLiveness() async throws {
        try self.checkActive()
        if let probe = self.probe { return try await probe.value }
        let current = self.active
        self.lastProbe = self.clock.now()
        let task = Task {
            let (connection, _) = try await self.dial()
            await connection.close(code: 0)
        }
        self.probe = task
        do {
            try await task.value
            self.probe = nil
            try self.checkActive()
            self.lastReceived = self.clock.now()
        } catch {
            self.probe = nil
            if let current, self.active?.id == current.id {
                self.active = nil
                await current.connection.close(code: 10)
            }
            throw error
        }
    }

    public func shutdown() async {
        guard !self.stopped else { return }
        self.stopped = true
        self.generation &+= 1
        self.pending?.cancel()
        self.pending = nil
        self.keyLane?.cancel()
        self.keyLane = nil
        self.probe?.cancel()
        self.probe = nil
        self.watchdog?.cancel()
        self.watchdog = nil
        self.closeWatcher?.cancel()
        self.closeWatcher = nil
        self.active = nil
        await self.endpoint.shutdown()
    }
}
