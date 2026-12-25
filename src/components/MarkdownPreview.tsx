'use client';

import type { CSSProperties, MouseEvent } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import './MarkdownPreview.css';

export interface MarkdownPreviewProps {
  content: string;
}

const RTL_SCRIPT = /[\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u0780-\u07BF\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const STRONG_CHAR = /\p{L}/u;

export function detectMarkdownDirection(content: string): 'rtl' | 'ltr' {
  for (const char of content) {
    if (!STRONG_CHAR.test(char)) continue;
    return RTL_SCRIPT.test(char) ? 'rtl' : 'ltr';
  }
  return 'ltr';
}

function handleLinkClick(event: MouseEvent<HTMLAnchorElement>, href?: string) {
  if (!href) {
    event.preventDefault();
    return;
  }
  if (href.startsWith('#')) {
    return;
  }
  event.preventDefault();
  if (!/^(https?:|mailto:)/i.test(href)) {
    return;
  }
  window.open(href, '_blank', 'noopener,noreferrer');
}

function mapCellAlign(style?: CSSProperties): CSSProperties | undefined {
  const textAlign = style?.textAlign;
  if (textAlign !== 'left' && textAlign !== 'right') return style;
  return { ...style, textAlign: textAlign === 'left' ? 'start' : 'end' };
}

const markdownComponents: Components = {
  p: ({ node: _node, ...props }) => <p dir="auto" {...props} />,
  h1: ({ node: _node, ...props }) => <h1 dir="auto" {...props} />,
  h2: ({ node: _node, ...props }) => <h2 dir="auto" {...props} />,
  h3: ({ node: _node, ...props }) => <h3 dir="auto" {...props} />,
  h4: ({ node: _node, ...props }) => <h4 dir="auto" {...props} />,
  h5: ({ node: _node, ...props }) => <h5 dir="auto" {...props} />,
  h6: ({ node: _node, ...props }) => <h6 dir="auto" {...props} />,
  td: ({ node: _node, style, ...props }) => <td style={mapCellAlign(style)} {...props} />,
  th: ({ node: _node, style, ...props }) => <th style={mapCellAlign(style)} {...props} />,
  pre: ({ node: _node, ...props }) => <pre dir="ltr" {...props} />,
  a: ({ href, title, children }) => (
    <a href={href} title={title} onClick={(event) => handleLinkClick(event, href)}>
      {children}
    </a>
  ),
  table: ({ node: _node, ...props }) => (
    <div className="markdown-table-wrap">
      <table dir="auto" {...props} />
    </div>
  ),
};

export default function MarkdownPreview({ content }: MarkdownPreviewProps) {
  const direction = detectMarkdownDirection(content);

  return (
    <div
      className="markdown-preview"
      role="document"
      aria-label="Markdown preview"
      dir={direction}
    >
      <article className="markdown-body">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
          {content}
        </ReactMarkdown>
      </article>
    </div>
  );
}
