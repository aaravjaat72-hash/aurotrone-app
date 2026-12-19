import Foundation

/// Native first run asks where to run before any Gateway setup or dashboard handoff.
@MainActor
enum OnboardingFirstRun {
    enum Page: Int {
        case welcome = 0, runtime = 2, aiSetup = 3
    }

    static func presentIfNeeded(
        connectionMode: AppState.ConnectionMode,
        onboardingSeen: Bool,
        onboardingVersion: Int,
        joinedAuro: Bool = false,
        removedAuro: Bool = false,
        markComplete: () -> Void,
        show: () -> Void,
        openDashboard: () -> Void = {},
        showRemoval: () -> Void = {})
    {
        // A Mac whose primary is its Aurotrone ID auro has nothing to set up here: the auro owns AI
        // and Gateway setup, which a member key cannot run. An unfinished first run (such as a join
        // interrupted before completion) finishes into the auro's dashboard.
        if connectionMode == .unconfigured, removedAuro {
            showRemoval()
        } else if joinedAuro {
            if !onboardingSeen {
                markComplete()
                openDashboard()
            }
        } else if connectionMode != .unconfigured, onboardingSeen {
            markComplete()
        } else if onboardingVersion < currentOnboardingVersion || !onboardingSeen {
            show()
        }
    }
}
