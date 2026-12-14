"use client";

import { Children, Fragment, isValidElement, useEffect, useRef, useState } from "react";
import { Combobox, type ComboOption } from "./combobox";

type OptionProps = { value?: string | number; children?: React.ReactNode };

const text = (node: React.ReactNode): string =>
  Children.toArray(node)
    .map((n) => (typeof n === "string" || typeof n === "number" ? String(n) : isValidElement<{ children?: React.ReactNode }>(n) ? text(n.props.children) : ""))
    .join("");

/** Reads `<option value>label</option>` children (through fragments and mapped lists) into dropdown options. */
function readOptions(children: React.ReactNode, out: ComboOption[] = []) {
  for (const child of Children.toArray(children)) {
    if (!isValidElement<OptionProps>(child)) continue;
    if (child.type === Fragment) readOptions(child.props.children, out);
    else {
      const label = text(child.props.children);
      out.push({ value: String(child.props.value ?? label), label });
    }
  }
  return out;
}

/**
 * Our dropdown, written like a native select: `<Select value onChange><option value="a">A</option></Select>`.
 * Use this wherever a browser select would go. `className` sizes and styles the button, as it would the select.
 * With `name` it also works in a plain form (uncontrolled, `defaultValue`): the pick is posted from a hidden input.
 */
export function Select({
  value,
  defaultValue = "",
  onChange,
  name,
  children,
  className,
  disabled,
  id,
  title,
  placeholder,
  "aria-label": ariaLabel,
}: {
  value?: string | number;
  defaultValue?: string | number;
  onChange?: (value: string) => void;
  name?: string;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
  id?: string;
  title?: string;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const initial = String(defaultValue);
  const [own, setOwn] = useState(initial);
  // A filter form that navigates keeps this component mounted: follow the new default.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setOwn(initial);
  }
  const current = value === undefined ? own : String(value);
  // In a form, tell it about a pick the way a native select would: a `change` event, once the hidden input holds the new value.
  const hidden = useRef<HTMLInputElement>(null);
  const picked = useRef(false);
  useEffect(() => {
    if (!picked.current) return;
    picked.current = false;
    hidden.current?.dispatchEvent(new Event("change", { bubbles: true }));
  }, [current]);
  return (
    <>
      {name && <input ref={hidden} type="hidden" name={name} value={current} />}
      <Combobox
        bare
        id={id}
        title={title}
        disabled={disabled}
        value={current}
        onChange={(v) => {
          picked.current = v !== current;
          if (value === undefined) setOwn(v);
          onChange?.(v);
        }}
        options={readOptions(children)}
        label={ariaLabel ?? "Options"}
        triggerLabel={ariaLabel}
        placeholder={placeholder}
        triggerClassName={className}
      />
    </>
  );
}
