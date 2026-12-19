import { LibterminalError } from "./index.js";
import { n as safeClose, t as cleanReason } from "./websocket-close-BsFBSxmH.js";
// src/worker.ts
const WEB_SOCKET_CONNECTING = 0;
const WEB_SOCKET_OPEN = 1;
const WEB_SOCKET_CLOSING = 2;
const WEB_SOCKET_CLOSED = 3;
const encoder = new TextEncoder();
function bridgeWebSockets(left, right, options = {}) {
	const deniedReason = options.deniedReason ?? "terminal control revoked";
	const controlCheckIntervalMs = options.controlCheckIntervalMs ?? 5e3;
	let leftInputQueue = Promise.resolve();
	let rightOutputQueue = Promise.resolve();
	let controlTimer;
	let controlCheckInFlight;
	let leftCanSend = true;
	let outstandingRightBytes = 0;
	let stopped = false;
	let resolveCompleted = noop;
	const completed = new Promise((resolve) => {
		resolveCompleted = resolve;
	});
	const reportError = (error) => {
		try {
			options.onError?.(error);
		} catch {}
	};
	const sanitizeReason = (value) => {
		const source = typeof value === "string" ? value : "";
		try {
			return cleanReason(options.sanitizeCloseReason?.(source) ?? source);
		} catch (error) {
			reportError(error);
			return "";
		}
	};
	const stop = () => {
		if (stopped) return;
		stopped = true;
		if (controlTimer) {
			clearInterval(controlTimer);
			controlTimer = void 0;
		}
		left.removeEventListener("message", onLeftMessage);
		right.removeEventListener("message", onRightMessage);
		left.removeEventListener("close", onLeftClose);
		right.removeEventListener("close", onRightClose);
		left.removeEventListener("error", onLeftError);
		right.removeEventListener("error", onRightError);
		Promise.allSettled([leftInputQueue, rightOutputQueue]).then(() => resolveCompleted());
	};
	const close = (code = 1e3, reason = "bridge closed") => {
		stop();
		closePair(left, right, code, sanitizeReason(reason));
	};
	const fail = (error) => {
		reportError(error);
		close(1011, "terminal bridge error");
	};
	const verifyControl = async () => {
		if (!options.canSendLeft) return true;
		let canSend = false;
		try {
			canSend = await options.canSendLeft();
		} catch (error) {
			reportError(error);
		}
		leftCanSend = canSend;
		if (!canSend) close(1008, deniedReason);
		return canSend;
	};
	const revalidateControl = async () => {
		if (stopped) return false;
		try {
			options.reconcileSubscription?.();
			if (stopped) return false;
			controlCheckInFlight ??= verifyControl().finally(() => {
				controlCheckInFlight = void 0;
			});
			const allowed = await controlCheckInFlight;
			return !stopped && allowed;
		} catch (error) {
			fail(error);
			return false;
		}
	};
	const canForward = () => !stopped && pairIsOpen(left, right);
	function onLeftMessage(event) {
		const data = captureWebSocketMessageData(event.data);
		leftInputQueue = leftInputQueue.then(async () => {
			if (!canForward()) return;
			if (!leftCanSend || !await revalidateControl() || !canForward()) return;
			const forwarded = await normalizeWebSocketMessageData(data);
			if (!canForward()) return;
			const acknowledgedBytes = options.forwardRightOutputAcknowledgements ? decodeOutputAcknowledgement(forwarded) : null;
			if (acknowledgedBytes !== null) {
				if (acknowledgedBytes <= outstandingRightBytes) {
					outstandingRightBytes -= acknowledgedBytes;
					sendOutputAcknowledgement(right, acknowledgedBytes);
				}
				return;
			}
			right.send(forwarded);
		}).catch(fail);
	}
	function onRightMessage(event) {
		const data = captureWebSocketMessageData(event.data);
		rightOutputQueue = rightOutputQueue.then(async () => {
			if (!canForward()) return;
			const forwarded = await normalizeWebSocketMessageData(data);
			if (!canForward()) return;
			left.send(forwarded);
			if (options.forwardRightOutputAcknowledgements) outstandingRightBytes += terminalMessageByteLength(forwarded);
			else if (options.acknowledgeRightOutputImmediately) sendOutputAcknowledgement(right, terminalMessageByteLength(forwarded));
		}).catch(fail);
	}
	function onLeftClose(event) {
		closePeer(event, right, sanitizeReason);
		stop();
	}
	function onRightClose(event) {
		closePeer(event, left, sanitizeReason);
		stop();
	}
	function onLeftError() {
		fail(new LibterminalError("transport_closed", "left WebSocket failed"));
	}
	function onRightError() {
		fail(new LibterminalError("transport_closed", "right WebSocket failed"));
	}
	left.addEventListener("message", onLeftMessage);
	right.addEventListener("message", onRightMessage);
	left.addEventListener("close", onLeftClose);
	right.addEventListener("close", onRightClose);
	left.addEventListener("error", onLeftError);
	right.addEventListener("error", onRightError);
	if (left.readyState >= WEB_SOCKET_CLOSED || right.readyState >= WEB_SOCKET_CLOSED) {
		const leftClosed = left.readyState >= WEB_SOCKET_CLOSED;
		const rightClosed = right.readyState >= WEB_SOCKET_CLOSED;
		stop();
		if (!leftClosed) closePeer({
			code: 1e3,
			reason: "peer closed"
		}, left, sanitizeReason);
		if (!rightClosed) closePeer({
			code: 1e3,
			reason: "peer closed"
		}, right, sanitizeReason);
	} else if (left.readyState < WEB_SOCKET_CLOSING && right.readyState < WEB_SOCKET_CLOSING && options.canSendLeft) {
		revalidateControl();
		if (!stopped && controlCheckIntervalMs > 0) controlTimer = setInterval(() => void revalidateControl(), controlCheckIntervalMs);
	}
	return {
		completed,
		get rightOutputAcknowledgementBytes() {
			return outstandingRightBytes;
		},
		revalidateControl,
		close
	};
}
function terminalOutputAcknowledgements(value) {
	try {
		return new URL(value).searchParams.get("flow") === "ack-v1";
	} catch {
		return false;
	}
}
function decodeOutputAcknowledgement(value) {
	if (typeof value !== "string" || !value.startsWith("{") || value.length > 100) return null;
	try {
		const parsed = JSON.parse(value);
		if (!isRecord(parsed)) return null;
		const bytes = parsed.bytes;
		return parsed.type === "ack" && Number.isInteger(bytes) && Number(bytes) > 0 && Number(bytes) <= 1048576 ? Number(bytes) : null;
	} catch {
		return null;
	}
}
function terminalMessageByteLength(value) {
	return typeof value === "string" ? encoder.encode(value).byteLength : value.byteLength;
}
function sendOutputAcknowledgement(socket, bytes) {
	if (bytes > 0 && socket.readyState === 1) socket.send(JSON.stringify({
		type: "ack",
		bytes
	}));
}
async function normalizeWebSocketMessageData(data) {
	if (typeof data === "string" || data instanceof ArrayBuffer) return data;
	if (ArrayBuffer.isView(data)) {
		const copied = new Uint8Array(data.byteLength);
		copied.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
		return copied.buffer;
	}
	if (typeof Blob !== "undefined" && data instanceof Blob) return data.arrayBuffer();
	if (hasArrayBuffer(data)) return data.arrayBuffer();
	return String(data);
}
function captureWebSocketMessageData(data) {
	if (data instanceof ArrayBuffer) return data.slice(0);
	if (ArrayBuffer.isView(data)) return new Uint8Array(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)).buffer;
	return data;
}
function pairIsOpen(left, right) {
	return left.readyState === 1 && right.readyState === 1;
}
function closePeer(event, peer, sanitizeReason) {
	if (canClose(peer)) safeClose(peer, event.code || 1e3, sanitizeReason(event.reason || "peer closed"));
}
function closePair(left, right, code, reason) {
	if (canClose(left)) safeClose(left, code, reason);
	if (canClose(right)) safeClose(right, code, reason);
}
function canClose(socket) {
	return socket.readyState === 1 || socket.readyState === 0;
}
function hasArrayBuffer(value) {
	return value !== null && typeof value === "object" && "arrayBuffer" in value && typeof value.arrayBuffer === "function";
}
function isRecord(value) {
	return value !== null && typeof value === "object";
}
function noop() {}
export { WEB_SOCKET_CONNECTING, WEB_SOCKET_OPEN, bridgeWebSockets, decodeOutputAcknowledgement, normalizeWebSocketMessageData, sendOutputAcknowledgement, terminalMessageByteLength, terminalOutputAcknowledgements };
