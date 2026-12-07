// Shared building blocks.
import { motion, type HTMLMotionProps } from "motion/react";
import { useMemo, type ReactNode } from "react";
import { renderRich } from "./render";

export const spring = { type: "spring", stiffness: 420, damping: 34 } as const;

export function Rich({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => renderRich(text), [text]);
  return <div className={`rich ${className ?? ""}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

type BtnProps = HTMLMotionProps<"button"> & { variant?: "primary" | "ghost" | "soft" | "danger"; icon?: ReactNode };
export function Button({ variant = "soft", icon, children, className, ...rest }: BtnProps) {
  return (
    <motion.button
      whileTap={{ scale: 0.96 }}
      transition={spring}
      className={`btn btn-${variant} ${className ?? ""}`}
      {...rest}
    >
      {icon}
      {children as ReactNode}
    </motion.button>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button className={`toggle ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <motion.span layout transition={spring} className="knob" />
    </button>
  );
}

export const Empty = ({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) => (
  <motion.div className="empty" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
    <div className="empty-icon">{icon}</div>
    <h2>{title}</h2>
    {children}
  </motion.div>
);
