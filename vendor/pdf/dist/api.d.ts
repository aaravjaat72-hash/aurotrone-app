import type { createEngineImpl, EngineOptions, OpenPdfOptions, PdfDocument, PdfEngine } from "./engine.js";
import type { ExtractOptions, ExtractResult } from "./extract.js";
import type { PdfInput } from "./input.js";
export declare function createPdfApi(makeEngine: typeof createEngineImpl): {
    createEngine: (options?: EngineOptions) => Promise<PdfEngine>;
    openPdf: (input: PdfInput, options?: OpenPdfOptions) => Promise<PdfDocument>;
    extractPdf: (input: PdfInput, options?: ExtractOptions) => Promise<ExtractResult>;
    releaseExtractEngine: () => Promise<void>;
};
//# sourceMappingURL=api.d.ts.map