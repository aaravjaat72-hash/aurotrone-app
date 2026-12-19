import { LibterminalError } from "./index.js";
import { t as AsyncByteQueue } from "./byte-queue-DHhD6mVL.js";
import { t as concatenateBytes } from "./bytes-BhVpuHjK.js";
// src/stream.ts
var BoundedReplayBuffer = class {
	maxBytes;
	chunks = [];
	storedBytes = 0;
	constructor(maxBytes = 524288) {
		if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError("maxBytes must be a non-negative safe integer");
		this.maxBytes = maxBytes;
	}
	get byteLength() {
		return this.storedBytes;
	}
	append(bytes) {
		if (bytes.byteLength === 0 || this.maxBytes === 0) return;
		const chunk = new Uint8Array(bytes.byteLength > this.maxBytes ? bytes.subarray(bytes.byteLength - this.maxBytes) : bytes);
		this.chunks.push(chunk);
		this.storedBytes += chunk.byteLength;
		this.trim();
	}
	snapshot() {
		return this.chunks.map((chunk) => chunk.slice());
	}
	clear() {
		this.chunks = [];
		this.storedBytes = 0;
	}
	trim() {
		let removedChunks = 0;
		while (this.storedBytes > this.maxBytes) {
			const chunk = this.chunks[removedChunks];
			const excess = this.storedBytes - this.maxBytes;
			if (excess >= chunk.byteLength) {
				removedChunks += 1;
				this.storedBytes -= chunk.byteLength;
			} else {
				this.chunks[removedChunks] = chunk.slice(excess);
				this.storedBytes -= excess;
			}
		}
		if (removedChunks > 0) this.chunks.splice(0, removedChunks);
	}
};
var TerminalFanout = class {
	replay;
	subscriberBufferBytes;
	slowSubscriberPolicy;
	onEvent;
	subscribers = /* @__PURE__ */ new Map();
	closed = false;
	constructor(options) {
		this.replay = new BoundedReplayBuffer(options?.replayBytes);
		this.subscriberBufferBytes = options?.subscriberBufferBytes ?? 1048576;
		if (!Number.isSafeInteger(this.subscriberBufferBytes) || this.subscriberBufferBytes < 1) throw new RangeError("subscriberBufferBytes must be a positive safe integer");
		this.slowSubscriberPolicy = options?.slowSubscriberPolicy ?? "disconnect";
		this.onEvent = options?.onEvent;
	}
	get subscriberCount() {
		return this.subscribers.size;
	}
	publish(bytes) {
		if (this.closed || bytes.byteLength === 0) return;
		this.replay.append(bytes);
		const subscribers = [...this.subscribers];
		for (const [subscriberId, subscriber] of subscribers) {
			const droppedBytes = subscriber.enqueue(bytes, this.slowSubscriberPolicy);
			if (droppedBytes === 0) continue;
			this.onEvent?.({
				type: "subscriber-overflow",
				subscriberId,
				droppedBytes,
				policy: this.slowSubscriberPolicy
			});
			if (this.slowSubscriberPolicy === "disconnect") this.removeSubscriber(subscriberId, subscriber, "subscriber buffer overflow");
		}
	}
	subscribe(id, options) {
		if (this.closed) throw new LibterminalError("transport_closed", "terminal fanout is closed");
		if (this.subscribers.has(id)) throw new Error(`terminal subscriber ${id} already exists`);
		const subscriber = new AsyncByteQueue(this.subscriberBufferBytes);
		this.subscribers.set(id, subscriber);
		if (options?.replay !== false) for (const chunk of this.replay.snapshot()) subscriber.enqueue(chunk, "drop-oldest");
		return {
			id,
			[Symbol.asyncIterator]: () => subscriber,
			close: (reason) => this.removeSubscriber(id, subscriber, reason)
		};
	}
	close(reason) {
		if (this.closed) return;
		this.closed = true;
		for (const [subscriberId, subscriber] of this.subscribers) this.removeSubscriber(subscriberId, subscriber, reason);
		this.replay.clear();
	}
	removeSubscriber(id, subscriber, reason) {
		if (this.subscribers.get(id) !== subscriber) return;
		this.subscribers.delete(id);
		subscriber.close();
		this.onEvent?.({
			type: "subscriber-closed",
			subscriberId: id,
			reason
		});
	}
};
var BatchPublisher = class {
	sink;
	maxBatchBytes;
	flushIntervalMs;
	onError;
	chunks = [];
	bytes = 0;
	timer;
	pending = Promise.resolve();
	failureReported = false;
	stopped = false;
	abortSignal;
	abortHandler;
	constructor(sink, options) {
		this.sink = sink;
		this.maxBatchBytes = options?.maxBatchBytes ?? 65536;
		this.flushIntervalMs = options?.flushIntervalMs ?? 40;
		this.onError = options?.onError;
		if (!Number.isSafeInteger(this.maxBatchBytes) || this.maxBatchBytes < 1) throw new RangeError("maxBatchBytes must be a positive safe integer");
		if (!Number.isSafeInteger(this.flushIntervalMs) || this.flushIntervalMs < 0) throw new RangeError("flushIntervalMs must be a non-negative safe integer");
		if (options?.signal?.aborted) {
			this.stopped = true;
			return;
		}
		this.abortSignal = options?.signal;
		this.abortHandler = () => void this.stop().catch((error) => this.reportFailure(error));
		this.abortSignal?.addEventListener("abort", this.abortHandler, { once: true });
	}
	write(bytes) {
		if (this.stopped || bytes.byteLength === 0) return;
		this.chunks.push(new Uint8Array(bytes));
		this.bytes += bytes.byteLength;
		if (this.bytes >= this.maxBatchBytes) {
			this.flush().catch((error) => this.reportFailure(error));
			return;
		}
		if (!this.timer) this.timer = setTimeout(() => {
			this.flush().catch((error) => this.reportFailure(error));
		}, this.flushIntervalMs);
	}
	async flush() {
		this.clearTimer();
		if (this.chunks.length === 0) {
			await this.pending;
			return;
		}
		const batch = concatenateBytes(this.chunks, this.bytes);
		this.chunks = [];
		this.bytes = 0;
		this.pending = this.pending.then(() => this.sink(batch)).catch((error) => {
			this.stopped = true;
			this.dropBufferedChunks();
			throw error;
		});
		await this.pending;
	}
	async stop() {
		this.detachAbort();
		if (this.stopped) {
			await this.pending;
			return;
		}
		this.stopped = true;
		await this.flush();
	}
	reportFailure(error) {
		if (this.failureReported) return;
		this.failureReported = true;
		this.onError?.(error);
	}
	dropBufferedChunks() {
		this.chunks = [];
		this.bytes = 0;
		this.clearTimer();
	}
	clearTimer() {
		if (!this.timer) return;
		clearTimeout(this.timer);
		this.timer = void 0;
	}
	detachAbort() {
		if (this.abortSignal && this.abortHandler) this.abortSignal.removeEventListener("abort", this.abortHandler);
		this.abortSignal = void 0;
		this.abortHandler = void 0;
	}
};
export { BatchPublisher, BoundedReplayBuffer, TerminalFanout };
