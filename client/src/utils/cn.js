/** Join class names, skipping falsy values. Nested arrays are flattened. */
export function cn(...classes) {
  return classes.flat(Infinity).filter(Boolean).join(' ');
}
