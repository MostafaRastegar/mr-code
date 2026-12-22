'use client';

import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { getTextDirection, textLang } from '../lib/agent/text-direction';
import './AgentMarkdown.css';

export default function AgentMarkdown({ text }: { text: string }) {
  const direction = getTextDirection(text);
  return (
    <div className="agent-markdown" dir={direction} lang={textLang(text)}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _node, ...props }) => (
            <a {...props} target="_blank" rel="noreferrer noopener" />
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
