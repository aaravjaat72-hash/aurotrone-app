// src/abort.ts
const abortedResult = Symbol("aborted");
function abortPromise(signal) {
	if (!signal) return;
	if (signal.aborted) return {
		promise: Promise.resolve(abortedResult),
		dispose: () => void 0
	};
	let resolveAbort;
	const promise = new Promise((resolve) => {
		resolveAbort = resolve;
	});
	const abort = () => resolveAbort(abortedResult);
	signal.addEventListener("abort", abort, { once: true });
	return {
		promise,
		dispose: () => signal.removeEventListener("abort", abort)
	};
}
export { abortedResult as n, abortPromise as t };
