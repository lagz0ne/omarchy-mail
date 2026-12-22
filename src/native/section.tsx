/** @jsxImportSource @gpuix/react */
import { useData } from "@tinkered/react";
import type { ReactNode } from "react";

import { clip, column, looks, row } from "./look";
import { Label } from "./parts";

export function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ ...column, flexShrink: 0, width: "100%", gap: 12 }}>
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export function List({ children }: { children: ReactNode }) {
  return <div style={{ ...column, flexShrink: 0, gap: 6, paddingTop: 5 }}>{children}</div>;
}

export function Note({ children }: { children: string }) {
  const look = useData(looks);
  return <text style={{ color: look.text3, fontSize: 13, lineHeight: 19.5 }}>{children}</text>;
}

export function Entry({
  id,
  strong,
  title,
  note,
  children,
}: {
  id: string;
  strong?: string;
  title: string;
  note: string;
  children?: ReactNode;
}) {
  const look = useData(looks);
  const words = { fontSize: 13, lineHeight: 19.5, color: look.fg };
  return (
    <div
      testId={id}
      style={{
        ...row,
        flexShrink: 0,
        minHeight: 54,
        gap: 16,
        paddingTop: 8,
        paddingBottom: 8,
        paddingLeft: 12,
        paddingRight: 12,
        borderRadius: look.r.lg,
        backgroundColor: look.raised,
      }}
    >
      <div style={{ ...column, flexGrow: 1, flexBasis: 0, minWidth: 0, gap: 2 }}>
        <div style={{ ...row, gap: 4 }}>
          {strong ? <text style={{ ...words, fontWeight: 700 }}>{strong}</text> : null}
          <text style={{ ...clip, ...words }}>{title}</text>
        </div>
        <Label style={clip}>{note}</Label>
      </div>
      {children}
    </div>
  );
}
