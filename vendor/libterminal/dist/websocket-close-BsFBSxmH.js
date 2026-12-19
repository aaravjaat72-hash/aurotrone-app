// src/websocket-close.ts
function cleanReason(value) {
	return truncateReason((typeof value === "string" ? value : "").trim());
}
function truncateReason(source) {
	let result = "";
	let bytes = 0;
	for (const character of source) {
		const point = character.codePointAt(0);
		const characterBytes = 1 + Number(point > 127) + Number(point > 2047) + Number(point > 65535);
		if (bytes + characterBytes > 123) break;
		result += character;
		bytes += characterBytes;
	}
	return result;
}
function validCloseCode(code) {
	return Number.isInteger(code) && (code === 1e3 || code >= 1001 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006 || code >= 3e3 && code <= 4999);
}
function safeClose(socket, code, reason, onError) {
	const safeCode = validCloseCode(code) ? code : 1e3;
	const safeReason = truncateReason(reason);
	try {
		socket.close(safeCode, safeReason);
	} catch {
		try {
			socket.close(1e3, safeReason);
		} catch {
			try {
				socket.close();
			} catch (error) {
				onError?.(error);
			}
		}
	}
}
export { safeClose as n, cleanReason as t };
