import { describe, expect, it, vi } from "vitest";
import { createPdfJsLoader, pdfAssetUrl, type PdfJsApi } from "../../src/renderer/internal-plugins/pdf/load-pdfjs";

const api = {} as PdfJsApi;

describe("pdf.js loader", () => {
  it("shares one in-flight load and caches success", async () => {
    const load = vi.fn(async () => api);
    const get = createPdfJsLoader(load);
    const [a, b] = await Promise.all([get(), get()]);
    expect(a).toBe(api);
    expect(b).toBe(api);
    await get();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("clears the memo on failure so a later open can retry", async () => {
    const load = vi.fn<() => Promise<PdfJsApi>>().mockRejectedValueOnce(new Error("boom")).mockResolvedValue(api);
    const get = createPdfJsLoader(load);
    await expect(get()).rejects.toThrow("boom");
    await expect(get()).resolves.toBe(api);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("resolves assets next to renderer.js", () => {
    const doc = { querySelector: () => ({ getAttribute: () => "../../dist/renderer.js?v=1" }) } as unknown as Document;
    expect(pdfAssetUrl("pdfjs.js", doc)).toBe("../../dist/pdfjs.js");
    expect(pdfAssetUrl("pdf.worker.js", doc)).toBe("../../dist/pdf.worker.js");
  });
});
