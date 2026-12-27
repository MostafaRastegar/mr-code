export type EscapeHandler = () => void;

interface EscapeLayer {
  id: number;
  handler: EscapeHandler;
}

const layers: EscapeLayer[] = [];
let nextLayerId = 1;
let listenerAttached = false;

function handleKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
  const top = layers[layers.length - 1];
  if (!top) return;
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  top.handler();
}

function ensureListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  listenerAttached = true;
  window.addEventListener('keydown', handleKeyDown, true);
}

export function pushEscapeLayer(handler: EscapeHandler): () => void {
  ensureListener();
  const layer: EscapeLayer = { id: nextLayerId++, handler };
  layers.push(layer);
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const index = layers.findIndex((item) => item.id === layer.id);
    if (index !== -1) layers.splice(index, 1);
  };
}

export function hasEscapeLayers(): boolean {
  return layers.length > 0;
}
