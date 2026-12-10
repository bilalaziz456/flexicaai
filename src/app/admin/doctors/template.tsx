import type { ReactNode } from "react";

/**
 * Re-mounted on every navigation inside Doctors (a template, unlike the layout), so the
 * view that arrives fades and rises in under the tabs. Off when the device asks for
 * reduced motion.
 */
export default function DoctorsTemplate({ children }: { children: ReactNode }) {
  return (
    <div className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-300">
      {children}
    </div>
  );
}
