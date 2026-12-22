/** @jsxImportSource @gpuix/react */
import { useData } from "@tinkered/react";

import { peek } from "@/mail/peek";

import { clip, column, looks, row } from "./look";
import { Face, Icon, Label } from "./parts";
import { peekPage } from "./peek";

function PeekPage({ text }: { text: string }) {
  const look = useData(looks);
  const page = useData(peekPage({}));
  if (!page) {
    return (
      <text style={{ color: look.text2, fontSize: 12, lineHeight: 18 }}>
        {text.split("\n").slice(0, 8).join("\n").slice(0, 420) || "No text in this mail."}
      </text>
    );
  }

  const k = 308 / page.width;
  return (
    <div
      testId="peek-page"
      style={{
        position: "relative",
        height: 240,
        overflow: "hidden",
        borderRadius: look.r.md,
        backgroundColor: "#ffffff",
      }}
    >
      {page.tiles
        .filter((t) => t.y * k < 240)
        .map((t) => (
          <img
            key={t.y}
            src={t.src}
            objectFit="fill"
            style={{ position: "absolute", left: 0, top: t.y * k, width: 308, height: t.h * k }}
          />
        ))}
    </div>
  );
}

export function PeekCard() {
  const look = useData(looks);
  const { id, brief, top, left } = useData(peek);
  if (!id || !brief) return null;

  const { address, name } = brief.from;
  const sender = name || address;
  const line = { ...clip, color: look.fg, fontSize: 13, lineHeight: 19.5, fontWeight: 700 };
  return (
    <div
      testId="peek"
      style={{
        ...column,
        position: "absolute",
        top,
        left,
        width: 340,
        gap: 6,
        paddingTop: 12,
        paddingLeft: 16,
        paddingRight: 16,
        paddingBottom: 16,
        borderRadius: look.r.xl,
        backgroundColor: look.raised,
        boxShadow: look.float,
        pointerEvents: "none",
      }}
    >
      <div style={{ ...row, gap: 8 }}>
        <Face address={address} name={sender} size={28} />
        <div style={{ ...column, minWidth: 0 }}>
          <text style={line}>{sender}</text>
          <text style={{ ...clip, color: look.text3, fontSize: 11, lineHeight: 16.5 }}>
            {address}
          </text>
        </div>
      </div>
      <text style={line}>{brief.subject || "(no subject)"}</text>
      <PeekPage text={brief.text} />
      {brief.files > 0 ? (
        <div style={{ ...row, gap: 4 }}>
          <Icon name="Clip" size={13} color={look.text3} />
          <Label>{`${brief.files} ${brief.files === 1 ? "attachment" : "attachments"}`}</Label>
        </div>
      ) : null}
    </div>
  );
}
