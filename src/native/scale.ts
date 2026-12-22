import { data } from "@tinkered/core";
import { useData } from "@tinkered/react";

export const scale = data({ label: "native.scale", initial: 2 });

export const useScale = () => useData(scale);
