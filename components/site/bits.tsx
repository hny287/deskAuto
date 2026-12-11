'use client';
/**
 * React Bits (reactbits.dev, components/bits/) tuned to DeskAuto's look: soft orange #ff8a4c on the 8b black.
 * Every one of them stops animating for people who ask for reduced motion.
 */
import dynamic from 'next/dynamic';
import CountUp from '@/components/bits/CountUp';
import GradientText from '@/components/bits/GradientText';
import ShinyText from '@/components/bits/ShinyText';
import SpotlightCard from '@/components/bits/SpotlightCard';
import BlurText from '@/components/bits/BlurText';
import Magnet from '@/components/bits/Magnet';
import ClickSpark from '@/components/bits/ClickSpark';
import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import '@/components/AeroShards.css';

// WebGL backgrounds: client only, never in the server render.
const LightRays = dynamic(() => import('@/components/bits/LightRays'), { ssr: false });
const Aurora = dynamic(() => import('@/components/bits/Aurora'), { ssr: false });
const Particles = dynamic(() => import('@/components/bits/Particles'), { ssr: false });
const AeroShards = dynamic(() => import('@/components/AeroShards'), { ssr: false });

const ORANGE = '#ff8a4c';

/** Light rays falling from the top, behind the homepage hero. */
export function HeroRays({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-x-0 top-0 -z-10 h-[1000px] [mask-image:linear-gradient(to_bottom,black_70%,transparent)]', className)}>
      <LightRays raysOrigin="top-center" raysColor={ORANGE} raysSpeed={1} lightSpread={1.2} rayLength={2.2} fadeDistance={1.2} saturation={1} intensity={1.4} followMouse mouseInfluence={0.15} />
    </div>
  );
}

/** A slow aurora band (footer call to action, sign-in pages). */
export function AuroraBand({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-0 -z-10', className)}>
      <Aurora colorStops={['#ff8a4c', '#ffb078', '#c2410c']} amplitude={0.9} blend={0.6} speed={0.5} />
    </div>
  );
}

/** Faint drifting particles behind a page heading. */
export function ParticleField({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-0 -z-10 [mask-image:linear-gradient(to_left,black_55%,transparent)]', className)}>
      <Particles particleCount={260} particleSpread={10} speed={0.12} particleColors={[ORANGE, '#ffb078', '#ffffff']} particleBaseSize={110} sizeRandomness={1} alphaParticles moveParticlesOnHover particleHoverFactor={1.2} />
    </div>
  );
}

/** Words that shimmer in DeskAuto's orange. */
export function Shiny({ children, className }: { children: React.ReactNode; className?: string }) {
  return <ShinyText color={ORANGE} shineColor="#ffe2cf" speed={3} className={className}>{children}</ShinyText>;
}

/** A gradient headline accent. */
export function Gradient({ children, className }: { children: React.ReactNode; className?: string }) {
  return <GradientText colors={[ORANGE, '#ffc29a', '#ff6a2a', ORANGE]} animationSpeed={6} className={className}>{children}</GradientText>;
}

/** A number that counts up when it scrolls into view; anything that is not a plain number is shown as is. */
export function Count({ value, className }: { value: string; className?: string }) {
  if (!/^\d+$/.test(value)) return <span className={className}>{value}</span>;
  // The real number is in the page for search engines and screen readers; the count-up is for the eye.
  return <span className={className}><span className="sr-only">{value}</span><span aria-hidden><CountUp to={Number(value)} duration={1.6} /></span></span>;
}

/** A card with a soft orange spotlight that follows the pointer. */
export function Spot({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <SpotlightCard spotlightColor="rgba(255, 138, 76, 0.38)" borderGlow={1} className={cn('rounded-2xl p-6', className)}
      style={{ '--spotlight-card-surface': 'var(--card)', '--spotlight-card-border': 'var(--border)' } as React.CSSProperties}>
      {children}
    </SpotlightCard>
  );
}

/** A headline that blurs in word by word. */
export function Reveal({ text, className }: { text: string; className?: string }) {
  return <BlurText text={text} animateBy="words" direction="top" delay={90} className={className} />;
}

/** A button (or anything) that leans toward the pointer. */
export function Magnetic({ children }: { children: React.ReactNode }) {
  return <Magnet padding={70} magnetStrength={3}>{children}</Magnet>;
}

/** Orange sparks wherever you click. */
export function Sparks({ children }: { children: React.ReactNode }) {
  return <ClickSpark sparkColor={[ORANGE, '#ffc29a']} sparkSize={11} sparkRadius={22} sparkCount={10} duration={450}>{children}</ClickSpark>;
}

/** A card (any padding) with the orange spotlight, for the app's own tiles. */
export function SpotTile({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <SpotlightCard spotlightColor="rgba(255, 138, 76, 0.3)" className={className}
      style={{ '--spotlight-card-surface': 'var(--card)', '--spotlight-card-border': 'var(--border)' } as React.CSSProperties}>
      {children}
    </SpotlightCard>
  );
}

/** A formatted value ("$0.41", "1.2M", "84%", "38") that counts up once; anything else is shown as is. */
export function CountValue({ value, className }: { value: string; className?: string }) {
  const m = /^([^\d-]*)(\d+(?:\.\d+)?)(.*)$/.exec(value);
  if (!m) return <span className={className}>{value}</span>;
  const decimals = m[2].includes('.') ? m[2].split('.')[1].length : 0;
  return (
    <span className={className}>
      <span className="sr-only">{value}</span>
      <span aria-hidden><CountUp to={Number(m[2])} decimals={decimals} prefix={m[1]} suffix={m[3]} duration={1.2} trigger="load" /></span>
    </span>
  );
}

/**
 * The website's background (React Bits AeroShards, installed with `npx shadcn add @react-bits/AeroShards-JS-CSS`):
 * glass shards in DeskAuto's orange, fixed behind every page of the site. It follows the pointer through window
 * listeners, so it stays behind the content and never takes clicks.
 */
export function ShardsBackground() {
  const { resolvedTheme } = useTheme();
  const light = resolvedTheme === 'light';
  // AeroShards needs WebGPU (recent Chrome/Edge on Windows and macOS, Safari 26). Without it, or if it fails to
  // start: the grid with drifting glows and the WebGL particles.
  const [gpu, setGpu] = useState<boolean | null>(null);
  useEffect(() => { setGpu(typeof navigator !== 'undefined' && 'gpu' in navigator); }, []);
  if (gpu === false) return (
    <div aria-hidden className="desk-backdrop pointer-events-none fixed inset-0 -z-10">
      <Particles particleCount={220} particleSpread={10} speed={0.08} particleColors={[ORANGE, '#ffb078', '#ffffff']} particleBaseSize={90} sizeRandomness={1} alphaParticles />
    </div>
  );
  if (gpu === null) return <div aria-hidden className="desk-backdrop pointer-events-none fixed inset-0 -z-10" />;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10">
      <AeroShards shardColor={light ? '#e0703a' : '#ff8a4c'} accentColor={light ? '#1f7a4d' : '#ffb078'} lightMode={light}
        count={1100} speed={0.8} glow={0.4} vignette={0.45} grain={0.05} mouseStrength={0.5} markers="plus"
        style={{}} onError={(e: unknown) => { console.warn('AeroShards could not start; using the fallback background:', e); setGpu(false); }} />
    </div>
  );
}
