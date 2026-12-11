import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DOCS, docBySlug } from '@/components/site/docs-content';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => DOCS.map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = docBySlug((await params).slug);
  return d ? { title: `${d.title} · Desk auto docs`, description: d.summary } : {};
}

export default async function DocPage({ params }: Props) {
  const d = docBySlug((await params).slug);
  if (!d) notFound();
  const i = DOCS.indexOf(d), next = DOCS[i + 1];
  return (
    <>
      <p className="font-mono text-xs uppercase tracking-widest text-primary">Docs</p>
      <h1 className="mt-3 text-4xl font-bold">{d.title}</h1>
      <p className="mt-3 text-lg text-muted-foreground">{d.summary}</p>
      <div className="mt-8 grid gap-4">{d.body}</div>
      {next && <Link href={`/docs/${next.slug}`} className="mt-12 inline-block rounded-2xl border bg-card px-5 py-3 text-sm hover:border-primary/50">Next: <span className="font-semibold">{next.title}</span> →</Link>}
    </>
  );
}
