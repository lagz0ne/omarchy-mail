import { useRouter, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";

export function Go({
  to,
  className,
  title,
  exact,
  also,
  search,
  data,
  children,
}: {
  to: readonly string[];
  className: string;
  title?: string;
  exact?: boolean;
  also?: readonly (readonly string[])[];
  search?: string;
  data?: Readonly<Record<`data-${string}`, string>>;
  children: ReactNode;
}) {
  const router = useRouter();
  const on = useRouterState({
    select: (state) => {
      const here = state.location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
      return [to, ...(also ?? [])].some((path) => {
        const deep = here.length >= path.length && path.every((part, i) => here[i] === part);
        return exact ? deep && here.length === path.length : deep;
      });
    },
  });
  const path = `/${to.map(encodeURIComponent).join("/")}${search ?? ""}`;

  return (
    <button
      type="button"
      className={on ? `${className} on` : className}
      aria-current={on ? "page" : undefined}
      title={title}
      onClick={() => router.history.push(path)}
      {...data}
    >
      {children}
    </button>
  );
}
