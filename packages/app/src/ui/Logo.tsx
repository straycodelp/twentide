// The logo, in the drawing that suits a light or a dark page.
import dark from '../assets/logo-dark.svg';
import light from '../assets/logo-light.svg';
import { cn } from './cn.ts';

export function Logo({ className }: { readonly className?: string }) {
  return (
    <>
      <img src={dark} alt="Twentide" className={cn('in-data-[mode=light]:hidden', className)} />
      <img src={light} alt="Twentide" className={cn('in-data-[mode=dark]:hidden', className)} />
    </>
  );
}
