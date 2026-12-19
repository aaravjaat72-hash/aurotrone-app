import Foundation
import Observation

/// Native enrollment owns credentials and approval checks; views receive display data only.
/// Node approval and chat access are separate grants, never one six-digit ceremony.
@MainActor
protocol OnboardingAurotroneIDService {
    var unavailableReason: String? { get }
    var accountUnavailableReason: String? { get }
    func start(_ intent: OnboardingAurotroneIDIntent) async throws -> OnboardingAurotroneIDStep
    func perform(_ action: OnboardingAurotroneIDAction) async throws -> OnboardingAurotroneIDStep
    func cancel()
}

extension OnboardingAurotroneIDService {
    var accountUnavailableReason: String? {
        self.unavailableReason
    }
}

enum OnboardingAurotroneIDIntent { case makeReachable, connect, joinNode }

enum OnboardingAurotroneIDAction {
    case signIn, switchAccount, selectAuro(String), saveRecoveryKit, confirmRecoveryKit, requestNode, checkApproval,
         requestChat
    case pasteNodeInvitation(discoveryOrigin: String)
    case approveFromDevice, useRecoveryKit, chooseKitFile, retry, back
    /// Member join: open the invite step, read the copied invite link, send the request, or stop
    /// waiting and forget this Mac's request keys.
    case joinWithInvite, pasteInvite, requestJoin, cancelJoin
    /// The person's own comparison of the six digits on this Mac.
    case confirmCode(matches: Bool)
    /// The typed recovery code. It is passed straight to the enrollment and not kept in view state.
    case submitRecoveryKit(String)
}

struct OnboardingAuro: Identifiable, Equatable {
    let id: String
    let name: String
    let relationship: String
    let online: Bool
}

enum OnboardingAurotroneIDStep: Equatable {
    case signIn
    case nodeInvitation
    case nodeConnection(auro: String, connected: Bool)
    case auros(account: String, auros: [OnboardingAuro])
    // Recovery secrets stay in the service's custody, not in view state or diagnostics.
    case recoveryKit(hostname: String, saved: Bool)
    case addMac(auro: String, device: String, capabilities: String)
    case compareCode(auro: String, device: String, code: String, approvalURL: URL?)
    case chatAccess(auro: String, approvalURL: URL?)
    case connected(auro: String)
    case reachable(hostname: String)
    /// The Aurotrone ID sign-in window is open.
    case signingIn
    /// The owner picks how this Mac becomes their device.
    case chooseApproval(auro: String, device: String)
    /// A member adds this Mac to their account from another of their devices.
    case addMemberDevice(auro: String, device: String)
    /// The six digits are shown; the service waits for the approving device on its own, and opens
    /// its handoff only after the person confirmed the match here too. `member`: the approver is
    /// another of the member's devices, not an owner device.
    case deviceCompareCode(
        auro: String, device: String, code: String, approvalURL: URL?, confirmed: Bool, member: Bool)
    case recoveryKitEntry(auro: String)
    case ownerConnected(auro: String, device: String, approvedWith: String)
    /// A member joins with an owner's invite link.
    case inviteEntry
    /// The pasted invite is for `auro`; nothing is sent until the person asks to join.
    case memberRequest(auro: String, device: String, account: String)
    /// The request is with the auro; the service waits for an owner's approval on its own.
    case memberPending(auro: String, device: String)
    /// `role`: the invite's role; nil when another of the member's devices approved this Mac, which
    /// then has the account's role.
    case memberConnected(auro: String, device: String, role: String?)
    case problem(OnboardingAurotroneIDProblem)
}

enum OnboardingAurotroneIDProblem: Equatable {
    case auroOffline(auro: String)
    case denied(auro: String)
    case expired(auro: String)
    case kitInvalid(auro: String)
    case notInvited(account: String)
    /// The copied text is not a working invite link, or Discovery does not know its auro.
    case inviteInvalid
    /// No owner decided on this Mac's request within the invite's seven days.
    case inviteExpired(auro: String)
    case signInFailed
}

extension OnboardingAurotroneIDStep {
    /// The code is shown and the service is waiting for the owner's decision.
    var isAwaitingApproval: Bool {
        switch self {
        case .deviceCompareCode, .memberPending: true
        default: false
        }
    }

    /// The join finished; completing it (primary connection, dashboard) may need a retry.
    var isJoined: Bool {
        switch self {
        case .ownerConnected, .memberConnected: true
        default: false
        }
    }
}

@MainActor
@Observable
final class OnboardingAurotroneIDModel {
    private(set) var step: OnboardingAurotroneIDStep = .signIn
    private(set) var busy = false
    private(set) var error: String?
    let unavailableReason: String?
    let accountUnavailableReason: String?
    @ObservationIgnored private let service: any OnboardingAurotroneIDService
    @ObservationIgnored private let onNodeConnected: (String) -> Void
    @ObservationIgnored private let onJoined: (String) throws -> Void
    @ObservationIgnored private var task: Task<Void, Never>?
    @ObservationIgnored private var wait: Task<Void, Never>?

    init(
        service: any OnboardingAurotroneIDService,
        onNodeConnected: @escaping (String) -> Void = { _ in },
        onJoined: @escaping (String) throws -> Void = { try MacAurotroneIDJoinCompletion.finish(auro: $0) })
    {
        self.service = service
        self.onNodeConnected = onNodeConnected
        self.onJoined = onJoined
        self.unavailableReason = service.unavailableReason
        self.accountUnavailableReason = service.accountUnavailableReason
    }

    @discardableResult
    func begin(_ intent: OnboardingAurotroneIDIntent) -> Task<Void, Never>? {
        self.cancel()
        self.step = intent == .joinNode ? .nodeInvitation : .signIn
        guard self.unavailableReason == nil else { return nil }
        return self.run { try await self.service.start(intent) }
    }

    @discardableResult
    func perform(_ action: OnboardingAurotroneIDAction) -> Task<Void, Never>? {
        guard !self.busy, self.unavailableReason == nil else { return nil }
        self.wait?.cancel()
        self.wait = nil
        switch action {
        case .signIn, .switchAccount: self.step = .signingIn
        default: break
        }
        if case .retry = action, self.step.isJoined {
            return self.run { self.step }
        }
        return self.run { try await self.service.perform(action) }
    }

    func cancel() {
        self.task?.cancel()
        self.task = nil
        self.wait?.cancel()
        self.wait = nil
        self.service.cancel()
        self.busy = false
        self.error = nil
        self.step = .signIn
    }

    private func run(_ operation: @escaping @MainActor () async throws -> OnboardingAurotroneIDStep)
        -> Task<Void, Never>
    {
        self.busy = true
        self.error = nil
        let task = Task { @MainActor in
            do {
                let step = try await operation()
                guard !Task.isCancelled else { return }
                try self.show(step)
            } catch {
                guard !Task.isCancelled else { return }
                // Service errors can carry sensitive response bodies; do not render them verbatim.
                self.error = "Setup did not finish. Try again or continue without Aurotrone ID."
            }
            self.busy = false
        }
        self.task = task
        return task
    }

    private func show(_ step: OnboardingAurotroneIDStep) throws {
        self.step = step
        switch step {
        case let .nodeConnection(auro, true): self.onNodeConnected(auro)
        case let .ownerConnected(auro, _, _), let .memberConnected(auro, _, _): try self.onJoined(auro)
        case .deviceCompareCode, .memberPending: self.awaitApproval()
        default: break
        }
    }

    /// Waits for the approving device or owner without blocking the sheet, so the person can still
    /// switch to the recovery kit or cancel a member request. Any other action cancels the wait.
    private func awaitApproval() {
        self.wait = Task { @MainActor in
            do {
                let step = try await self.service.perform(.checkApproval)
                guard !Task.isCancelled else { return }
                self.wait = nil
                try self.show(step)
            } catch {
                guard !Task.isCancelled else { return }
                self.wait = nil
                self.error = "Setup did not finish. Try again or continue without Aurotrone ID."
            }
        }
    }
}
