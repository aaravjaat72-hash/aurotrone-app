import { createEngineImpl } from "./engine.js";
import { createPdfApi } from "./api.js";
import { encodePngRgba, encodePngRgbaCompressed } from "./png.js";
export { PDFIUM_RELEASE, PDFIUM_WASM_SHA256 } from "./constants.js";
export { PdfBudgetError, PdfDestroyedError, PdfError, PdfFormatError, PdfPageRangeError, PdfPasswordError, PdfSecurityError, } from "./errors.js";
export { renderInlineImages, resolveInlineImageProtocol } from "./inline.js";
export const { createEngine, openPdf, extractPdf, releaseExtractEngine } = createPdfApi(createEngineImpl);
export function encodePng(rgba, options) {
    if (options.compress === false) {
        return encodePngRgba(options.width, options.height, rgba);
    }
    return encodePngRgbaCompressed(options.width, options.height, rgba);
}
