import { memo } from "react";

import type { Account } from "./contract";

export const Face = memo(function Face({
  address,
  name,
  size,
}: {
  address: string;
  name: string;
  size: "xs" | "sm" | "md" | "lg";
}) {
  const query = new URLSearchParams({ n: name.slice(0, 1) });
  return (
    <img
      className={`face face-${size}`}
      data-ui="face"
      src={`/api/face/${encodeURIComponent(address.toLowerCase())}?${query}`}
      alt=""
      loading={size === "xs" || size === "sm" ? "lazy" : "eager"}
      decoding="async"
      draggable={false}
    />
  );
});

export const AccountFace = memo(function AccountFace({
  account,
  size,
}: {
  account: Account;
  size: "xs" | "sm" | "md" | "lg";
}) {
  const query = new URLSearchParams({ kind: "account", p: account.provider, n: account.email });
  return (
    <img
      className={`face face-${size} account-face`}
      data-ui="account-face"
      data-hue={account.hue}
      src={`/api/face/${encodeURIComponent(account.email.toLowerCase())}?${query}`}
      alt=""
      loading={size === "xs" || size === "sm" ? "lazy" : "eager"}
      decoding="async"
      draggable={false}
    />
  );
});
