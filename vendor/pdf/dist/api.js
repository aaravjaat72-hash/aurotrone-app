export function createPdfApi(makeEngine) {
    let sharedEngine;
    let sharedInFlight = 0;
    let sharedReleaseRequested = false;
    async function createEngine(options = {}) {
        return makeEngine(options);
    }
    async function openPdf(input, options = {}) {
        const engine = await makeEngine();
        try {
            return await engine.openPrivate(input, options);
        }
        catch (error) {
            await engine.destroy();
            throw error;
        }
    }
    async function extractPdf(input, options = {}) {
        if (options.engine) {
            const { engine, ...rest } = options;
            return engine.extract(input, rest);
        }
        sharedInFlight += 1;
        try {
            const engine = await getSharedEngine();
            return await engine.extract(input, options);
        }
        finally {
            sharedInFlight -= 1;
            if (sharedReleaseRequested && sharedInFlight === 0) {
                await disposeSharedEngine();
            }
        }
    }
    async function releaseExtractEngine() {
        sharedReleaseRequested = true;
        if (sharedInFlight === 0) {
            await disposeSharedEngine();
        }
    }
    async function getSharedEngine() {
        if (!sharedEngine) {
            sharedReleaseRequested = false;
            const nextEngine = createEngine().catch((error) => {
                if (sharedEngine === nextEngine) {
                    sharedEngine = undefined;
                }
                throw error;
            });
            sharedEngine = nextEngine;
        }
        return sharedEngine;
    }
    async function disposeSharedEngine() {
        const engine = sharedEngine;
        sharedEngine = undefined;
        sharedReleaseRequested = false;
        if (engine) {
            await (await engine).destroy();
        }
    }
    return { createEngine, openPdf, extractPdf, releaseExtractEngine };
}
