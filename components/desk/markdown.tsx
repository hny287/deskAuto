'use client';
import { cn } from '@/lib/utils';

/**
 * The agent's Markdown. ponytail: plain text until react-markdown is installed (the install needs
 * your approval); then this renders headings, lists, tables, code and links.
 */
export function Markdown({ text, className }: { text: string; className?: string }) {
  return <div className={cn('whitespace-pre-wrap text-sm leading-relaxed', className)}>{text}</div>;
}
