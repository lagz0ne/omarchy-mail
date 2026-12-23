import { type InputHTMLAttributes, useCallback } from "react";

/** An input that takes the focus each time it shows. `autoFocus` is not enough: only React acts on
 * it, and a browser follows the `autofocus` attribute once in the life of a page. */
export function FocusedInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const focus = useCallback((field: HTMLInputElement | null) => field?.focus(), []);
  return <input ref={focus} {...props} />;
}
