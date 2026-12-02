"use client";

/** Case « tout sélectionner » : coche/décoche les cases name={name} rattachées au formulaire formId. */
export function CoreSelectAll({ formId, name, label }: { formId: string; name: string; label: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      title={label}
      className="size-4 accent-emerald-600"
      onChange={(e) => {
        const boxes = document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form="${formId}"][name="${name}"]`);
        boxes.forEach((b) => (b.checked = e.currentTarget.checked));
      }}
    />
  );
}
