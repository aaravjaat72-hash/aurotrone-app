import { PdfBudgetError, PdfError } from "./errors.js";
export function resolveRenderSize(pageWidth, pageHeight, options = {}, maxRenderPixels) {
    const sizeKeys = ["dpi", "scale", "width", "height"].filter((key) => options[key] !== undefined);
    if (sizeKeys.length > 1) {
        throw new PdfError("size_conflict", `render() expects at most one of dpi, scale, width, height; got ${sizeKeys.join(", ")}`);
    }
    const rotate = (((options.rotate ?? 0) % 360) / 90);
    const rotated = rotate % 2 === 1;
    const baseWidth = rotated ? pageHeight : pageWidth;
    const baseHeight = rotated ? pageWidth : pageHeight;
    let width;
    let height;
    if (options.width !== undefined) {
        width = positiveInteger("width", options.width);
        const scale = width / positiveFiniteNumber("page width", baseWidth);
        height = requestedPixelSize(baseHeight, scale);
    }
    else if (options.height !== undefined) {
        height = positiveInteger("height", options.height);
        const scale = height / positiveFiniteNumber("page height", baseHeight);
        width = requestedPixelSize(baseWidth, scale);
    }
    else {
        const scale = options.scale !== undefined
            ? positiveFiniteNumber("scale", options.scale)
            : positiveFiniteNumber("dpi", options.dpi ?? 96) / 72;
        width = requestedPixelSize(baseWidth, scale);
        height = requestedPixelSize(baseHeight, scale);
    }
    const pixels = width * height;
    if (!Number.isSafeInteger(pixels) || pixels > maxRenderPixels) {
        throw new PdfBudgetError("renderPixels", pixels, `Rendered page has ${pixels} pixels; limit is ${maxRenderPixels}`);
    }
    return { width, height, rotate };
}
export function planImageRender(pageWidth, pageHeight, requestedScale, remainingPixels, maxDimension) {
    if (pageWidth <= 0 || pageHeight <= 0 || remainingPixels <= 0) {
        return null;
    }
    const dimensionLimit = positiveInteger("maxDimension", maxDimension);
    const pixelLimit = positiveInteger("maxPixels", remainingPixels);
    const maxScale = Math.min(requestedScale, Math.sqrt(pixelLimit / Math.max(1, pageWidth * pageHeight)), dimensionLimit / pageWidth, dimensionLimit / pageHeight);
    if (!Number.isFinite(maxScale) || maxScale <= 0) {
        return null;
    }
    let best = null;
    let low = 0;
    let high = maxScale;
    for (let i = 0; i < 32; i += 1) {
        const scale = (low + high) / 2;
        const width = Math.max(1, Math.ceil(pageWidth * scale));
        const height = Math.max(1, Math.ceil(pageHeight * scale));
        if (width <= dimensionLimit && height <= dimensionLimit && width * height <= pixelLimit) {
            best = { scale, width, height };
            low = scale;
        }
        else {
            high = scale;
        }
    }
    return best ? {
        ...best,
        capped: best.width < requestedPixelSize(pageWidth, requestedScale)
            || best.height < requestedPixelSize(pageHeight, requestedScale),
    } : null;
}
// 792 * (150 / 72) is 1650 in real math and 1650.0000000000002 in float.
// Ceil of that exact page is one pixel too tall, so snap to the nearest integer before rounding up.
function requestedPixelSize(pageSize, scale) {
    const raw = pageSize * scale;
    const nearest = Math.round(raw);
    if (Number.isFinite(raw) && Math.abs(raw - nearest) <= Number.EPSILON * Math.abs(raw) * 2) {
        return Math.max(1, nearest);
    }
    return Math.max(1, Math.ceil(raw));
}
export function positiveInteger(name, value) {
    return Math.max(1, Math.floor(positiveFiniteNumber(name, value)));
}
export function nonNegativeInteger(name, value) {
    if (!Number.isFinite(value) || value < 0) {
        throw new PdfError("budget", `${name} must be a finite non-negative number`);
    }
    return Math.floor(value);
}
export function positiveFiniteNumber(name, value) {
    if (!Number.isFinite(value) || value <= 0) {
        throw new PdfError("budget", `${name} must be a finite positive number`);
    }
    return value;
}
