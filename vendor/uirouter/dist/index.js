// src/types.ts
function notFound(data) {
	return {
		type: "notFound",
		data
	};
}
function redirect(location) {
	return {
		type: "redirect",
		location
	};
}
function isRouteNotFound(error) {
	return typeof error === "object" && error !== null && "type" in error && error.type === "notFound";
}
function isRouteRedirect(error) {
	return typeof error === "object" && error !== null && "type" in error && error.type === "redirect" && "location" in error && isRouteLocation(error.location);
}
function isRouteLocation(value) {
	return typeof value === "object" && value !== null && "pathname" in value && typeof value.pathname === "string" && "search" in value && typeof value.search === "string" && "hash" in value && typeof value.hash === "string";
}
function definePage(page) {
	return page;
}
// src/loading.ts
const MAX_TIMEOUT_MS = 2 ** 31 - 1;
function createRouteLoading(options, matchStore) {
	const moduleCache = /* @__PURE__ */ new Map();
	const inFlight = /* @__PURE__ */ new Map();
	const gcTimers = /* @__PURE__ */ new Map();
	const freshTimeFor = (match, route, cause) => match.preload || cause === "preload" ? route.preloadStaleTime ?? options.preloadStaleTime : route.staleTime ?? options.staleTime;
	const isFresh = (match, route, cause) => match.status === "success" && !match.invalid && (!route.loader || Date.now() - match.updatedAt < freshTimeFor(match, route, cause));
	const scheduleGc = (match, route) => {
		const previousTimer = gcTimers.get(match.id);
		if (previousTimer !== void 0) {
			globalThis.clearTimeout(previousTimer);
			gcTimers.delete(match.id);
		}
		if (match.isFetching || !matchStore.getCachedMatch(match.id)) return;
		const gcTime = match.preload ? route.preloadGcTime ?? options.preloadGcTime : route.gcTime ?? options.gcTime;
		if (gcTime === 1e400) return;
		const remaining = gcTime - (Date.now() - match.updatedAt);
		if (remaining <= 0) {
			matchStore.removeCached(match.id);
			return;
		}
		const delay = remaining > MAX_TIMEOUT_MS ? MAX_TIMEOUT_MS : remaining;
		const timer = globalThis.setTimeout(() => {
			if (gcTimers.get(match.id) !== timer) return;
			gcTimers.delete(match.id);
			const current = matchStore.getCachedMatch(match.id);
			if (!current || current.isFetching) return;
			if (Date.now() - current.updatedAt < gcTime) scheduleGc(current, route);
			else matchStore.removeCached(match.id);
		}, delay);
		gcTimers.set(match.id, timer);
		timer.unref?.();
	};
	const loadModule = async (route, match, signal) => {
		signal.throwIfAborted();
		if (match.module !== void 0) return Promise.resolve(match.module);
		const cached = moduleCache.get(route.id);
		if (cached) return cached;
		const loaded = Promise.resolve(route.component());
		if (signal.aborted) return loaded;
		moduleCache.set(route.id, loaded);
		loaded.catch(() => {
			if (moduleCache.get(route.id) === loaded) moduleCache.delete(route.id);
		});
		return loaded;
	};
	const loadData = async (match, route, context, hookOptions, force) => {
		const current = matchStore.getMatch(match.id) ?? match;
		if (!force && isFresh(current, route, hookOptions.cause)) {
			matchStore.updateMatch(current.id, (next) => ({
				...next,
				preload: hookOptions.cause === "preload"
			}));
			return Promise.resolve({
				data: current.data,
				updatedAt: current.updatedAt
			});
		}
		const loaded = route.loader?.(context, {
			...hookOptions,
			deps: current.deps
		});
		return Promise.resolve(loaded).then((data) => {
			if (isRouteNotFound(data) || isRouteRedirect(data)) throw data;
			return {
				data,
				updatedAt: Date.now()
			};
		});
	};
	const loadRoute = async (match, route, context, hookOptions, force, onComponentLoaded) => {
		const existing = inFlight.get(match.id);
		if (existing && !existing.signal.aborted && !force) {
			if (onComponentLoaded) {
				const [result] = await Promise.all([existing.promise, existing.module.then(onComponentLoaded)]);
				return result;
			}
			return existing.promise;
		}
		const current = matchStore.getMatch(match.id) ?? match;
		const fetchCount = current.fetchCount + 1;
		matchStore.updateMatch(match.id, (next) => ({
			...next,
			isFetching: "loader",
			fetchCount
		}));
		hookOptions.signal.throwIfAborted();
		const isCurrentFetch = (matchId) => {
			const stored = matchStore.getMatch(matchId);
			return stored !== void 0 && stored.fetchCount === fetchCount && stored.abortController.signal === hookOptions.signal && !hookOptions.signal.aborted;
		};
		const dataPromise = loadData(current, route, context, hookOptions, force);
		const visibleModulePromise = loadModule(route, current, hookOptions.signal).then((module) => {
			if (isCurrentFetch(current.id)) {
				matchStore.updateMatch(current.id, (next) => ({
					...next,
					module
				}));
				onComponentLoaded?.(module);
			}
			return module;
		});
		const promise = Promise.all([dataPromise, visibleModulePromise]).then(([dataResult, module]) => {
			if (!isCurrentFetch(current.id)) return {
				data: dataResult.data,
				module
			};
			matchStore.updateMatch(current.id, (next) => ({
				...next,
				data: dataResult.data,
				module,
				status: "success",
				isFetching: false,
				error: void 0,
				invalid: false,
				preload: hookOptions.cause === "preload",
				updatedAt: dataResult.updatedAt
			}));
			const resolved = matchStore.getMatch(current.id);
			if (resolved) scheduleGc(resolved, route);
			return {
				data: dataResult.data,
				module
			};
		});
		if (isCurrentFetch(match.id)) inFlight.set(match.id, {
			signal: hookOptions.signal,
			module: visibleModulePromise,
			promise
		});
		try {
			return await promise;
		} catch (error) {
			if (isCurrentFetch(match.id)) matchStore.updateMatch(match.id, (next) => ({
				...next,
				status: "error",
				isFetching: false,
				error,
				updatedAt: Date.now()
			}));
			throw error;
		} finally {
			if (inFlight.get(match.id)?.promise === promise) inFlight.delete(match.id);
		}
	};
	return {
		loadRoute,
		scheduleGc,
		isFresh,
		shouldReloadInBackground: (route) => (route.staleReloadMode ?? options.staleReloadMode) === "background",
		clear() {
			const state = matchStore.getState();
			for (const match of [
				...state.matches,
				...state.pendingMatches,
				...state.cachedMatches
			]) if (match.isFetching || match.status === "pending") match.abortController.abort();
			for (const timer of gcTimers.values()) globalThis.clearTimeout(timer);
			gcTimers.clear();
			inFlight.clear();
			moduleCache.clear();
		}
	};
}
// src/matches.ts
function matchIdForLocation(routeId, deps) {
	if (routeId.includes("\0")) return JSON.stringify([routeId, deps]);
	return `${routeId}\u0000${deps}`;
}
function createRouteMatch(routeId, location, deps, cause, abortController, preload = false) {
	return {
		id: matchIdForLocation(routeId, deps),
		routeId,
		location,
		deps,
		status: "pending",
		isFetching: false,
		updatedAt: 0,
		fetchCount: 0,
		abortController,
		cause,
		preload,
		invalid: false
	};
}
function createMatchStore() {
	const active = /* @__PURE__ */ new Map();
	const pending = /* @__PURE__ */ new Map();
	const cached = /* @__PURE__ */ new Map();
	const pools = [
		active,
		pending,
		cached
	];
	let listeners = /* @__PURE__ */ new Set();
	const matchListeners = /* @__PURE__ */ new Map();
	let location = locationForPath("/");
	let resolvedLocation = null;
	let status = "idle";
	const snapshots = /* @__PURE__ */ new Map();
	let transactionDepth = 0;
	let dirty = false;
	const changedMatchIds = /* @__PURE__ */ new Set();
	const snapshot = (pool) => {
		const previous = snapshots.get(pool);
		if (previous) return previous;
		const next = [...pool.values()];
		snapshots.set(pool, next);
		return next;
	};
	const readState = () => ({
		location,
		resolvedLocation,
		status,
		matches: snapshot(active),
		pendingMatches: snapshot(pending),
		cachedMatches: snapshot(cached)
	});
	const getMatch = (matchId) => active.get(matchId) ?? pending.get(matchId) ?? cached.get(matchId);
	const subscribe = (listener) => {
		const current = listeners;
		current.add(listener);
		return () => current.delete(listener);
	};
	const notify = (matchId) => {
		dirty = true;
		if (matchId) changedMatchIds.add(matchId);
		if (transactionDepth > 0) return;
		const ids = [...changedMatchIds];
		changedMatchIds.clear();
		dirty = false;
		if (listeners.size > 0) {
			const next = readState();
			for (const listener of listeners) listener(next);
		}
		for (const id of ids) {
			const match = getMatch(id);
			for (const listener of matchListeners.get(id) ?? []) listener(match);
		}
	};
	const batch = (operation) => {
		transactionDepth += 1;
		try {
			operation();
		} finally {
			transactionDepth -= 1;
			if (transactionDepth === 0 && dirty) notify();
		}
	};
	const replaceMatch = (pool, previousId, next) => {
		if (previousId !== void 0 && previousId !== next?.id && pool.delete(previousId)) changedMatchIds.add(previousId);
		else if (!next || pool.get(next.id) === next) return;
		if (next) {
			for (const other of pools) if (other !== pool && other.delete(next.id)) snapshots.delete(other);
			pool.set(next.id, next);
		}
		snapshots.delete(pool);
		notify(next?.id);
	};
	return {
		batch,
		getState: readState,
		getMatch,
		getCachedMatch: (matchId) => cached.get(matchId),
		getActiveMatch: () => active.values().next().value,
		setLocation(nextLocation, nextResolvedLocation = resolvedLocation) {
			if (location.pathname === nextLocation.pathname && location.search === nextLocation.search && location.hash === nextLocation.hash && resolvedLocation?.pathname === nextResolvedLocation?.pathname && resolvedLocation?.search === nextResolvedLocation?.search && resolvedLocation?.hash === nextResolvedLocation?.hash) return;
			location = nextLocation;
			resolvedLocation = nextResolvedLocation;
			notify();
		},
		setStatus(nextStatus) {
			if (status === nextStatus) return;
			status = nextStatus;
			notify();
		},
		setActive: (match) => replaceMatch(active, active.keys().next().value, match),
		setPending: (match) => replaceMatch(pending, pending.keys().next().value, match),
		cacheMatch: (match) => replaceMatch(cached, match.id, match),
		removeCached: (matchId) => replaceMatch(cached, matchId),
		updateMatch(matchId, update) {
			const pool = pools.find((candidate) => candidate.has(matchId));
			const current = pool?.get(matchId);
			if (!pool || !current) return false;
			const next = update(current);
			if (next !== current) {
				pool.set(matchId, next);
				snapshots.delete(pool);
				notify(matchId);
			}
			return true;
		},
		invalidate(routeId) {
			batch(() => {
				for (const pool of pools) for (const [id, match] of pool) if (routeId === void 0 || match.routeId === routeId) {
					pool.set(id, {
						...match,
						invalid: true,
						...match.status === "error" || match.status === "notFound" ? {
							status: "pending",
							error: void 0
						} : {}
					});
					snapshots.delete(pool);
					notify(id);
				}
			});
		},
		clear() {
			try {
				batch(() => {
					for (const pool of pools) {
						for (const id of pool.keys()) changedMatchIds.add(id);
						if (pool.size > 0) {
							pool.clear();
							snapshots.delete(pool);
						}
					}
					location = locationForPath("/");
					resolvedLocation = null;
					status = "idle";
					notify();
				});
			} finally {
				listeners.clear();
				listeners = /* @__PURE__ */ new Set();
				for (const group of matchListeners.values()) group.clear();
				matchListeners.clear();
			}
		},
		subscribe,
		subscribeSelector(selector, listener, equal = Object.is) {
			let previous = selector(readState());
			return subscribe((state) => {
				const next = selector(state);
				if (equal(previous, next)) return;
				previous = next;
				listener(next);
			});
		},
		subscribeMatch(matchId, listener) {
			const current = matchListeners.get(matchId) ?? /* @__PURE__ */ new Set();
			current.add(listener);
			matchListeners.set(matchId, current);
			return () => {
				if (matchListeners.get(matchId) !== current || !current.delete(listener)) return false;
				if (current.size === 0) matchListeners.delete(matchId);
				return true;
			};
		}
	};
}
function normalizeRouteBasePath(basePath) {
	const value = basePath.trim();
	if (!value || value === "/") return "";
	const withSlash = value.startsWith("/") ? value : `/${value}`;
	return withSlash.endsWith("/") ? withSlash.slice(0, -1) : withSlash;
}
function normalizeRoutePath(path) {
	return normalizeRouteBasePath(path) || "/";
}
function withoutTrailingSlashes(path) {
	let end = path.length;
	while (path[end - 1] === "/") end--;
	return path.slice(0, end);
}
function pathKey(path) {
	const normalized = withoutTrailingSlashes(normalizeRoutePath(path).toLowerCase());
	return (normalized.endsWith("/index.html") ? withoutTrailingSlashes(normalized.slice(0, -11)) : normalized) || "/";
}
function normalizeLocation(location) {
	return {
		pathname: normalizeRoutePath(location.pathname),
		search: location.search,
		hash: location.hash
	};
}
function pathnameWithoutBase(pathname, basePath) {
	const base = normalizeRouteBasePath(basePath);
	const path = normalizeRoutePath(pathname);
	if (path === base) return "/";
	return base && path.startsWith(`${base}/`) ? path.slice(base.length) : path;
}
function compileRoutes(routes) {
	const byId = /* @__PURE__ */ new Map();
	const byPath = /* @__PURE__ */ new Map();
	for (const route of routes) {
		if (byId.has(route.id)) throw new Error(`Duplicate route id "${route.id}".`);
		const normalizedRoute = {
			...route,
			path: normalizeRoutePath(route.path)
		};
		byId.set(route.id, normalizedRoute);
		for (const candidate of [normalizedRoute.path, ...route.aliases ?? []]) {
			const key = pathKey(candidate);
			const existing = byPath.get(key);
			if (existing !== void 0 && existing !== route.id) throw new Error(`Duplicate route path "${candidate}".`);
			byPath.set(key, route.id);
		}
	}
	return {
		byId,
		pathForRoute(routeId, basePath = "") {
			const route = byId.get(routeId);
			if (!route) throw new Error(`Unknown route id "${routeId}".`);
			return `${normalizeRouteBasePath(basePath)}${route.path}`;
		},
		routeIdFromPath(pathname, basePath = "") {
			const key = pathKey(pathnameWithoutBase(pathname, basePath));
			return byPath.get(key) ?? null;
		}
	};
}
function locationForPath(path) {
	const hashIndex = path.indexOf("#");
	const beforeHash = hashIndex < 0 ? path : path.slice(0, hashIndex);
	const searchIndex = beforeHash.indexOf("?");
	return {
		pathname: normalizeRoutePath(searchIndex < 0 ? beforeHash : beforeHash.slice(0, searchIndex)),
		search: searchIndex < 0 ? "" : beforeHash.slice(searchIndex),
		hash: hashIndex < 0 ? "" : path.slice(hashIndex)
	};
}
// src/router.ts
const DEFAULT_STALE_TIME = 0;
const DEFAULT_STALE_RELOAD_MODE = "background";
const DEFAULT_PRELOAD_STALE_TIME = 3e4;
const DEFAULT_GC_TIME = 18e5;
const MAX_REDIRECT_HOPS = 10;
function locationKey(location) {
	const normalized = normalizeLocation(location);
	return `${normalized.pathname}${normalized.search}${normalized.hash}`;
}
function beginRedirectFollow(from, to, previous) {
	const hops = (previous?.hops ?? 0) + 1;
	const seen = previous?.seen ?? /* @__PURE__ */ new Set();
	const fromKey = locationKey(from);
	const toKey = locationKey(to);
	seen.add(fromKey);
	if (hops > MAX_REDIRECT_HOPS) throw new Error(`Redirect hop limit of ${MAX_REDIRECT_HOPS} exceeded while following ${fromKey} -> ${toKey}.`);
	if (seen.has(toKey)) throw new Error(`Redirect cycle detected: ${[...seen, toKey].join(" -> ")}.`);
	return {
		hops,
		seen
	};
}
function inFlightAbortController(match) {
	if (!match?.isFetching || match.abortController.signal.aborted) return;
	return match.abortController;
}
function createRouter(options) {
	const compiled = compileRoutes(options.routes);
	const matches = createMatchStore();
	const loading = createRouteLoading({
		staleTime: options.staleTime ?? DEFAULT_STALE_TIME,
		staleReloadMode: options.defaultStaleReloadMode ?? DEFAULT_STALE_RELOAD_MODE,
		preloadStaleTime: options.preloadStaleTime ?? DEFAULT_PRELOAD_STALE_TIME,
		preloadGcTime: options.preloadGcTime ?? DEFAULT_GC_TIME,
		gcTime: options.gcTime ?? DEFAULT_GC_TIME
	}, matches);
	let history;
	let basePath = "";
	let stopHistory;
	let currentRun = null;
	let lastContext;
	const locationForRoute = (routeId) => locationForPath(compiled.pathForRoute(routeId, basePath));
	const writeHistory = (location, mode) => {
		if (mode && mode !== "none") history?.[mode](location);
	};
	const cancelCurrentRun = () => {
		currentRun?.controller.abort();
		currentRun = null;
	};
	const runHook = async (match, hook, context, hookOptions) => {
		if (!match || !hookOptions.shouldRun()) return;
		await compiled.byId.get(match.routeId)?.[hook]?.(context, match.data, {
			...hookOptions,
			location: match.location,
			deps: match.deps
		});
	};
	const cacheStoredMatch = (candidate) => {
		if (!candidate) return;
		const current = matches.getMatch(candidate.id);
		if (current?.status !== "success") return;
		const cached = current.abortController.signal.aborted ? {
			...current,
			abortController: new AbortController(),
			isFetching: false
		} : current;
		matches.cacheMatch(cached);
		const route = compiled.byId.get(current.routeId);
		if (route) loading.scheduleGc(cached, route);
	};
	const navigate = async (routeId, context, navigationOptions = {}, requestedLocation = locationForRoute(routeId), redirectFollow) => {
		const route = compiled.byId.get(routeId);
		if (!route) throw new Error(`Unknown route id "${routeId}".`);
		lastContext = { value: context };
		const location = normalizeLocation(requestedLocation);
		const previous = matches.getActiveMatch();
		const deps = route.loaderDeps?.(context, location) ?? "";
		const sameRoute = previous?.routeId === routeId;
		const matchId = matchIdForLocation(routeId, deps);
		const sameMatch = previous?.id === matchId;
		const revalidating = navigationOptions.revalidate === true;
		const cached = matches.getCachedMatch(matchId);
		const cachedReady = !sameMatch && cached?.status === "success" && cached.module !== void 0 && !cached.invalid;
		const cachedFresh = !revalidating && cachedReady && loading.isFresh(cached, route, "navigation");
		const backgroundReload = sameMatch && revalidating && previous?.status === "success" && previous.module !== void 0 ? true : cachedReady && !cachedFresh && loading.shouldReloadInBackground(route);
		writeHistory(location, navigationOptions.history);
		const ongoing = currentRun;
		if (ongoing?.matchId === matchId && ongoing.promise && !ongoing.controller.signal.aborted) {
			ongoing.location = location;
			matches.batch(() => {
				matches.updateMatch(matchId, (current) => ({
					...current,
					location
				}));
				matches.setLocation(location);
			});
			return ongoing.promise;
		}
		if (sameMatch && previous?.status === "success" && !previous.invalid && !revalidating) {
			cancelCurrentRun();
			matches.batch(() => {
				matches.updateMatch(previous.id, (current) => ({
					...current,
					location
				}));
				matches.setPending();
				matches.setLocation(location, location);
				matches.setStatus("success");
			});
			return;
		}
		currentRun?.controller.abort();
		const reusable = sameMatch ? previous : cached;
		const forceLoad = revalidating || Boolean(cached?.invalid);
		if (forceLoad && reusable?.isFetching) reusable.abortController.abort();
		const sharedController = inFlightAbortController(reusable);
		const controller = sharedController ?? new AbortController();
		const cause = revalidating ? "revalidate" : "navigation";
		const match = reusable ? {
			...reusable,
			location,
			abortController: controller,
			cause,
			error: void 0,
			invalid: sameMatch || reusable.invalid,
			isFetching: sameMatch || sharedController ? "loader" : false
		} : createRouteMatch(routeId, location, deps, cause, controller);
		const activatedCachedMatch = cachedReady && (cachedFresh || backgroundReload) ? {
			...match,
			isFetching: backgroundReload ? "loader" : false
		} : void 0;
		let targetPublished = Boolean(activatedCachedMatch);
		const run = {
			controller,
			matchId,
			location
		};
		currentRun = run;
		const hookOptions = {
			signal: controller.signal,
			shouldRun: () => currentRun === run && !controller.signal.aborted,
			revalidating,
			location,
			deps,
			cause
		};
		if (activatedCachedMatch) matches.batch(() => {
			cacheStoredMatch(previous);
			matches.setActive(activatedCachedMatch);
			matches.setPending();
			matches.setLocation(location, location);
			matches.setStatus("success");
		});
		else matches.batch(() => {
			if (sameMatch) matches.updateMatch(match.id, () => match);
			else matches.setPending(match);
			matches.setLocation(location);
			matches.setStatus(backgroundReload ? "success" : "loading");
		});
		if (!hookOptions.shouldRun()) return;
		const navigation = (async () => {
			let result;
			try {
				result = await loading.loadRoute(match, route, context, hookOptions, forceLoad, (module) => {
					if (!hookOptions.shouldRun() || matches.getActiveMatch()?.id === match.id) return;
					const loadedMatch = matches.getMatch(match.id);
					if (!loadedMatch) return;
					targetPublished = true;
					matches.batch(() => {
						cacheStoredMatch(previous);
						matches.setActive({
							...loadedMatch,
							module
						});
						matches.setPending();
						matches.setLocation(run.location, run.location);
					});
				});
			} catch (error) {
				if (!hookOptions.shouldRun()) return;
				let failure = error;
				if (isRouteRedirect(error)) {
					let follow;
					try {
						follow = beginRedirectFollow(location, error.location, redirectFollow);
					} catch (redirectError) {
						failure = redirectError;
					}
					if (follow) {
						matches.batch(() => {
							matches.updateMatch(match.id, (current) => ({
								...current,
								status: "redirected",
								isFetching: false,
								error,
								updatedAt: Date.now()
							}));
							matches.setStatus("redirected");
						});
						if (!hookOptions.shouldRun()) return;
						currentRun = null;
						await handleLocation(error.location, context, false, "replace", follow);
						return;
					}
				}
				const status = isRouteNotFound(failure) ? "notFound" : "error";
				const failedMatch = matches.getMatch(match.id);
				if (failedMatch) {
					const currentActive = targetPublished ? previous : matches.getActiveMatch();
					matches.batch(() => {
						if (!targetPublished && !sameMatch) cacheStoredMatch(currentActive);
						matches.updateMatch(match.id, (current) => ({
							...current,
							status,
							isFetching: false,
							error: failure,
							updatedAt: Date.now()
						}));
						if (!targetPublished) matches.setActive(matches.getMatch(match.id) ?? failedMatch);
						matches.setPending();
						matches.setLocation(run.location, run.location);
						matches.setStatus(status);
					});
				} else matches.setStatus(status);
				if (hookOptions.shouldRun()) currentRun = null;
				throw failure;
			}
			if (!hookOptions.shouldRun()) return;
			const resolvedMatch = {
				...matches.getMatch(match.id) ?? {
					...match,
					data: result.data,
					module: result.module,
					status: "success",
					isFetching: false,
					error: void 0,
					invalid: false,
					updatedAt: Date.now()
				},
				preload: false
			};
			const currentActive = targetPublished ? previous : matches.getActiveMatch();
			matches.batch(() => {
				if (!targetPublished && !sameMatch) cacheStoredMatch(currentActive);
				matches.setActive(resolvedMatch);
				matches.setPending();
				matches.setLocation(run.location, run.location);
				matches.setStatus("success");
			});
			const lifecycleErrors = [];
			if (!sameRoute) {
				try {
					await runHook(currentActive, "onLeave", context, {
						...hookOptions,
						revalidating: false
					});
				} catch (error) {
					lifecycleErrors.push(error);
				}
				try {
					await runHook(resolvedMatch, "onEnter", context, hookOptions);
				} catch (error) {
					lifecycleErrors.push(error);
				}
			}
			if (!hookOptions.shouldRun()) return;
			if (lifecycleErrors.length > 0) {
				const error = lifecycleErrors[0];
				matches.batch(() => {
					matches.updateMatch(resolvedMatch.id, (current) => ({
						...current,
						status: "error",
						error
					}));
					matches.setStatus("error");
				});
				if (hookOptions.shouldRun()) currentRun = null;
				throw error;
			}
			if (hookOptions.shouldRun()) currentRun = null;
		})();
		run.promise = navigation;
		if (backgroundReload && !revalidating) {
			navigation.catch(() => void 0);
			return;
		}
		await navigation;
	};
	const handleLocation = async (location, context, revalidate = false, historyMode = "none", redirectFollow) => {
		lastContext = { value: context };
		const normalized = normalizeLocation(location);
		const matched = compiled.routeIdFromPath(normalized.pathname, basePath);
		if (matched === null) {
			writeHistory(normalized, historyMode);
			cancelCurrentRun();
			matches.batch(() => {
				matches.setActive();
				matches.setPending();
				matches.setLocation(normalized, null);
				matches.setStatus("notFound");
			});
			return;
		}
		const refreshActive = revalidate && matches.getActiveMatch()?.routeId === matched;
		await navigate(matched, context, {
			history: historyMode,
			revalidate: refreshActive
		}, normalized, redirectFollow);
	};
	const preloadAtLocation = (routeId, context, location, redirectFollow) => {
		const route = compiled.byId.get(routeId);
		if (!route) return Promise.reject(/* @__PURE__ */ new Error(`Unknown route id "${routeId}".`));
		lastContext = { value: context };
		const deps = route.loaderDeps?.(context, location) ?? "";
		const matchId = matchIdForLocation(routeId, deps);
		const existing = matches.getMatch(matchId);
		const cached = matches.getCachedMatch(matchId);
		const active = matches.getActiveMatch();
		if (active?.id === matchId && active.status === "success" && !active.invalid) return Promise.resolve();
		const match = existing ?? createRouteMatch(routeId, location, deps, "preload", new AbortController(), true);
		if (!existing) matches.cacheMatch(match);
		const controller = match.abortController;
		const cause = existing && !cached ? match.cause : "preload";
		const hookOptions = {
			signal: controller.signal,
			shouldRun: () => !controller.signal.aborted,
			revalidating: false,
			location,
			deps,
			cause
		};
		return loading.loadRoute(match, route, context, hookOptions, false).then(() => void 0).catch((error) => {
			if (!hookOptions.shouldRun()) return;
			matches.removeCached(match.id);
			if (isRouteRedirect(error)) {
				const follow = beginRedirectFollow(location, error.location, redirectFollow);
				return preloadLocation(error.location, context, follow);
			}
		});
	};
	const preloadRoute = (routeId, context) => preloadAtLocation(routeId, context, locationForRoute(routeId));
	const preloadLocation = (location, context, redirectFollow) => {
		lastContext = { value: context };
		const normalized = normalizeLocation(location);
		const routeId = compiled.routeIdFromPath(normalized.pathname, basePath);
		return routeId === null ? Promise.resolve() : preloadAtLocation(routeId, context, normalized, redirectFollow);
	};
	const hasPendingNavigationToDifferentMatch = (matchId) => {
		const run = currentRun;
		return run !== null && !run.controller.signal.aborted && run.matchId !== matchId;
	};
	return {
		routes: [...compiled.byId.values()],
		getRoute: (routeId) => compiled.byId.get(routeId) ?? null,
		getMatch: matches.getMatch,
		preloadRoute,
		preloadLocation,
		invalidate(routeId) {
			matches.invalidate(routeId);
			const active = matches.getActiveMatch();
			if (!active || routeId !== void 0 && active.routeId !== routeId || !lastContext || routeId === void 0 && hasPendingNavigationToDifferentMatch(active.id)) return Promise.resolve();
			return navigate(active.routeId, lastContext.value, {
				history: "none",
				revalidate: true
			}, active.location);
		},
		getState: matches.getState,
		subscribe: matches.subscribe,
		subscribeSelector: matches.subscribeSelector,
		subscribeMatch: matches.subscribeMatch,
		pathForRoute: compiled.pathForRoute,
		routeIdFromPath: compiled.routeIdFromPath,
		start(nextHistory, nextBasePath, context) {
			const previous = stopHistory;
			let unsubscribe;
			const detach = () => unsubscribe?.();
			stopHistory = detach;
			history = nextHistory;
			basePath = nextBasePath;
			lastContext = { value: context };
			previous?.();
			unsubscribe = nextHistory.listen((location) => {
				if (stopHistory === detach && lastContext) handleLocation(location, lastContext.value).catch(() => void 0);
			});
			if (stopHistory !== detach) {
				unsubscribe();
				return Promise.resolve();
			}
			return handleLocation(nextHistory.location(), context, true);
		},
		navigate,
		navigateLocation(location, context) {
			return handleLocation(location, context);
		},
		revalidate(context, routeId) {
			const active = matches.getActiveMatch();
			const targetRouteId = routeId ?? active?.routeId;
			if (targetRouteId === void 0 || routeId === void 0 && active !== void 0 && hasPendingNavigationToDifferentMatch(active.id)) return Promise.resolve();
			const target = active?.routeId === targetRouteId ? active.location : locationForRoute(targetRouteId);
			return navigate(targetRouteId, context, {
				history: "none",
				revalidate: true
			}, target);
		},
		stop() {
			const detach = stopHistory;
			stopHistory = void 0;
			detach?.();
			cancelCurrentRun();
			history = void 0;
			lastContext = void 0;
			loading.clear();
			matches.clear();
		}
	};
}
export { createRouter, definePage, normalizeRouteBasePath, normalizeRoutePath, notFound, redirect };
