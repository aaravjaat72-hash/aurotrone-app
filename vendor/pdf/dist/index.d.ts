export { PDFIUM_RELEASE, PDFIUM_WASM_SHA256 } from "./constants.js";
export { PdfBudgetError, PdfDestroyedError, PdfError, PdfFormatError, PdfPageRangeError, PdfPasswordError, PdfSecurityError, } from "./errors.js";
export type { EngineOptions, OpenPdfOptions, PdfDocument, PdfEngine } from "./engine.js";
export type { ExtractMode, ExtractOptions, ExtractResult, PdfImage } from "./extract.js";
export type { PdfInput } from "./input.js";
export type { PdfMetadata } from "./document.js";
export type { PdfPage } from "./page.js";
export type { RenderOptions } from "./render.js";
export type { InlineImageMode, InlineImageProtocol, InlineImage } from "./inline.js";
export { renderInlineImages, resolveInlineImageProtocol } from "./inline.js";
export type EncodePngOptions = {
    width: number;
    height: number;
    compress?: boolean;
};
export declare const createEngine: (options?: import("./engine.js").EngineOptions) => Promise<import("./engine.js").PdfEngine>, openPdf: (input: import("./input.js").PdfInput, options?: import("./engine.js").OpenPdfOptions) => Promise<import("./engine.js").PdfDocument>, extractPdf: (input: import("./input.js").PdfInput, options?: import("./extract.js").ExtractOptions) => Promise<import("./extract.js").ExtractResult>, releaseExtractEngine: () => Promise<void>;
export declare function encodePng(rgba: Uint8Array, options: EncodePngOptions & {
    compress: false;
}): Uint8Array;
export declare function encodePng(rgba: Uint8Array, options: EncodePngOptions & {
    compress?: true;
}): Promise<Uint8Array>;
export declare function encodePng(rgba: Uint8Array, options: EncodePngOptions): Promise<Uint8Array> | Uint8Array;
//# sourceMappingURL=index.d.ts.map