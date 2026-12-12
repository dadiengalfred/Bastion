"use client";

import { useSyncExternalStore } from "react";

function partOfDay(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

const subscribe = () => () => {};

export function Greeting({ name }: { name: string }) {
  // Server renders a neutral greeting; the browser swaps in its local time of day.
  const greeting = useSyncExternalStore(subscribe, partOfDay, () => "Welcome back");
  return (
    <>
      {greeting}, <span className="capitalize">{name}</span>
    </>
  );
}
