"use client";

import { ListRow, type ListRowProps } from "@duna/ui/tideline";
import Link from "next/link";

/**
 * A Tideline ListRow whose link navigates inside HQ (Next's Link), usable
 * from server components, which cannot pass the link component themselves.
 */
export function HqRow(props: Omit<ListRowProps, "linkAs">) {
  return <ListRow {...props} linkAs={Link} />;
}
