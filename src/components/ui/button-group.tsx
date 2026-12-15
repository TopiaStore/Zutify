"use client";

import { isValidElement, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, KeyboardEvent, PointerEvent, ReactNode, RefObject } from "react";
import * as DropdownPrimitive from "@radix-ui/react-dropdown-menu";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import type { TargetAndTransition } from "motion/react";
import { ChevronDown } from "lucide-react";
import { motionTokens } from "./button-group-utils/motion-tokens";
import styles from "./button-group-utils/button-group.module.css";

export type ButtonGroupVariant = "outline" | "solid";
export type ButtonGroupSize = "sm" | "md";
export type ButtonGroupOrientation = "horizontal" | "vertical";

export interface ButtonGroupItem {
                                    
  id: string;
                                                                           
  label: string;
                                                                                
  reserve?: string[];
  icon?: ReactNode;
                                                                           
  iconOnly?: boolean;
  content?: ReactNode;
  onSelect?: () => void;
  href?: string;
  disabled?: boolean;
}

export interface ButtonGroupMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  onSelect?: () => void;
  href?: string;
  disabled?: boolean;
  destructive?: boolean;
                                                                               
  reserve?: string[];
  keepOpen?: boolean;
  busy?: boolean;
                                                                             
  afterClose?: boolean;
}

export interface ButtonGroupMenu {
  label: string;
  items: ButtonGroupMenuItem[];
                                                                                
  icon?: ReactNode;
  triggerClassName?: string;
  className?: string;
  heading?: ReactNode;
                                                                          
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export interface ButtonGroupProps {
  items: ButtonGroupItem[];
  menu?: ButtonGroupMenu;
  label: string;
  variant?: ButtonGroupVariant;
  size?: ButtonGroupSize;
  orientation?: ButtonGroupOrientation;
  collapseLabels?: boolean;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

const MENU = "button-group-menu";
const rest: TargetAndTransition = { opacity: 1, y: 0, scale: 1, filter: "blur(0px)" };
const textIn: TargetAndTransition = { opacity: 0, y: 4, filter: `blur(${motionTokens.blur.soft}px)` };
const textOut: TargetAndTransition = {
  opacity: 0, y: -3, filter: `blur(${motionTokens.blur.soft}px)`,
  transition: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] },
};
const fadeIn: TargetAndTransition = { ...rest, opacity: 0 };
const fadeOut: TargetAndTransition = { opacity: 0, transition: { duration: motionTokens.duration.instant } };

function iconKey(node: ReactNode): string {
  if (!isValidElement(node)) return node == null || typeof node === "boolean" ? "" : String(node);
  const type = node.type as string | { displayName?: string; name?: string };
  return typeof type === "string" ? type : (type?.displayName ?? type?.name ?? "icon");
}

                                                                                 
function useMorphWidth(content: RefObject<HTMLElement | null>, key: string, reduced: boolean) {
  const width = useMotionValue<number | "auto">("auto");
  const lastKey = useRef(key), armedUntil = useRef(0);
  useLayoutEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    armedUntil.current = performance.now() + 700;
  }, [key]);
  useEffect(() => {
    const node = content.current, slot = node?.parentElement;
    if (!node || !slot || typeof ResizeObserver === "undefined") return;
    let measured = false;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const next = entry.contentRect.width;
      if (!next || !measured || reduced || performance.now() > armedUntil.current) {
        measured = next > 0;
        width.jump(next || "auto");
        delete slot.dataset.morphing;
        return;
      }
      slot.dataset.morphing = "";
      animate(width, next, {
        ...motionTokens.spring.morph,
        onComplete: () => { delete slot.dataset.morphing; },
      });
    });
    observer.observe(node);
    return () => { observer.disconnect(); width.stop(); };
  }, [content, reduced, width]);
  return width;
}

                                                                                 
function SegmentContent({ item, reduced }: { item: ButtonGroupItem; reduced: boolean }) {
  const contentRef = useRef<HTMLSpanElement>(null);
  const key = `${iconKey(item.icon)}|${item.content !== undefined ? "\u0000content" : item.iconOnly ? "" : item.label}`;
  const width = useMorphWidth(contentRef, key, reduced);
  const sizers = item.iconOnly || item.content !== undefined ? [] : [...new Set([item.label, ...(item.reserve ?? [])])];
  return <motion.span className={styles.slot} style={{ width }} aria-hidden="true">
    <span ref={contentRef} className={styles.slotContent}>
      {sizers.map(text => <span key={text} className={`${styles.phase} ${styles.sizer}`}>
        {item.icon ? <span className={styles.iconBox} /> : null}
        <span className={styles.label} data-collapsible={item.icon ? "" : undefined}>{text}</span>
      </span>)}
      <AnimatePresence initial={false}>
        <motion.span key={key} className={styles.phase} initial={reduced ? fadeIn : textIn} animate={rest} exit={reduced ? fadeOut : textOut}
          transition={reduced ? { duration: motionTokens.duration.instant } : { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] }}>
          {item.icon ? <span className={styles.icon}>{item.icon}</span> : null}
          {item.content !== undefined ? <span className={styles.value}>{item.content}</span> : item.iconOnly ? null : <span className={styles.label} data-collapsible={item.icon ? "" : undefined}>{item.label}</span>}
        </motion.span>
      </AnimatePresence>
    </span>
  </motion.span>;
}

const inside = (node: HTMLElement, x: number, y: number) => {
  const rect = node.getBoundingClientRect();
  return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
};
const segmentsIn = (root: HTMLElement | null) => Array.from(root?.querySelectorAll<HTMLElement>(":scope > [data-key]") ?? []);
const segmentIn = (root: HTMLElement | null, key: string | null) => key === null ? undefined : segmentsIn(root).find(node => node.dataset.key === key);
function boxOf(group: HTMLElement, node: HTMLElement) {
  const outer = group.getBoundingClientRect(), inner = node.getBoundingClientRect();
  const scale = group.offsetWidth && Math.abs(outer.width - group.offsetWidth) > 1 ? outer.width / group.offsetWidth : 1;
  return [(inner.left - outer.left) / scale - group.clientLeft + group.scrollLeft, (inner.top - outer.top) / scale - group.clientTop + group.scrollTop, inner.width / scale, inner.height / scale];
}
const inert = (node: HTMLElement) => (node as HTMLButtonElement).disabled || node.getAttribute("aria-disabled") === "true";

                                                                            
export function ButtonGroup({ items, menu, label, variant = "outline", size = "md", orientation = "horizontal", collapseLabels = true, disabled = false, className, style }: ButtonGroupProps) {
  const reduced = useReducedMotion() ?? false;
  const root = useRef<HTMLDivElement>(null);
  const vertical = orientation === "vertical";
  const [hover, setHover] = useState<string | null>(null);
  const [pressed, setPressed] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [internalMenuOpen, setMenuOpen] = useState(false);
  const menuOpen = menu?.open ?? internalMenuOpen;
  const [portalContainer, setPortalContainer] = useState<HTMLElement | undefined>();
  const afterMenuClose = useRef<(() => void) | null>(null);
  const touchTrigger = useRef(false);
  // Status menu saat jari menyentuh pemicu. Radix (DismissableLayer) menutup
  // menu pada pointerdown di luar konten — termasuk pemicunya sendiri — jadi
  // saat `click` tiba, state sudah "tertutup" dan toggle naif membukanya lagi
  // (menu berkedip / tampak acak: buka, tutup, buka...). Keputusan buka/tutup
  // harus memakai status *sebelum* sentuhan, bukan sesudah Radix menutupnya.
  const openAtTouchStart = useRef(false);
  // Ketukan sentuh diputuskan pada pointerup (bukan `click`): di ponsel, klik
  // sintetis kadang hilang ketika DOM berubah di bawah jari (menu lain menutup
  // saat pointerdown) sehingga ketukan terasa "kadang jalan, kadang tidak".
  const touchGesture = useRef<{ x: number; y: number; armed: boolean } | null>(null);
  const changeMenuOpen = (open: boolean) => {
    if (open) {
      // Remain inside an existing modal's active subtree, not an inert sibling.
      const modal = root.current?.closest<HTMLElement>('[role="dialog"]');
      setPortalContainer(modal?.closest<HTMLElement>('.feature-overlay') || modal || undefined);
    }
    setMenuOpen(open);
    menu?.onOpenChange?.(open);
  };
  const active = hover ?? pressed ?? (menuOpen ? MENU : null) ?? focused;
  const keys = [...items.map(item => item.id), ...(menu ? [MENU] : [])];
  const activeIndex = active ? keys.indexOf(active) : -1;
  const inertKey = `${disabled}${items.map(item => item.disabled ? 1 : 0).join("")}`;
  const x = useMotionValue(0), y = useMotionValue(0), width = useMotionValue(0), height = useMotionValue(0), opacity = useMotionValue(0);
  const shown = useRef<string | null>(null);

  useLayoutEffect(() => {
    const node = segmentIn(root.current, active);
    if (!node || (inert(node) && active !== focused)) {
      if (shown.current) animate(opacity, 0, { duration: reduced ? motionTokens.duration.instant : motionTokens.duration.fast, ease: [...motionTokens.ease.standard] });
      shown.current = null;
      return;
    }
    const target = boxOf(root.current!, node);
    const values = [x, y, width, height];
    if (!shown.current || reduced) {
      values.forEach((value, index) => value.jump(target[index]!));
      animate(opacity, 1, { duration: reduced ? motionTokens.duration.instant : motionTokens.duration.fast, ease: [...motionTokens.ease.standard] });
    } else {
      values.forEach((value, index) => animate(value, target[index]!, motionTokens.spring.snappy));
      animate(opacity, 1, { duration: motionTokens.duration.fast });
    }
    shown.current = active;
    // inertKey rechecks a segment disabled under a stationary pointer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, inertKey, reduced, x, y, width, height, opacity]);

  const keyList = keys.join("\u0000");
  useEffect(() => {
    const group = root.current;
    if (!group || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const node = segmentIn(group, shown.current);
      if (!node) return;
      const target = boxOf(group, node);
      [x, y, width, height].forEach((value, index) => {
        if (Math.abs(value.get() - target[index]!) < 0.01) return;
        if (value.isAnimating() && !reduced) animate(value, target[index]!, motionTokens.spring.snappy);
        else value.jump(target[index]!);
      });
    });
    observer.observe(group);
    segmentsIn(group).forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, [keyList, reduced, x, y, width, height]);

  const [overflowing, setCompact] = useState(false);
  const fullWidth = useRef(0), blockedAt = useRef(0);
  const collapsible = collapseLabels && !vertical && items.some(item => item.icon && !item.iconOnly && item.content === undefined);
  const compact = collapsible && overflowing;
  useEffect(() => {
    const group = root.current, parent = group?.parentElement;
    if (!group || !parent || !collapsible || typeof ResizeObserver === "undefined") return;
    const check = () => {
      const box = getComputedStyle(parent);
      const available = parent.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
      if (group.dataset.compact === undefined) {
        if (group.scrollWidth > group.clientWidth + 1) {
          fullWidth.current = group.scrollWidth + 2;
          blockedAt.current = available;
          setCompact(true);
        }
      } else if (available > blockedAt.current && available >= fullWidth.current) setCompact(false);
    };
    const observer = new ResizeObserver(check);
    observer.observe(group);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [collapsible, keyList]);

  useEffect(() => {
    if (!pressed) return;
    const release = () => setPressed(null);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => { window.removeEventListener("pointerup", release); window.removeEventListener("pointercancel", release); };
  }, [pressed]);
  const hit = (event: PointerEvent) => {
    for (const node of segmentsIn(root.current)) if (inside(node, event.clientX, event.clientY)) return inert(node) ? null : (node.dataset.key ?? null);
    return null;
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => { if (event.pointerType !== "touch") setHover(hit(event)); };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => { if (event.button === 0) setPressed(hit(event)); };
  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement, key = target.dataset.key;
    if (key === undefined) return;
    let visible = true;
    try { visible = target.matches(":focus-visible"); } catch {                     }
    setFocused(visible ? key : null);
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>) => { if (!root.current?.contains(event.relatedTarget as Node | null)) setFocused(null); };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    const list = segmentsIn(root.current).filter(node => !(node as HTMLButtonElement).disabled);
    const index = list.findIndex(node => node === document.activeElement);
    if (index < 0) return;
    const rtl = !vertical && getComputedStyle(root.current!).direction === "rtl";
    const forward = vertical ? "ArrowDown" : rtl ? "ArrowLeft" : "ArrowRight";
    const backward = vertical ? "ArrowUp" : rtl ? "ArrowRight" : "ArrowLeft";
    const last = list.length - 1;
    const target = event.key === forward ? (index === last ? 0 : index + 1) : event.key === backward ? (index === 0 ? last : index - 1) : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (target < 0) return;
    event.preventDefault(); list[target]!.focus();
  };

  const [announcement, setAnnouncement] = useState("");
  const labels = useRef<Map<string, string> | null>(null);
  const activated = useRef({ key: "", at: 0 });
  const labelList = items.map(item => `${item.id}\u0000${item.label}`).join("\u0001");
  useEffect(() => {
    const previous = labels.current;
    labels.current = new Map(items.map(item => [item.id, item.label]));
    if (!previous) return;
    const recent = performance.now() - activated.current.at < 1000;
    const changed = items.filter(item => recent && item.id === activated.current.key && previous.has(item.id) && previous.get(item.id) !== item.label && item.content === undefined);
    if (changed.length) setAnnouncement(changed.map(item => item.label).join(", "));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labelList]);
  const select = (item: ButtonGroupItem) => { activated.current = { key: item.id, at: performance.now() }; item.onSelect?.(); };
  const quiet = (index: number) => activeIndex >= 0 && (index === activeIndex || index === activeIndex + 1) ? "" : undefined;

  const segments = items.map((item, index) => {
    const off = item.disabled && !disabled;
    const named = item.iconOnly || item.content !== undefined || (compact && !!item.icon);
    const common = {
      className: [styles.segment, item.iconOnly ? styles.iconOnly : ""].filter(Boolean).join(" "),
      "data-key": item.id, "data-quiet": quiet(index),
      "data-collapsible": item.icon && !item.iconOnly && item.content === undefined ? "" : undefined,
      "aria-label": named ? item.label : undefined,
      title: item.iconOnly || (compact && item.icon) ? item.label : undefined,
    };
    const body = <span className={styles.content}><SegmentContent item={item} reduced={reduced} /></span>;
    if (item.href && !off && !disabled) return <a key={item.id} {...common} href={item.href} onClick={() => select(item)}>{body}{named ? null : <span className={styles.srOnly}>{item.label}</span>}</a>;
    return <button key={item.id} {...common} type="button" disabled={disabled} aria-disabled={off || undefined} onClick={off ? undefined : () => select(item)}>{body}{named ? null : <span className={styles.srOnly}>{item.label}</span>}</button>;
  });
  const classes = ["button-group-theme", styles.group, styles[variant], styles[size], vertical ? styles.vertical : "", compact ? styles.compact : "", !items.length && menu ? styles.menuOnly : "", className].filter(Boolean).join(" ");
  const group = <div ref={root} className={classes} style={style} role="group" aria-label={label} aria-disabled={disabled || undefined} data-orientation={orientation} data-compact={compact ? "" : undefined}
    onPointerMove={onPointerMove} onPointerLeave={() => setHover(null)} onPointerDown={onPointerDown} onFocus={onFocus} onBlur={onBlur} onKeyDown={onKeyDown}>
    <motion.span className={styles.highlight} style={{ x, y, width, height, opacity }} data-pressed={pressed && pressed === active ? "" : undefined} aria-hidden="true" />
    {segments}
    {menu ? <DropdownPrimitive.Trigger className={[styles.segment, styles.trigger, menu.triggerClassName].filter(Boolean).join(" ")} data-key={MENU} data-quiet={quiet(items.length)} aria-label={menu.label} title={menu.label} disabled={disabled}
      onPointerDown={(event) => {
        // Touch/pen: Radix would open on pointerdown, so merely touching or
        // starting a scroll on the three dots showed the menu. Open on the
        // completed tap (click) instead; mouse keeps the native behaviour.
        touchTrigger.current = event.pointerType !== "mouse";
        if (!touchTrigger.current) return;
        openAtTouchStart.current = menuOpen;
        touchGesture.current = { x: event.clientX, y: event.clientY, armed: !disabled };
        event.preventDefault();
      }}
      onPointerMove={(event) => {
        const gesture = touchGesture.current;
        if (gesture?.armed && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 10) gesture.armed = false; // mulai menggulir
      }}
      onPointerCancel={() => { if (touchGesture.current) touchGesture.current.armed = false; }}
      onPointerUp={(event) => {
        const gesture = touchGesture.current;
        touchGesture.current = null;
        if (event.pointerType === "mouse" || !gesture?.armed) return;
        if (openAtTouchStart.current) {
          // Ketukan pada menu yang sedang terbuka = tutup, dan tetap tertutup
          // (Radix mungkin sudah menutupnya pada pointerdown).
          if (menuOpen) changeMenuOpen(false);
          return;
        }
        changeMenuOpen(true);
      }}
      onClick={(event) => {
        // Sentuh: sudah ditangani di pointerup; telan klik sintetis agar tidak
        // men-toggle dua kali. Mouse: biarkan Radix (toggle pada pointerdown).
        if (!touchTrigger.current) return;
        touchTrigger.current = false;
        event.preventDefault();
      }}>
      <span className={styles.content}>{menu.icon ?? <ChevronDown className={styles.chevron} aria-hidden="true" />}</span>
    </DropdownPrimitive.Trigger> : null}
    <span className={styles.srOnly} aria-live="polite">{announcement}</span>
  </div>;
  if (!menu) return group;
  return <DropdownPrimitive.Root open={menuOpen} onOpenChange={changeMenuOpen} modal={false}>
    {group}
    <DropdownPrimitive.Portal container={portalContainer}>
      <DropdownPrimitive.Content className={["button-group-theme", styles.menu, menu.className].filter(Boolean).join(" ")} side="bottom" align={vertical ? "start" : "end"} alignOffset={-1} sideOffset={7} collisionPadding={12} loop hideWhenDetached
        aria-label={menu.label} data-button-group-menu=""
        onClick={event => event.stopPropagation()}
        onPointerDown={event => event.stopPropagation()}
        onEscapeKeyDown={event => event.stopPropagation()}
        onCloseAutoFocus={event => {
          if (!afterMenuClose.current) return;
          event.preventDefault();
          const action = afterMenuClose.current;
          afterMenuClose.current = null;
          segmentIn(root.current, MENU)?.focus({ preventScroll: true });
          action();
        }}>
        {menu.heading ? <DropdownPrimitive.Label className={styles.menuHeading}>{menu.heading}</DropdownPrimitive.Label> : null}
        {menu.items.map((action, index) => {
          const classes = [styles.item, action.destructive ? styles.destructive : ""].filter(Boolean).join(" ");
          const body = <SegmentContent item={action} reduced={reduced} />;
          const onSelect = (event: Event) => {
            if (action.keepOpen) event.preventDefault();
            if (action.afterClose && !action.keepOpen) afterMenuClose.current = action.onSelect ?? null;
            else action.onSelect?.();
          };
          const common = { className: classes, style: { "--i": index } as CSSProperties, disabled: action.disabled, onSelect, "aria-label": action.label, "aria-busy": action.busy || undefined };
          return action.href ? <DropdownPrimitive.Item key={action.id} {...common} asChild><a href={action.href}>{body}</a></DropdownPrimitive.Item> : <DropdownPrimitive.Item key={action.id} {...common}>{body}</DropdownPrimitive.Item>;
        })}
      </DropdownPrimitive.Content>
    </DropdownPrimitive.Portal>
  </DropdownPrimitive.Root>;
}

export default ButtonGroup;
