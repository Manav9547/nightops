// Adapted from shadcn/ui new-york-v4 dialog and tabs (MIT), with local CSS.
import type { ComponentProps, ReactNode } from "react";
import { Dialog as DialogPrimitive, Tabs as TabsPrimitive } from "radix-ui";
import { X } from "lucide-react";
export const Tabs = TabsPrimitive.Root;
export function TabsList(props: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List data-slot="tabs-list" {...props} />;
}
export function TabsTrigger(props: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return <TabsPrimitive.Trigger data-slot="tabs-trigger" {...props} />;
}
export function Modal({
  name,
  desc,
  close,
  children,
}: {
  name: string;
  desc: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPrimitive.Portal>
        <div data-slot="dialog-overlay" />
        <DialogPrimitive.Content data-slot="dialog-content">
          <DialogPrimitive.Title>{name}</DialogPrimitive.Title>
          <DialogPrimitive.Description>{desc}</DialogPrimitive.Description>
          {children}
          <DialogPrimitive.Close className="dismiss icon" aria-label="Close">
            <X />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
export function Avatar({ id, color }: { id: number; color: string }) {
  const mask = [
    "M4 5h2V3h2v2h6V3h2v2h2v2h2v8h-2v2H4v-2H2V7h2Z",
    "M3 7h2V5h2V3h8v2h2v2h2v2h2v4h-2v3h-3v2H6v-2H3v-3H1V9h2Z",
    "M3 7h2V5h3V3h6v2h3v2h2v2h2v6h-3v2H4v-2H1V9h2Z",
    "M2 7h3V5h12v2h3v9h-4v2H6v-2H2Z",
    "M5 6h12v2h3v7h-3v2H6l-3 3V8h2Z",
  ][id];
  return (
    <svg
      className="bot"
      width="55"
      height="55"
      viewBox="0 0 22 22"
      shapeRendering="crispEdges"
      aria-hidden="true"
      fill={color}
    >
      <path d={mask} />
      <path fill="#030815" d="M5 9h12v6H5z" />
      <path
        d={
          [
            "M7 10h2v3H7zm6 0h2v3h-2z",
            "M7 11h3v2H7zm6-1h2v3h-2z",
            "M7 10h2v3H7zm5 0h3v1h-3zm1 1h2v2h-2z",
            "M7 11h2v2H7zm6 0h2v2h-2z",
            "M7 11h2v2H7zm6 0h2v2h-2z",
          ][id]
        }
      />
      <path opacity=".28" fill="#031026" d="M4 15h14v2H4z" />
      {id === 1 && <path d="M6 4h10v2H6zM2 7h18v2H2z" />}
      {id === 2 && <path fill="#efe8ff" d="M10 3h2v4h-2zM3 7h16v1H3z" />}
      {id >= 3 && (
        <path
          d={
            id === 3
              ? "M10 2h2v4h-2zM9 1h4v2H9z"
              : "M15 2h2v4h-2zM17 1h2v2h-2zM1 10h2v4H1zm19 0h2v4h-2z"
          }
        />
      )}
      {id < 4 && <path d="M6 18h3v2H6zm7 0h3v2h-3z" />}
    </svg>
  );
}
