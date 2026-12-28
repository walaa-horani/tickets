import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

/**
 * Reads QR codes in the browser. Chrome on Windows has no built-in BarcodeDetector, so this brings its
 * own decoder. Import it on demand: the decoder is about 1 MB and only the scan page needs it.
 */

// By default the library downloads its decoder from a public CDN. This serves it from our own app.
const decoder = new URL("zxing-wasm/reader/zxing_reader.wasm", import.meta.url).href;
prepareZXingModule({ overrides: { locateFile: (path, prefix) => (path.endsWith(".wasm") ? decoder : prefix + path) } });

/** Enough detail for a small code in a photo, without the memory a full phone picture needs. */
const MAX_SIDE = 2500;

/** The different QR codes in a picture or video frame, at most two: more than one is already too many. */
export async function readQrCodes(source: Blob | HTMLVideoElement): Promise<string[]> {
  const image = await createImageBitmap(source);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This browser cannot draw pictures");
  // Transparent parts would otherwise turn black and hide the code.
  context.fillStyle = "white";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  image.close();
  const found = await readBarcodes(context.getImageData(0, 0, width, height), {
    formats: ["QRCode"],
    tryHarder: true,
    maxNumberOfSymbols: 2,
  });
  return [...new Set(found.map((code) => code.text))];
}
