'use client';

import { useEffect, useMemo, useState } from 'react';
import { IconZoomIn, IconZoomOut, IconZoomReset } from '@tabler/icons-react';
import './ImagePreview.css';

interface ImagePreviewProps {
  path: string;
  content: string;
  isSvg?: boolean;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

export default function ImagePreview({ path, content, isSvg = false }: ImagePreviewProps) {
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  const fileName = path.split(/[\\/]/).pop() || path;

  const src = useMemo(() => {
    if (!isSvg) return content;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`;
  }, [content, isSvg]);

  useEffect(() => {
    setZoom(1);
    setFailed(false);
  }, [path, src]);

  const adjustZoom = (delta: number) => {
    setZoom((value) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((value + delta) * 100) / 100)));
  };

  return (
    <div className="image-preview" role="document" aria-label="Image preview">
      <div className="image-preview-toolbar">
        <span className="image-preview-name" title={path}>
          {fileName}
        </span>
        <div className="image-preview-actions">
          <button
            type="button"
            className="image-preview-btn"
            title="Zoom out"
            aria-label="Zoom out"
            onClick={() => adjustZoom(-ZOOM_STEP)}
            disabled={zoom <= MIN_ZOOM}
          >
            <IconZoomOut size={14} />
          </button>
          <button
            type="button"
            className="image-preview-btn image-preview-zoom"
            title="Reset zoom"
            aria-label="Reset zoom"
            onClick={() => setZoom(1)}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="image-preview-btn"
            title="Zoom in"
            aria-label="Zoom in"
            onClick={() => adjustZoom(ZOOM_STEP)}
            disabled={zoom >= MAX_ZOOM}
          >
            <IconZoomIn size={14} />
          </button>
          <button
            type="button"
            className="image-preview-btn"
            title="Reset view"
            aria-label="Reset view"
            onClick={() => setZoom(1)}
          >
            <IconZoomReset size={14} />
          </button>
        </div>
      </div>
      <div className="image-preview-canvas">
        {failed ? (
          <div className="image-preview-message error">Unable to display this image.</div>
        ) : (
          <img
            className={`image-preview-image${zoom === 1 ? ' fit' : ''}`}
            src={src}
            alt={fileName}
            draggable={false}
            style={
              zoom === 1
                ? undefined
                : { width: `${zoom * 100}%`, maxWidth: 'none', maxHeight: 'none' }
            }
            onError={() => setFailed(true)}
          />
        )}
      </div>
    </div>
  );
}
