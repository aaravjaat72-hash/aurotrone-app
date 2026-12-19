import { t as AsyncByteQueue } from "./byte-queue-DHhD6mVL.js";
import { t as concatenateBytes } from "./bytes-BhVpuHjK.js";
import "./worker.js";
// src/testing.ts
const LIBTERMINAL_EXPORTS = [
	"@openclaw/libterminal",
	"@openclaw/libterminal/protocol",
	"@openclaw/libterminal/stream",
	"@openclaw/libterminal/browser",
	"@openclaw/libterminal/node",
	"@openclaw/libterminal/worker",
	"@openclaw/libterminal/worker-assets",
	"@openclaw/libterminal/testing"
];
function createFakeTerminalDuplex() {
	const output = new AsyncByteQueue(Number.POSITIVE_INFINITY);
	const writes = [];
	const sizes = [];
	const closeReasons = [];
	return {
		output,
		writes,
		sizes,
		closeReasons,
		write: async (bytes) => {
			writes.push(new Uint8Array(bytes));
		},
		resize: async (size) => {
			sizes.push({ ...size });
		},
		close: async (reason) => {
			closeReasons.push(reason);
			output.close();
		},
		emitOutput: (bytes) => {
			output.enqueue(bytes, "drop-oldest");
		},
		endOutput: () => output.close()
	};
}
var FakeWebSocket = class {
	readyState = 1;
	sent = [];
	closed;
	listeners = {
		message: /* @__PURE__ */ new Set(),
		close: /* @__PURE__ */ new Set(),
		error: /* @__PURE__ */ new Set()
	};
	send(data) {
		this.sent.push(data);
	}
	close(code, reason) {
		this.closed = {
			code,
			reason
		};
		this.readyState = 3;
	}
	addEventListener(type, listener) {
		this.listeners[type].add(listener);
	}
	removeEventListener(type, listener) {
		this.listeners[type].delete(listener);
	}
	receive(data) {
		for (const listener of this.listeners.message) listener({ data });
	}
	emitClose(code = 1e3, reason = "") {
		this.readyState = 3;
		for (const listener of this.listeners.close) listener({
			code,
			reason
		});
	}
	emitError() {
		for (const listener of this.listeners.error) listener();
	}
};
var ManualClock = class {
	currentTime = 0;
	nextId = 1;
	tasks = /* @__PURE__ */ new Map();
	now() {
		return this.currentTime;
	}
	setTimeout(callback, delayMs) {
		const id = this.nextId++;
		this.tasks.set(id, {
			at: this.currentTime + Math.max(0, delayMs),
			callback
		});
		return id;
	}
	clearTimeout(id) {
		this.tasks.delete(id);
	}
	advanceBy(durationMs) {
		if (!Number.isFinite(durationMs) || durationMs < 0) throw new RangeError("durationMs must be a non-negative finite number");
		const target = this.currentTime + durationMs;
		for (;;) {
			const next = this.nextTask(target);
			if (!next) break;
			this.currentTime = next.at;
			this.tasks.delete(next.id);
			next.callback();
		}
		this.currentTime = target;
	}
	nextTask(target) {
		let selected;
		for (const [id, task] of this.tasks) {
			if (task.at > target || selected && selected.at <= task.at) continue;
			selected = {
				id,
				...task
			};
		}
		return selected;
	}
};
function terminalBytes(value) {
	return new TextEncoder().encode(value);
}
function terminalText(chunks) {
	return new TextDecoder().decode(concatenateBytes([...chunks]));
}
async function collectTerminalOutput(output, limit = Number.POSITIVE_INFINITY) {
	const chunks = [];
	for await (const chunk of output) {
		chunks.push(new Uint8Array(chunk));
		if (chunks.length >= limit) break;
	}
	return chunks;
}
export { FakeWebSocket, LIBTERMINAL_EXPORTS, ManualClock, collectTerminalOutput, createFakeTerminalDuplex, terminalBytes, terminalText };
