// The logo, in the drawing that suits a light or a dark page.
import dark from '../assets/logo-dark.svg';
import lineDark from '../assets/horizontal-dark.svg';
import lineLight from '../assets/horizontal-light.svg';
import light from '../assets/logo-light.svg';
import { cn } from './cn.ts';

/** `line`: the drawing and the name side by side, for a bar. */
export function Logo({ className, line = false }: { readonly className?: string, readonly line?: boolean }) {
  return (
    <>
      <img src={line ? lineDark : dark} alt="Twentide" className={cn('in-data-[mode=light]:hidden', className)} />
      <img src={line ? lineLight : light} alt="Twentide" className={cn('in-data-[mode=dark]:hidden', className)} />
    </>
  );
}
