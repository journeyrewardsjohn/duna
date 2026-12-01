import { buttonClassName } from "@duna/ui/tideline";
import { ownerContent } from "../owner-content";

const NAMES = { duna: "Duna", dunaPro: "Duna Pro" } as const;

/**
 * The App Store link for one of the two apps, as a secondary button. No
 * store address is configured anywhere in the codebase yet, so until the
 * owner adds one (`owner-content.ts`) it is a quiet status chip that says
 * so: honest, never a dead button.
 */
export function AppStoreLink({ app }: { readonly app: "duna" | "dunaPro" }) {
  const href = ownerContent.appStore?.[app];
  const name = NAMES[app];
  if (href) {
    return (
      <a className={buttonClassName({ variant: "secondary" })} href={href}>
        <span className="td-btn__label">{name} on the App Store</span>
      </a>
    );
  }
  return (
    <span className="site-status" data-status="build">
      {name} on the App Store: link coming
    </span>
  );
}
