import { ICON_PATHS, type IconName } from "./icons.generated";

/** A Material Symbol (Rounded), drawn in the text colour. Decorative: the button around it carries the name. */
export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 -960 960 960" aria-hidden="true" focusable="false">
      <path fill="currentColor" d={ICON_PATHS[name]} />
    </svg>
  );
}
