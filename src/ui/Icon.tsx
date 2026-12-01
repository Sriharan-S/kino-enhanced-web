import { ICON_PATHS, type IconName } from "./icons.generated";

/** A Fluent System Icon (C-23.4), drawn in the text colour. Decorative: the button around it carries the name. */
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path fill="currentColor" d={ICON_PATHS[name]} />
    </svg>
  );
}
