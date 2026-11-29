// Paints a scene off the main thread, so the page never gets a long task from the canvas.
import { paint, type SceneOptions } from "./engine";

self.onmessage = (e: MessageEvent<{ id: number; w: number; h: number; o: SceneOptions }>) => {
  const { id, w, h, o } = e.data;
  const img = paint(w, h, o);
  (self as unknown as Worker).postMessage({ id, img }, [img.data.buffer]);
};
