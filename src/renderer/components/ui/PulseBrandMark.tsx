import { useEffect, useRef, type ReactElement } from 'react';
import { glowAlpha, smoothBass } from '../../video/motionMath';
import { getMotionLevel, subscribeBass } from '../../motion/motionLevel';
import { BrandMark } from './BrandMark';

/**
 * Header mark that breathes with the bass on air: a tiny scale and a soft pink halo, both
 * written straight to the DOM (no React renders) and only in "completo" motion.
 */
export function PulseBrandMark({ className }: { className?: string }): ReactElement {
  const markRef = useRef<HTMLSpanElement | null>(null);
  const haloRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let smooth = 0;
    let last = performance.now();
    return subscribeBass((bass) => {
      const mark = markRef.current;
      const halo = haloRef.current;
      if (!mark || !halo) return;
      const now = performance.now();
      if (getMotionLevel() !== 'completo') {
        if (smooth !== 0) {
          smooth = 0;
          mark.style.transform = '';
          halo.style.opacity = '0';
        }
        last = now;
        return;
      }
      smooth = smoothBass(smooth, bass, now - last);
      last = now;
      mark.style.transform = `scale(${(1 + smooth * 0.14).toFixed(3)})`;
      halo.style.opacity = String(Math.min(0.9, glowAlpha(smooth, 1)).toFixed(2));
    });
  }, []);

  return (
    <span className="relative inline-flex shrink-0">
      <span
        ref={haloRef}
        aria-hidden="true"
        className="pointer-events-none absolute -inset-1.5 rounded-full opacity-0"
        style={{ background: 'radial-gradient(circle, rgba(255,79,168,0.55) 0%, rgba(34,225,240,0.18) 55%, transparent 72%)' }}
      />
      <span ref={markRef} className="relative inline-flex will-change-transform">
        <BrandMark className={className} />
      </span>
    </span>
  );
}
