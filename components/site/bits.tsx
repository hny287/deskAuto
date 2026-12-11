'use client';
/**
 * React Bits (reactbits.dev, components/bits/) tuned to Desk's look: soft orange #ff8a4c on the 8b black.
 * Every one of them stops animating for people who ask for reduced motion.
 */
import dynamic from 'next/dynamic';
import CountUp from '@/components/bits/CountUp';
import GradientText from '@/components/bits/GradientText';
import ShinyText from '@/components/bits/ShinyText';
import SpotlightCard from '@/components/bits/SpotlightCard';
import { cn } from '@/lib/utils';

// WebGL backgrounds: client only, never in the server render.
const LightRays = dynamic(() => import('@/components/bits/LightRays'), { ssr: false });
const Aurora = dynamic(() => import('@/components/bits/Aurora'), { ssr: false });
const Particles = dynamic(() => import('@/components/bits/Particles'), { ssr: false });

const ORANGE = '#ff8a4c';

/** Light rays falling from the top, behind the homepage hero. */
export function HeroRays({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-x-0 top-0 -z-10 h-[900px] opacity-70 [mask-image:linear-gradient(to_bottom,black_40%,transparent)]', className)}>
      <LightRays raysOrigin="top-center" raysColor={ORANGE} raysSpeed={0.6} lightSpread={0.9} rayLength={1.4} fadeDistance={1} saturation={0.9} followMouse mouseInfluence={0.08} />
    </div>
  );
}

/** A slow aurora band (footer call to action, sign-in pages). */
export function AuroraBand({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-0 -z-10 opacity-60', className)}>
      <Aurora colorStops={['#ff8a4c', '#ffb078', '#c2410c']} amplitude={0.9} blend={0.6} speed={0.5} />
    </div>
  );
}

/** Faint drifting particles behind a page heading. */
export function ParticleField({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-0 -z-10 opacity-60 [mask-image:linear-gradient(to_left,black_30%,transparent_85%)]', className)}>
      <Particles particleCount={140} particleSpread={10} speed={0.06} particleColors={[ORANGE, '#ffb078', '#ffffff']} particleBaseSize={70} sizeRandomness={0.8} alphaParticles disableRotation />
    </div>
  );
}

/** Words that shimmer in Desk's orange. */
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
    <SpotlightCard spotlightColor="rgba(255, 138, 76, 0.22)" className={cn('rounded-2xl p-6', className)}
      style={{ '--spotlight-card-surface': 'var(--card)', '--spotlight-card-border': 'var(--border)' } as React.CSSProperties}>
      {children}
    </SpotlightCard>
  );
}
