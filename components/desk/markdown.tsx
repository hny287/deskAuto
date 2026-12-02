'use client';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/utils';

// Styled to the design language. Raw HTML is never rendered (react-markdown's default), and unsafe
// link schemes such as javascript: are dropped by its default URL transform.
const components: Components = {
  h1: ({ node: _, ...p }) => <h3 className="mt-3 mb-1 text-base font-bold first:mt-0" {...p} />,
  h2: ({ node: _, ...p }) => <h3 className="mt-3 mb-1 text-[15px] font-bold first:mt-0" {...p} />,
  h3: ({ node: _, ...p }) => <h4 className="mt-2 mb-1 font-display font-semibold first:mt-0" {...p} />,
  p: ({ node: _, ...p }) => <p className="my-1.5 first:mt-0 last:mb-0" {...p} />,
  ul: ({ node: _, ...p }) => <ul className="my-1.5 list-disc space-y-0.5 pl-5 marker:text-muted-foreground" {...p} />,
  ol: ({ node: _, ...p }) => <ol className="my-1.5 list-decimal space-y-0.5 pl-5 marker:text-muted-foreground" {...p} />,
  li: ({ node: _, ...p }) => <li className="pl-0.5" {...p} />,
  a: ({ node: _, ...p }) => <a className="text-primary underline underline-offset-2 hover:no-underline" target="_blank" rel="noreferrer noopener" {...p} />,
  strong: ({ node: _, ...p }) => <strong className="font-semibold text-foreground" {...p} />,
  blockquote: ({ node: _, ...p }) => <blockquote className="my-2 border-l-2 border-primary/50 pl-3 text-muted-foreground" {...p} />,
  hr: () => <hr className="my-3 border-border" />,
  code: ({ node: _, className, ...p }) => <code className={cn('rounded bg-muted px-1 py-0.5 font-mono text-[0.92em]', className)} {...p} />,
  pre: ({ node: _, ...p }) => <pre className="my-2 overflow-x-auto rounded-lg border bg-background p-3 font-mono text-xs leading-relaxed [&_code]:bg-transparent [&_code]:p-0" {...p} />,
  table: ({ node: _, ...p }) => <div className="my-2 overflow-x-auto rounded-lg border"><table className="w-full border-collapse text-[13px]" {...p} /></div>,
  th: ({ node: _, ...p }) => <th className="border-b bg-muted px-2.5 py-1.5 text-left font-semibold" {...p} />,
  td: ({ node: _, ...p }) => <td className="border-b px-2.5 py-1.5 align-top last:border-r-0" {...p} />,
  input: ({ node: _, ...p }) => <input className="mr-1.5 accent-[var(--primary)] align-middle" disabled {...p} />,
};

/** The agent's Markdown: headings, emphasis, lists, task lists, tables, code and links. */
export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn('text-sm leading-relaxed break-words', className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{text}</ReactMarkdown>
    </div>
  );
}
