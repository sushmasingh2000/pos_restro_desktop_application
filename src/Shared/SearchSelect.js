import React, { useEffect, useMemo, useRef, useState } from "react";

// Dropdown jisme type karke dhoondh bhi sakte ho aur list se chun bhi sakte ho.
// options: [{ value, label }]. value "" = koi filter nahi (placeholder wala).
// .main_input ke andar rakho — wahi input styling milegi.
export default function SearchSelect({ value, onChange, options, placeholder = "Select", allLabel, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const boxRef = useRef(null);

  const allOptions = useMemo(
    () => (allLabel ? [{ value: "", label: allLabel }, ...options] : options),
    [options, allLabel]
  );
  const selected = allOptions.find((o) => String(o.value) === String(value ?? ""));

  const filtered = useMemo(() => {
    const q = text.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter((o) => String(o.label).toLowerCase().includes(q));
  }, [allOptions, text]);

  // Bahar click karne par band
  useEffect(() => {
    const onDoc = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const choose = (opt) => {
    onChange(opt.value);
    setText("");
    setOpen(false);
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && filtered[active]) choose(filtered[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
      setText("");
    }
  };

  return (
    <div ref={boxRef} style={{ position: "relative" }}>
      <input
        value={open ? text : selected?.label || ""}
        placeholder={open ? selected?.label || placeholder : placeholder}
        disabled={disabled}
        onFocus={() => { if (disabled) return; setOpen(true); setText(""); setActive(0); }}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={onKeyDown}
        style={{ paddingRight: 30 }}
      />
      <span
        onMouseDown={(e) => { e.preventDefault(); if (!disabled) setOpen((o) => !o); }}
        style={{
          position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)",
          fontSize: 11, color: "#8a4e22", cursor: "pointer", userSelect: "none",
        }}
      >
        ▼
      </span>
      {open && !disabled && (
        <div
          style={{
            position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 50,
            background: "#fff", border: "1px solid #eadcc8", borderRadius: 10,
            boxShadow: "0 8px 20px rgba(58,28,5,0.12)", maxHeight: 240, overflowY: "auto",
          }}
        >
          {filtered.length === 0 ? (
            <div style={{ padding: "8px 12px", fontSize: 13, color: "#8a705c" }}>No match</div>
          ) : (
            filtered.map((o, i) => (
              <div
                key={String(o.value)}
                onMouseDown={(e) => { e.preventDefault(); choose(o); }}
                onMouseEnter={() => setActive(i)}
                style={{
                  padding: "8px 12px", fontSize: 13, cursor: "pointer",
                  background: i === active ? "#fff4e5" : String(o.value) === String(value ?? "") ? "#faf2e6" : "transparent",
                  color: "#3a1c05",
                  fontWeight: String(o.value) === String(value ?? "") ? 600 : 400,
                }}
              >
                {o.label}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
