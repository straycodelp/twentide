import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Joins class names; of two utilities that set the same thing, the later one wins. */
export const cn = (...inputs: ClassValue[]): string => twMerge(clsx(inputs));
