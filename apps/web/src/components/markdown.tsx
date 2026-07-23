"use client";

import { Streamdown, type StreamdownProps } from "streamdown";

export function Markdown(props: StreamdownProps) {
  return <Streamdown {...props} />;
}
